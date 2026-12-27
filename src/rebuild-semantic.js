import 'dotenv/config';
import { connectMongo, closeMongo } from './db/mongo.js';
import { connectNeo4j, closeNeo4j } from './db/neo4j.js';
import { rebuildSemanticIndex } from './services/semantic.js';
try {
  await Promise.all([connectMongo(), connectNeo4j()]);
  const count = await rebuildSemanticIndex();
  console.log('Indexed ' + count + ' heritage search documents.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { await Promise.allSettled([closeMongo(), closeNeo4j()]); }
