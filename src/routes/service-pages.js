import { Router } from 'express';
import { db } from '../db/mongo.js';
import { bookingEnd, expireBookings, isAvailable, transitionBooking } from '../services/bookings.js';

export const servicePages = Router();
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
async function actor(req) {
  const user = req.session.visitorId && await db().collection('visitors').findOne({ _id: req.session.visitorId });
  if (!user || user.role !== 'provider' || !user.providerId) fail(403, 'سجّل الدخول بحساب مقدم الخدمة.');
  return user;
}

servicePages.get('/reviews', route(async (req, res) => {
  const filter = {};
  if (req.query.site) filter.siteId = String(req.query.site);
  if (req.query.provider) filter.providerId = String(req.query.provider);
  const rows = await db().collection('reviews').aggregate([
    { $match: filter }, { $sort: { createdAt: -1 } }, { $limit: 200 },
    { $lookup: { from: 'visitors', localField: 'visitorId', foreignField: '_id', as: 'visitor' } },
    { $lookup: { from: 'sites', localField: 'siteId', foreignField: 'slug', as: 'site' } },
    { $lookup: { from: 'providers', localField: 'providerId', foreignField: '_id', as: 'provider' } },
    { $project: { rating: 1, text: 1, createdAt: 1, siteId: 1, providerId: 1,
      visitorName: { $arrayElemAt: ['$visitor.nameAr', 0] },
      siteName: { $arrayElemAt: ['$site.nameAr', 0] },
      providerName: { $arrayElemAt: ['$provider.nameAr', 0] } } },
  ]).toArray();
  res.json({ reviews: rows });
}));

servicePages.get('/availability', route(async (req, res) => {
  await expireBookings();
  const providerId = String(req.query.provider || '');
  const provider = await db().collection('providers').findOne({ _id: providerId });
  if (!provider) fail(404, 'مقدم الخدمة غير موجود.');
  const startAt = new Date(String(req.query.start || ''));
  const endAt = provider.kind === 'guide' ? bookingEnd({ type: 'tour', startAt }) : new Date(String(req.query.end || ''));
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt) {
    fail(400, 'أدخل فترة حجز صحيحة.');
  }
  res.json({ available: startAt > new Date() && await isAvailable(providerId, startAt, endAt), startAt, endAt });
}));

servicePages.get('/provider/bookings', route(async (req, res) => {
  const user = await actor(req);
  await expireBookings();
  const bookings = await db().collection('bookings').find({ providerId: user.providerId }).sort({ startAt: -1 }).toArray();
  const visitorIds = [...new Set(bookings.map((item) => item.visitorId))];
  const siteIds = [...new Set(bookings.map((item) => item.siteId))];
  const [visitors, sites] = await Promise.all([
    db().collection('visitors').find({ _id: { $in: visitorIds } }).project({ nameAr: 1 }).toArray(),
    db().collection('sites').find({ slug: { $in: siteIds } }).project({ slug: 1, nameAr: 1 }).toArray(),
  ]);
  const names = new Map(visitors.map((v) => [v._id, v.nameAr]));
  const places = new Map(sites.map((s) => [s.slug, s.nameAr]));
  res.json({ bookings: bookings.map((b) => ({ ...b, visitorName: names.get(b.visitorId), siteName: places.get(b.siteId), serviceEnd: bookingEnd(b) })) });
}));

servicePages.patch('/provider/bookings/:id', route(async (req, res) => {
  const user = await actor(req);
  res.json(await transitionBooking({ bookingId: req.params.id, actor: user, status: String(req.body.status || '') }));
}));

