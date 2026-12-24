import { db } from '../db/mongo.js';
import { getSiteMonthlySummary, replaceSiteMonthlySummary } from '../db/cassandra.js';
import { redisClient } from '../db/redis.js';
import { getJson, setJson } from './cache.js';

const weekdayLabels = {
  1: 'الإثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
  7: 'الأحد',
};

export async function getAnalytics() {
  const cacheKey = 'cache:analytics';
  const cached = await getJson(cacheKey);
  if (cached) return cached;

  const database = db();
  const bookings = database.collection('bookings');
  const reviews = database.collection('reviews');

  const [allSiteSummary, monthlyVisits, busyDays, siteRatings, guideRatings, leadTime, totalCompleted] = await Promise.all([
    getSiteMonthlySummary('all'),
    bookings.aggregate([
      { $match: { status: 'completed' } },
      { $group: { _id: { $dateTrunc: { date: '$startAt', unit: 'month' } }, visits: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, month: '$_id', visits: 1 } },
    ]).toArray(),
    bookings.aggregate([
      { $match: { status: 'completed' } },
      { $group: { _id: { $isoDayOfWeek: '$startAt' }, visits: { $sum: 1 } } },
      { $sort: { visits: -1 } },
      { $limit: 7 },
      { $project: { _id: 0, day: '$_id', visits: 1 } },
    ]).toArray(),
    reviews.aggregate([
      { $match: { siteId: { $type: 'string' } } },
      { $group: { _id: '$siteId', averageRating: { $avg: '$rating' }, reviewCount: { $sum: 1 } } },
      { $lookup: { from: 'sites', localField: '_id', foreignField: '_id', as: 'site' } },
      { $unwind: '$site' },
      { $project: { _id: 0, slug: '$_id', nameAr: '$site.nameAr', averageRating: { $round: ['$averageRating', 1] }, reviewCount: 1 } },
      { $sort: { averageRating: -1, reviewCount: -1 } },
      { $limit: 6 },
    ]).toArray(),
    reviews.aggregate([
      { $match: { providerId: { $type: 'string' } } },
      { $group: { _id: '$providerId', averageRating: { $avg: '$rating' }, reviewCount: { $sum: 1 } } },
      { $lookup: { from: 'providers', localField: '_id', foreignField: '_id', as: 'provider' } },
      { $unwind: '$provider' },
      { $match: { 'provider.kind': 'guide' } },
      { $project: { _id: 0, providerId: '$_id', nameAr: '$provider.nameAr', averageRating: { $round: ['$averageRating', 1] }, reviewCount: 1 } },
      { $sort: { averageRating: -1, reviewCount: -1 } },
      { $limit: 5 },
    ]).toArray(),
    bookings.aggregate([
      { $match: { status: { $in: ['confirmed', 'completed'] } } },
      { $addFields: { leadDays: { $dateDiff: { startDate: '$createdAt', endDate: '$startAt', unit: 'day' } } } },
      { $match: { leadDays: { $gte: 0 } } },
      { $group: { _id: null, averageDays: { $avg: '$leadDays' }, bookings: { $sum: 1 } } },
      { $project: { _id: 0, averageDays: { $round: ['$averageDays', 1] }, bookings: 1 } },
    ]).toArray(),
    bookings.countDocuments({ status: 'completed' }),
  ]);

  const summaryBySlug = new Map(allSiteSummary.map((item) => [item.siteSlug, item.visits]));
  const topSiteDocs = await database.collection('sites')
    .find({ slug: { $in: [...summaryBySlug.keys()] } })
    .project({ slug: 1, nameAr: 1, cityAr: 1 })
    .toArray();
  const siteBySlug = new Map(topSiteDocs.map((site) => [site.slug, site]));
  const topSites = allSiteSummary
    .map((item) => ({ ...siteBySlug.get(item.siteSlug), visits: item.visits }))
    .filter((site) => site.slug)
    .sort((a, b) => b.visits - a.visits || a.slug.localeCompare(b.slug))
    .slice(0, 6);

  const dayKey = new Date().toISOString().slice(0, 10);
  const liveViews = await redisClient.zRangeWithScores(`views:${dayKey}`, 0, 5, { REV: true });
  const result = {
    topSites,
    monthlyVisits: monthlyVisits.map((item) => ({
      month: new Date(item.month).toLocaleDateString('ar-PS', { month: 'short', year: 'numeric' }),
      visits: item.visits,
    })),
    busyDays: busyDays.map((item) => ({ day: weekdayLabels[item.day], visits: item.visits })),
    siteRatings,
    guideRatings,
    averageLeadTimeDays: leadTime[0]?.averageDays ?? 0,
    completedBookings: totalCompleted,
    liveViews: liveViews.map((item) => ({ slug: item.value, views: item.score })),
  };

  await setJson(cacheKey, result, 45);
  return result;
}

export async function refreshCassandraSiteSummaries(months = []) {
  const uniqueMonths = [...new Set(['all', ...months])];
  const collection = db().collection('bookings');

  for (const month of uniqueMonths) {
    const match = { status: 'completed' };
    if (month !== 'all') {
      const start = new Date(`${month}-01T00:00:00.000Z`);
      if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 7) !== month) {
        throw new Error(`Invalid Cassandra summary month: ${month}`);
      }
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      match.startAt = { $gte: start, $lt: end };
    }
    const rows = await collection.aggregate([
      { $match: match },
      { $group: { _id: '$siteId', visits: { $sum: 1 } } },
      { $project: { _id: 0, siteSlug: '$_id', visits: 1 } },
    ]).toArray();
    await replaceSiteMonthlySummary(month, rows);
  }
}
