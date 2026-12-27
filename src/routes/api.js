import { syncVisitorProjection } from '../services/data-projections.js';
import { recordDataEvent } from '../services/data-events.js';
import { searchSemantic, syncReviewSearch, semanticMode } from '../services/semantic.js';
import { servicePages } from './service-pages.js';
import { databaseDashboard } from './database-dashboard.js';
import { catalogRoutes } from './catalog.js';
import { bookingEnd, expireBookings, isAvailable, transitionBooking } from '../services/bookings.js';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/mongo.js';
import { redisClient } from '../db/redis.js';
import { getJson, invalidateAnalytics, invalidateSite, setJson } from '../services/cache.js';
import { deleteNearbyRelation, getRecommendations, getSiteConnections, recordCompletedVisit, updateVisitorProfile, upsertNearbyRelation } from '../services/graph.js';
import { getAnalytics, refreshCassandraSiteSummaries } from '../services/analytics.js';
import { checkCassandra, getSiteMonthlySummary, getSiteVisitEvents, recordCassandraVisit } from '../db/cassandra.js';

export const apiRouter = Router();
apiRouter.use(servicePages);
apiRouter.use(databaseDashboard);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const safeVisitor = (visitor) => visitor && ({
  id: visitor._id,
  role: visitor.role || 'visitor',
  providerId: visitor.providerId || null,
  name: visitor.name,
  nameAr: visitor.nameAr || visitor.name,
  email: visitor.email,
  interests: visitor.interests || [],
  preferredLanguages: visitor.preferredLanguages || [],
});
const cleanStrings = (value, fallback = []) => {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : fallback;
  return values.map((item) => String(item).trim()).filter(Boolean).slice(0, 12);
};
const parseDate = (value, fieldName) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, `تاريخ ${fieldName} غير صالح.`);
  return date;
};

async function requireVisitor(req) {
  if (!req.session.visitorId) throw new HttpError(401, 'سجّل الدخول أولًا للمتابعة.');
  const visitor = await db().collection('visitors').findOne({ _id: req.session.visitorId });
  if (!visitor) throw new HttpError(401, 'انتهت الجلسة. سجّل الدخول مجددًا.');
  return visitor;
}

async function regenerateSession(req, visitorId) {
  await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.visitorId = visitorId;
  await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
}

function dayKey() {
  return new Date().toISOString().slice(0, 10);
}

function requireAdminKey(req) {
  const configuredKey = process.env.ADMIN_API_KEY;
  const suppliedKey = req.get('x-admin-key');
  if (!configuredKey || suppliedKey !== configuredKey) throw new HttpError(403, 'صلاحية إدارة شبكة المواقع غير متاحة.');
}

apiRouter.use(catalogRoutes(requireAdminKey));

apiRouter.get('/health', asyncRoute(async (_req, res) => {
  await Promise.all([
    db().command({ ping: 1 }),
    redisClient.ping(),
    checkCassandra(),
  ]);
  res.json({ status: 'ok', databases: { mongodb: 'connected', neo4j: 'connected', redis: 'connected', cassandra: 'connected' } });
}));

apiRouter.get('/auth/me', asyncRoute(async (req, res) => {
  if (!req.session.visitorId) return res.json({ visitor: null });
  const visitor = await db().collection('visitors').findOne({ _id: req.session.visitorId });
  res.json({ visitor: safeVisitor(visitor) });
}));

apiRouter.post('/auth/register', asyncRoute(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 100) throw new HttpError(400, 'اكتب اسمًا من حرفين إلى 100 حرف.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'أدخل بريدًا إلكترونيًا صحيحًا.');
  if (password.length < 8 || password.length > 72 || bcrypt.truncates(password)) {
    throw new HttpError(400, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل وألا تتجاوز حد bcrypt.');
  }

  const visitor = {
    _id: randomUUID(),
    name,
    nameAr: name,
    email,
    passwordHash: await bcrypt.hash(password, 10),
    interests: cleanStrings(req.body.interests),
    preferredLanguages: cleanStrings(req.body.preferredLanguages, ['العربية']),
    role: 'visitor',
    profileRevision: 1, graphProfilePending: true,
    createdAt: new Date(),
  };

  try {
    await db().collection('visitors').insertOne(visitor);
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'هذا البريد مسجل بالفعل.');
    throw error;
  }

  await syncVisitorProjection(visitor);
  await regenerateSession(req, visitor._id);
  res.status(201).json({ visitor: safeVisitor(visitor) });
}));

apiRouter.post('/auth/login', asyncRoute(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const visitor = await db().collection('visitors').findOne({ email });
  if (!visitor || !(await bcrypt.compare(password, visitor.passwordHash))) {
    throw new HttpError(401, 'البريد أو كلمة المرور غير صحيحة.');
  }

  await regenerateSession(req, visitor._id);
  res.json({ visitor: safeVisitor(visitor) });
}));

apiRouter.patch('/auth/profile', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  const name = req.body.name === undefined ? visitor.name : String(req.body.name).trim();
  const interests = req.body.interests === undefined ? visitor.interests || [] : cleanStrings(req.body.interests);
  const preferredLanguages = req.body.preferredLanguages === undefined
    ? visitor.preferredLanguages || []
    : cleanStrings(req.body.preferredLanguages, ['العربية']);
  if (name.length < 2 || name.length > 100) throw new HttpError(400, 'اكتب اسمًا من حرفين إلى 100 حرف.');

  const updatedVisitor = await db().collection('visitors').findOneAndUpdate(
    { _id: visitor._id },
    { $set: { name, nameAr: name, interests, preferredLanguages, updatedAt: new Date(), graphProfilePending: true },
      $inc: { profileRevision: 1 } },
    { returnDocument: 'after' },
  );
  const graphSynced = await syncVisitorProjection(updatedVisitor);
  res.json({ visitor: safeVisitor(updatedVisitor), graphSynced });
}));

apiRouter.post('/auth/logout', asyncRoute(async (req, res) => {
  if (req.session) {
    await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
  }
  res.clearCookie('heritage.sid');
  res.json({ ok: true });
}));

apiRouter.get('/semantic-search', asyncRoute(async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 200);
  const matches = query ? await searchSemantic(query) : [];
  res.json({ matches, mode: semanticMode() });
}));

apiRouter.get('/sites', asyncRoute(async (req, res) => {
  const city = String(req.query.city || '').trim();
  const category = String(req.query.category || '').trim();
  const search = String(req.query.q || '').trim().slice(0, 80);
  const cacheKey = `cache:sites:list:${encodeURIComponent(city)}:${encodeURIComponent(category)}:${encodeURIComponent(search)}`;
  const cached = await getJson(cacheKey);
  if (cached) return res.json({ sites: cached });

  const filter = {};
  if (city) filter.cityAr = city;
  if (category) filter.category = category;
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { nameAr: { $regex: escapedSearch, $options: 'i' } },
      { cityAr: { $regex: escapedSearch, $options: 'i' } },
      { descriptionAr: { $regex: escapedSearch, $options: 'i' } },
      { interests: { $in: [new RegExp(escapedSearch, 'i')] } },
    ];
  }

  const [sites, ratings] = await Promise.all([
    db().collection('sites').find(filter)
      .project({ description: 0, updatedAt: 0 })
      .sort({ cityAr: 1, nameAr: 1 })
      .toArray(),
    db().collection('reviews').aggregate([
      { $group: { _id: '$siteId', averageRating: { $avg: '$rating' }, reviewCount: { $sum: 1 } } },
    ]).toArray(),
  ]);
  const ratingBySite = new Map(ratings.map((item) => [item._id, item]));
  const ratedSites = sites.map((site) => {
    const rating = ratingBySite.get(site.slug);
    return {
      ...site,
      averageRating: rating ? Number(rating.averageRating.toFixed(1)) : 0,
      reviewCount: rating?.reviewCount || 0,
    };
  });
  await setJson(cacheKey, ratedSites, 90);
  res.json({ sites: ratedSites });
}));

apiRouter.get('/sites/:slug', asyncRoute(async (req, res) => {
  const { slug } = req.params;
  const cacheKey = `cache:site:${slug}`;
  const cached = await getJson(cacheKey);
  const viewKey = `views:${dayKey()}`;
  await redisClient.zIncrBy(viewKey, 1, slug);
  await redisClient.expire(viewKey, 60 * 60 * 24 * 14);

  if (cached) {
    cached.viewsToday = Number((await redisClient.zScore(viewKey, slug)) || 0);
    return res.json({ site: cached });
  }

  const site = await db().collection('sites').findOne({ slug });
  if (!site) throw new HttpError(404, 'لم نعثر على هذا الموقع.');

  const month = new Date().toISOString().slice(0, 7);
  const [connections, topReviews, stats, providers, cassandraEvents, cassandraSummaries] = await Promise.all([
    getSiteConnections(slug),
    db().collection('reviews').aggregate([
      { $match: { siteId: slug } },
      { $sort: { createdAt: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'visitors', localField: 'visitorId', foreignField: '_id', as: 'visitor' } },
      { $unwind: { path: '$visitor', preserveNullAndEmptyArrays: true } },
      { $project: { rating: 1, text: 1, createdAt: 1, providerId: 1, visitorName: { $ifNull: ['$visitor.nameAr', '$visitor.name'] } } },
    ]).toArray(),
    Promise.all([
      db().collection('bookings').countDocuments({ siteId: slug, status: 'completed' }),
      db().collection('reviews').aggregate([
        { $match: { siteId: slug } },
        { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]).toArray(),
    ]),
    db().collection('providers').find({ siteSlugs: slug }).project({ passwordHash: 0 }).toArray(),
    getSiteVisitEvents(slug, month, 8),
    getSiteMonthlySummary(month),
  ]);

  const [visits, rating] = stats;
  const graphProviderIds = new Set(connections.providers.map((provider) => provider.id));
  const result = {
    ...site,
    nearbySites: connections.nearby,
    guides: providers.filter((provider) => provider.kind === 'guide' && graphProviderIds.has(provider._id)),
    guesthouses: providers.filter((provider) => provider.kind === 'guesthouse' && graphProviderIds.has(provider._id)),
    reviews: topReviews,
    stats: {
      visits,
      averageRating: rating[0]?.average ? Number(rating[0].average.toFixed(1)) : 0,
      reviewCount: rating[0]?.count || 0,
    },
    cassandra: {
      month,
      monthVisits: cassandraSummaries.find((item) => item.siteSlug === slug)?.visits || 0,
      recentVisitEvents: cassandraEvents,
    },
    viewsToday: Number((await redisClient.zScore(viewKey, slug)) || 0),
  };

  await setJson(cacheKey, result, 120);
  await recordDataEvent('Redis', 'site.cached', slug);
  await recordDataEvent('Neo4j', 'site.connections-read', slug);
  await recordDataEvent('Cassandra', 'site.visits-read', slug);
  res.json({ site: result });
}));

apiRouter.get('/providers', asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.kind === 'guide' || req.query.kind === 'guesthouse') filter.kind = req.query.kind;
  if (req.query.site) filter.siteSlugs = String(req.query.site);
  const providers = await db().collection('providers').find(filter).project({ passwordHash: 0 }).sort({ nameAr: 1 }).toArray();
  res.json({ providers });
}));

apiRouter.get('/recommendations/:visitorId', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  if (visitor._id !== req.params.visitorId) throw new HttpError(403, 'لا يمكنك طلب توصيات لحساب آخر.');
  const recommendations = await getRecommendations(visitor._id);
  const slugs = recommendations.map((item) => item.slug);
  const sites = slugs.length ? await db().collection('sites').find({ slug: { $in: slugs } }).toArray() : [];
  const rank = new Map(recommendations.map((item, index) => [item.slug, { ...item, rank: index + 1 }]));
  res.json({ recommendations: sites.map((site) => ({ ...site, ...rank.get(site.slug) })) });
}));

apiRouter.put('/admin/graph/nearby', asyncRoute(async (req, res) => {
  requireAdminKey(req);
  const fromSlug = String(req.body.from || '');
  const toSlug = String(req.body.to || '');
  if (!fromSlug || !toSlug || fromSlug === toSlug) throw new HttpError(400, 'أدخل معرفي موقعين مختلفين.');
  const matched = await upsertNearbyRelation(fromSlug, toSlug);
  if (!matched) throw new HttpError(404, 'أحد الموقعين غير موجود في شبكة Neo4j.');
  await Promise.all([invalidateSite(fromSlug), invalidateSite(toSlug)]);
  res.json({ ok: true, relation: 'NEAR', from: fromSlug, to: toSlug });
}));

apiRouter.delete('/admin/graph/nearby', asyncRoute(async (req, res) => {
  requireAdminKey(req);
  const fromSlug = String(req.query.from || '');
  const toSlug = String(req.query.to || '');
  if (!fromSlug || !toSlug || fromSlug === toSlug) throw new HttpError(400, 'أدخل معرفي موقعين مختلفين.');
  const removed = await deleteNearbyRelation(fromSlug, toSlug);
  await Promise.all([invalidateSite(fromSlug), invalidateSite(toSlug)]);
  res.json({ ok: true, removed });
}));

apiRouter.get('/analytics', asyncRoute(async (_req, res) => {
  res.json({ analytics: await getAnalytics() });
}));

apiRouter.get('/bookings/mine', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  await expireBookings();
  const bookings = await db().collection('bookings').find({ visitorId: visitor._id }).sort({ createdAt: -1 }).toArray();
  const siteIds = [...new Set(bookings.map((booking) => booking.siteId))];
  const providerIds = [...new Set(bookings.map((booking) => booking.providerId))];
  const [sites, providers] = await Promise.all([
    db().collection('sites').find({ slug: { $in: siteIds } }).project({ nameAr: 1, cityAr: 1, slug: 1 }).toArray(),
    db().collection('providers').find({ _id: { $in: providerIds } }).project({ nameAr: 1, kind: 1, _id: 1 }).toArray(),
  ]);
  const siteMap = new Map(sites.map((site) => [site.slug, site]));
  const providerMap = new Map(providers.map((provider) => [provider._id, provider]));
  res.json({ bookings: bookings.map((booking) => ({
    ...booking,
    site: siteMap.get(booking.siteId),
    provider: providerMap.get(booking.providerId),
  })) });
}));

apiRouter.get('/reviews/mine', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  const reviews = await db().collection('reviews').find({ visitorId: visitor._id }).sort({ createdAt: -1 }).toArray();
  res.json({ reviews });
}));

apiRouter.post('/bookings', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  if (visitor.role === 'provider') throw new HttpError(403, 'استخدم حساب زائر لإنشاء حجز.');
  const siteId = String(req.body.siteId || '');
  const providerId = String(req.body.providerId || '');
  const type = String(req.body.type || '');
  const guests = Number(req.body.guests || 1);
  if (!['tour', 'stay'].includes(type)) throw new HttpError(400, 'نوع الحجز غير صالح.');
  if (!Number.isInteger(guests) || guests < 1 || guests > 12) throw new HttpError(400, 'عدد الزوار يجب أن يكون بين 1 و12.');
  const startAt = parseDate(req.body.startAt, 'البداية');
  if (startAt < new Date()) throw new HttpError(400, 'اختر تاريخًا قادمًا.');

  const [site, provider] = await Promise.all([
    db().collection('sites').findOne({ slug: siteId }),
    db().collection('providers').findOne({ _id: providerId }),
  ]);
  if (!site) throw new HttpError(404, 'الموقع غير موجود.');
  const expectedKind = type === 'tour' ? 'guide' : 'guesthouse';
  if (!provider || provider.kind !== expectedKind) throw new HttpError(400, 'مقدم الخدمة لا يطابق نوع الحجز.');
  if (!provider.siteSlugs?.includes(siteId)) throw new HttpError(400, 'مقدم الخدمة لا يغطي هذا الموقع.');

  const now = new Date();
  const booking = {
    _id: randomUUID(), visitorId: visitor._id, siteId, providerId, type, guests, startAt,
    endAt: type === 'stay' ? parseDate(req.body.endAt, 'النهاية') : null,
    status: 'requested', createdAt: now,
    statusHistory: [{ status: 'requested', at: now }],
  };
  if (booking.endAt && booking.endAt <= booking.startAt) throw new HttpError(400, 'يجب أن تكون نهاية الإقامة بعد بدايتها.');
  await expireBookings();
  if (!(await isAvailable(providerId, startAt, bookingEnd(booking)))) throw new HttpError(409, 'الموعد محجوز لدى مقدم الخدمة. اختر موعدًا آخر.');
  await db().collection('bookings').insertOne(booking);
  await recordDataEvent('MongoDB', 'booking.requested', booking._id);
  await invalidateAnalytics();
  res.status(201).json({ booking: { ...booking, site: { slug: site.slug, nameAr: site.nameAr }, provider: { nameAr: provider.nameAr } } });
}));

apiRouter.patch('/bookings/:id/status', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  if (visitor.role === 'provider') throw new HttpError(403, 'استخدم لوحة مقدم الخدمة.');
  if (req.body.status !== 'cancelled') throw new HttpError(400, 'يمكن للزائر إلغاء الحجز فقط.');
  res.json(await transitionBooking({ bookingId: req.params.id, actor: visitor, status: 'cancelled' }));
}));

apiRouter.post('/reviews', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  const siteId = String(req.body.siteId || '');
  const providerId = req.body.providerId ? String(req.body.providerId) : null;
  const rating = Number(req.body.rating);
  const text = String(req.body.text || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'التقييم يجب أن يكون من نجمة إلى خمس نجوم.');
  if (text.length < 8 || text.length > 700) throw new HttpError(400, 'اكتب مراجعة من 8 إلى 700 حرف.');

  const [site, provider] = await Promise.all([
    db().collection('sites').findOne({ slug: siteId }),
    providerId ? db().collection('providers').findOne({ _id: providerId }) : Promise.resolve(null),
  ]);
  if (!site) throw new HttpError(404, 'الموقع غير موجود.');
  if (providerId && !provider) throw new HttpError(404, 'مقدم الخدمة غير موجود.');
  if (providerId && !provider.siteSlugs?.includes(siteId)) throw new HttpError(400, 'مقدم الخدمة لا يغطي هذا الموقع.');

  const review = {
    _id: randomUUID(), visitorId: visitor._id, siteId, providerId, rating, text, createdAt: new Date(),
  };
  try {
    await db().collection('reviews').insertOne(review);
    await recordDataEvent('MongoDB', 'review.created', review.siteId);
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'لديك مراجعة مسجلة لهذا الموقع بالفعل.');
    throw error;
  }
  await invalidateSite(siteId);
  await syncReviewSearch(review);
  res.status(201).json({ review: { ...review, visitorName: visitor.nameAr } });
}));

apiRouter.patch('/reviews/:id', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  const rating = Number(req.body.rating);
  const text = String(req.body.text || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'التقييم يجب أن يكون من نجمة إلى خمس نجوم.');
  if (text.length < 8 || text.length > 700) throw new HttpError(400, 'اكتب مراجعة من 8 إلى 700 حرف.');
  const collection = db().collection('reviews');
  const review = await collection.findOne({ _id: req.params.id, visitorId: visitor._id });
  if (!review) throw new HttpError(404, 'لم نعثر على مراجعتك.');
  await collection.updateOne(
    { _id: review._id, visitorId: visitor._id },
    { $set: { rating, text, updatedAt: new Date() } },
  );
  await invalidateSite(review.siteId);
  await syncReviewSearch({ ...review, rating, text });
  res.json({ review: { ...review, rating, text, updatedAt: new Date() } });
}));

apiRouter.delete('/reviews/:id', asyncRoute(async (req, res) => {
  const visitor = await requireVisitor(req);
  const collection = db().collection('reviews');
  const review = await collection.findOne({ _id: req.params.id, visitorId: visitor._id });
  if (!review) throw new HttpError(404, 'لم نعثر على مراجعتك.');
  await collection.deleteOne({ _id: review._id, visitorId: visitor._id });
  await recordDataEvent('MongoDB', 'review.deleted', review.siteId);
  await syncReviewSearch(review, true);
  await invalidateSite(review.siteId);
  res.json({ ok: true });
}));

apiRouter.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  const status = error.status || (error.code === 11000 ? 409 : 500);
  if (status >= 500) console.error('[api]', error);
  res.status(status).json({ error: status >= 500 ? 'حدث خطأ غير متوقع في الخادم.' : error.message });
});

