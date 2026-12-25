import { provisionDemoProviderAccounts } from './services/demo-providers.js';
import 'dotenv/config';
import { connectMongo, closeMongo, db } from './db/mongo.js';
import { connectNeo4j, closeNeo4j } from './db/neo4j.js';
import { connectRedis, closeRedis, redisClient } from './db/redis.js';
import { localSitePhotos, makeLocalProviders } from './catalog.js';
import { rebuildSemanticIndex } from './services/semantic.js';
import { upsertGraphSeed } from './services/graph.js';

async function main() {
  await Promise.all([connectMongo(), connectNeo4j(), connectRedis()]);
  const database = db();
  for (const [slug, photo] of Object.entries(localSitePhotos)) {
    await database.collection('sites').updateOne({ slug }, { $set: { photos: [photo] } });
  }
  const sites = await database.collection('sites').find().toArray();
  const additions = makeLocalProviders(sites);
  if (additions.length) {
    await database.collection('providers').bulkWrite(additions.map((provider) => ({
      updateOne: { filter: { _id: provider._id }, update: { $set: Object.fromEntries(Object.entries(provider).filter(([key]) => key !== '_id')) }, upsert: true },
    })));
  }
  await provisionDemoProviderAccounts();
  const providers = await database.collection('providers').find().toArray();
  await upsertGraphSeed({ sites, providers, visitors: [], completedBookings: [] });
  await rebuildSemanticIndex();
  const keys = [];
  for await (const key of redisClient.scanIterator({ MATCH: 'cache:*', COUNT: 100 })) {
    keys.push(...(Array.isArray(key) ? key : [key]));
  }
  if (keys.length) await redisClient.del(keys);
  console.log('Updated local photos and ' + additions.length + ' demo providers.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => Promise.allSettled([closeMongo(), closeNeo4j(), closeRedis()]));


