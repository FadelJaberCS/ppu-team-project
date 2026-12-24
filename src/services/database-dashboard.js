import { db } from '../db/mongo.js';
import { graph } from '../db/neo4j.js';
import { redisClient } from '../db/redis.js';
import { getSiteMonthlySummary, getSiteVisitEvents } from '../db/cassandra.js';

export const schemas = {
  MongoDB: {
    description: 'الوثائق الأساسية للمنصة',
    items: [
      ['cities', ['_id · string', 'name · string', 'nameAr · string'], ['nameAr · unique']],
      ['sites', ['_id · string', 'slug · string', 'nameAr · string', 'cityId · string', 'cityAr · string', 'category · string', 'coordinates · object', 'photos · array', 'officialProfile · object'], ['slug · unique', 'city + category', 'cityId']],
      ['visitors', ['_id · string', 'nameAr · string', 'email · string', 'interests · array', 'preferredLanguages · array'], ['email · unique']],
      ['providers', ['_id · string', 'kind · string', 'nameAr · string', 'services · array', 'siteSlugs · array', 'photo · object'], ['kind + name']],
      ['bookings', ['_id · string', 'visitorId · string', 'siteId · string', 'providerId · string', 'type · string', 'status · string', 'startAt · date', 'statusHistory · array'], ['visitorId + createdAt', 'siteId + status + startAt']],
      ['reviews', ['_id · string', 'visitorId · string', 'siteId · string', 'providerId · string', 'rating · number', 'text · string'], ['siteId + createdAt', 'providerId + createdAt', 'visitorId + siteId · unique partial']],
    ],
  },
  Neo4j: {
    description: 'شبكة العلاقات بين كيانات بتير',
    items: [
      ['Site', ['slug · string', 'nameAr · string', 'cityAr · string', 'category · string', 'tags · list'], ['slug · unique']],
      ['City', ['name · string', 'nameAr · string', 'id · string'], ['name · unique']],
      ['Visitor', ['id · string', 'interests · list', 'preferredLanguages · list'], ['id · unique']],
      ['Guide / Provider', ['id · string', 'nameAr · string', 'languages · list'], ['id · unique']],
      ['Guesthouse / Provider', ['id · string', 'nameAr · string', 'services · list'], ['Provider.id · unique']],
      ['Relationships', ['Site — IN_CITY → City', 'Site — NEAR — Site', 'Guide — COVERS → Site', 'Guesthouse — SERVES → Site', 'Visitor — VISITED → Site'], ['VISITED: bookingId, visitedAt']],
    ],
  },
  Cassandra: {
    description: 'أحداث الزيارات وملخصاتها حسب الفترة',
    items: [
      ['visit_events_by_site_month', ['site_slug · text (partition)', 'visit_month · text (partition)', 'visited_at · timestamp (clustering DESC)', 'booking_id · text (clustering)', 'visitor_id · text', 'event_type · text'], ['PRIMARY KEY ((site_slug, visit_month), visited_at, booking_id)']],
      ['site_monthly_summary', ['month · text (partition)', 'site_slug · text (clustering)', 'visits · int', 'updated_at · timestamp'], ['PRIMARY KEY ((month), site_slug)']],
    ],
  },
  Redis: {
    description: 'التخزين المؤقت والجلسات والعدادات',
    items: [
      ['قائمة المواقع', ['cache:sites:list:* · string / JSON', 'TTL · 90s'], ['نتائج البحث والتصفية']],
      ['تفاصيل الموقع', ['cache:site:{slug} · string / JSON', 'TTL · 120s'], ['تفاصيل الموقع وعلاقاته']],
      ['التحليلات', ['cache:analytics · string / JSON', 'TTL · 45s'], ['نتائج التحليلات']],
      ['الجلسات', ['heritage:sessions:* · string', 'مدة الجلسة حتى 7 أيام'], ['بيانات الجلسة']],
      ['عداد المشاهدات', ['views:{day} · sorted set', 'TTL · 14d'], ['العضو: slug، الدرجة: عدد الطلبات غير المخزنة مؤقتًا']],
      ['فهرس المتجهات', ['battir:vec:doc:* · hash', 'embedding · FLOAT32 × 384'], ['battir:vec:index · FLAT / COSINE']],
    ],
  },
};

async function mongoSnapshot() {
  const database = db();
  const hello = await database.command({ hello: 1 });
  const deployment = { mode: hello.setName ? 'replica-set' : 'standalone', advertisedMembers: hello.setName ? (hello.hosts?.length || 1) : 1, writable: Boolean(hello.isWritablePrimary) };
  const names = ['cities', 'sites', 'visitors', 'providers', 'bookings', 'reviews'];
  const counts = await Promise.all(names.map(async name => ({ name, count: await database.collection(name).countDocuments() })));
  const sites = await database.collection('sites').find({}, { projection: { _id: 0, nameAr: 1, cityAr: 1, categoryAr: 1 } }).limit(4).toArray();
  const bookings = await database.collection('bookings').find({}, { projection: { _id: 0, type: 1, status: 1, startAt: 1 } }).sort({ createdAt: -1 }).limit(3).toArray();
  const statusCounts = await database.collection('bookings').aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { _id: 1 } }]).toArray();
  return { counts, deployment, bookingStatuses: statusCounts.map(row => ({ status: row._id, count: row.count })), samples: [...sites.map(value => ({ name: 'sites', value })), ...bookings.map(value => ({ name: 'bookings', value }))] };
}

async function graphSnapshot() {
  const session = graph().session();
  try {
    const counts = [];
    for (const label of ['City', 'Site', 'Visitor', 'Guide', 'Guesthouse', 'Provider']) {
      const result = await session.executeRead(tx => tx.run('MATCH (n:' + label + ') RETURN count(n) AS total'));
      counts.push({ name: label, count: result.records[0].get('total').toNumber() });
    }
    for (const relation of ['IN_CITY', 'NEAR', 'COVERS', 'SERVES', 'VISITED']) {
      const result = await session.executeRead(tx => tx.run('MATCH ()-[r:' + relation + ']->() RETURN count(r) AS total'));
      counts.push({ name: relation, count: result.records[0].get('total').toNumber() });
    }
    const result = await session.executeRead(tx => tx.run(
      'MATCH (s:Site)-[:IN_CITY]->(c:City) RETURN s.nameAr AS site, c.nameAr AS city ORDER BY site LIMIT 6'
    ));
    return { counts, samples: result.records.map(row => ({ name: 'IN_CITY', value: { site: row.get('site'), city: row.get('city') } })) };
  } finally { await session.close(); }
}

async function cassandraSnapshot() {
  const summary = await getSiteMonthlySummary('all');
  const top = summary.sort((a, b) => b.visits - a.visits);
  const latest = await db().collection('bookings').find({ status: 'completed' }).sort({ startAt: -1 }).limit(1).toArray();
  let events = [];
  if (latest.length) {
    const booking = latest[0];
    events = await getSiteVisitEvents(booking.siteId, new Date(booking.startAt).toISOString().slice(0, 7), 4);
  }
  return { counts: [{ name: 'مواقع لها ملخص', count: summary.length }, { name: 'إجمالي الزيارات الملخصة', count: summary.reduce((n, row) => n + row.visits, 0) }],
    samples: [...top.slice(0, 4).map(value => ({ name: 'site_monthly_summary · all', value })), ...events.map(value => ({ name: 'visit_events_by_site_month', value: { visitedAt: value.visitedAt, eventType: value.eventType } }))] };
}

async function redisSnapshot() {
  const groups = [['قوائم المواقع', 'cache:sites:list:*'], ['تفاصيل المواقع', 'cache:site:*'], ['الجلسات', 'heritage:sessions:*'], ['عدادات الأيام', 'views:*']];
  const counts = [];
  for (const [name, pattern] of groups) {
    const keys = new Set();
    for await (const batch of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      for (const key of Array.isArray(batch) ? batch : [batch]) keys.add(key);
    }
    counts.push({ name, count: keys.size });
  }
  counts.push({ name: 'فهرس المتجهات', count: await redisClient.sCard('battir:vec:ids') });
  const ttl = await redisClient.ttl('cache:analytics');
  counts.push({ name: 'نتيجة التحليلات المخزنة', count: ttl >= 0 ? 1 : 0 });
  return { counts, samples: [{ name: 'cache:analytics', value: { state: ttl >= 0 ? 'موجود' : 'غير مخزن حاليًا', ttlSeconds: Math.max(0, ttl) } }] };
}

export async function databaseSnapshot() {
  const tasks = { MongoDB: mongoSnapshot, Neo4j: graphSnapshot, Cassandra: cassandraSnapshot, Redis: redisSnapshot };
  const entries = await Promise.all(Object.entries(tasks).map(async ([name, read]) => {
    try { return [name, { status: 'ok', ...await read() }]; }
    catch (error) { console.error('[data dashboard]', name, error.message); return [name, { status: 'unavailable', counts: [], samples: [] }]; }
  }));
  return { readAt: new Date(), databases: Object.fromEntries(entries) };
}
