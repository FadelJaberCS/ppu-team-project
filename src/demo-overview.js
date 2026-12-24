import 'dotenv/config';
import { connectMongo, closeMongo, db } from './db/mongo.js';
import { connectNeo4j, closeNeo4j } from './db/neo4j.js';
import { connectRedis, closeRedis, redisClient } from './db/redis.js';
import { connectCassandra, closeCassandra, getSiteVisitEvents, getSiteMonthlySummary } from './db/cassandra.js';
import { getSiteConnections } from './services/graph.js';

const slug = process.argv[2] || 'battir-terraces';
const month = new Date().toISOString().slice(0, 7);
try {
  await Promise.all([connectMongo(), connectNeo4j(), connectRedis(), connectCassandra()]);
  const site = await db().collection('sites').findOne({ slug }, { projection: { nameAr: 1, cityAr: 1, officialProfile: 1 } });
  if (!site) throw new Error('الموقع غير موجود: ' + slug);
  const [connections, events, summary, reviews, views] = await Promise.all([
    getSiteConnections(slug),
    getSiteVisitEvents(slug, month),
    getSiteMonthlySummary('all'),
    db().collection('reviews').find({ siteId: slug }).project({ rating: 1, text: 1 }).limit(5).toArray(),
    redisClient.zScore('views:' + new Date().toISOString().slice(0, 10), slug),
  ]);
  console.log(JSON.stringify({
    MongoDB: { site, reviews },
    Neo4j: connections,
    Cassandra: { month, events, totalVisits: summary.find((row) => row.siteSlug === slug)?.visits ?? 0 },
    Redis: { viewsToday: views ?? 0 },
  }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([closeMongo(), closeNeo4j(), closeRedis(), closeCassandra()]);
}
