import { redisVectorsEnabled, ensureRedisVectorIndex, putRedisVectors, removeRedisVector, pruneRedisVectors, searchRedisVectors } from './redis-vectors.js';
import { createHash } from 'node:crypto';
import neo4j from 'neo4j-driver';
import { graph } from '../db/neo4j.js';
import { db } from '../db/mongo.js';
import { redisClient } from '../db/redis.js';

const url = process.env.SEMANTIC_ENCODER_URL?.replace(/\/$/, '');
let ready = false, rebuilding = false;
export const encoderEnabled = () => Boolean(url);
export const encoderReady = () => ready;

export async function embedTexts(texts) {
  if (!url) throw new Error('Local encoder is not configured.');
  const response = await fetch(url + '/embed', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(texts), signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error('Local encoder unavailable.');
  const { vectors } = await response.json();
  if (!Array.isArray(vectors) || vectors.length !== texts.length ||
      vectors.some(v => !Array.isArray(v) || v.length !== 384 || v.some(n => !Number.isFinite(n)))) {
    throw new Error('Invalid embedding response.');
  }
  return vectors;
}
function document(kind, item) {
  const site = kind === 'site';
  const text = site ? [item.nameAr, item.descriptionAr, item.officialProfile?.summaryAr, ...(item.interests || [])].filter(Boolean).join(' ') : item.text;
  return { id: kind + ':' + item._id, kind, siteSlug: site ? item.slug : item.siteId,
    title: site ? item.nameAr : 'مراجعة زائر', text: String(text || '').slice(0, 3000) };
}
async function writeDocuments(documents) {
  const vectors = await embedTexts(documents.map(d => d.text || ' '));
  const session = graph().session();
  try {
    await session.executeWrite(tx => tx.run(
      `UNWIND $rows AS row
       MERGE (d:BattirEmbedding {id: row.id})
       SET d.kind = row.kind, d.siteSlug = row.siteSlug, d.title = row.title,
           d.text = row.text, d.embedding = row.embedding, d.active = true`,
      { rows: documents.map((d, i) => ({ ...d, embedding: vectors[i] })) },
    ));
    await putRedisVectors(documents, vectors);
    await redisClient.incr('semantic:revision');
  } finally { await session.close(); }
}
export async function syncEncodedDocument(kind, item, removed = false) {
  if (!url) return;
  if (!removed) return writeDocuments([document(kind, item)]);
  const session = graph().session();
  try {
    await session.executeWrite(tx => tx.run('MATCH (d:BattirEmbedding {id:$id}) SET d.active=false', { id: kind + ':' + item._id }));
    await removeRedisVector(kind + ':' + item._id);
    await redisClient.incr('semantic:revision');
  } finally { await session.close(); }
}
export async function rebuildEncodedIndex() {
  if (!url || rebuilding) return;
  rebuilding = true;
  const session = graph().session();
  try {
    await ensureRedisVectorIndex();
    await session.run('CREATE CONSTRAINT battir_embedding_id IF NOT EXISTS FOR (d:BattirEmbedding) REQUIRE d.id IS UNIQUE');
    await session.run("CREATE VECTOR INDEX battir_multilingual IF NOT EXISTS FOR (d:BattirEmbedding) ON (d.embedding) OPTIONS {indexConfig: {\x60vector.dimensions\x60: 384, \x60vector.similarity_function\x60: 'cosine'}}");
    await session.run("CALL db.awaitIndex('battir_multilingual', 120)");
    const [sites, reviews] = await Promise.all([
      db().collection('sites').find().toArray(), db().collection('reviews').find().toArray(),
    ]);
    const docs = [...sites.map(x => document('site', x)), ...reviews.map(x => document('review', x))].filter(d => d.text.trim());
    for (let i = 0; i < docs.length; i += 16) await writeDocuments(docs.slice(i, i + 16));
    await pruneRedisVectors(docs.map(d => d.id));
    await redisClient.set('semantic:index:ready', '1');
    ready = true;
  } catch (error) {
    ready = false;
    throw error;
  } finally { rebuilding = false; await session.close(); }
}
export function startEncodedIndex() {
  if (!url) return;
  if (process.env.APP_WORKER_ROLE === 'secondary') {
    const check = async () => {
      try { ready = (await redisClient.get('semantic:index:ready')) === '1'; }
      catch { ready = false; }
    };
    check();
    setInterval(check, 10000).unref();
    return;
  }
  const run = () => rebuildEncodedIndex().catch(error => console.error('[local semantic index]', error.message));
  run();
  setInterval(run, 300000).unref();
}
export async function searchEncoded(query, limit = 8) {
  const revision = await redisClient.get('semantic:revision') || '0';
  const hash = createHash('sha256').update(query).digest('hex');
  const key = 'semantic:results:' + revision + ':' + limit + ':' + hash;
  const cached = await redisClient.get(key);
  if (cached) return JSON.parse(cached);
  const [embedding] = await embedTexts([query]);
  if (redisVectorsEnabled()) {
    try {
      const matches = await searchRedisVectors(embedding, Math.max(1, Math.min(20, limit)));
      await redisClient.set(key, JSON.stringify(matches), { EX: 60 });
      return matches;
    } catch (error) { console.error('[Redis vector search]', error.message); }
  }
  const session = graph().session();
  try {
    const result = await session.executeRead(tx => tx.run(
      "CALL db.index.vector.queryNodes('battir_multilingual', $limit, $embedding) YIELD node, score WHERE node.active = true RETURN node.id AS id, node.kind AS kind, node.siteSlug AS siteSlug, node.title AS title, node.text AS text, score ORDER BY score DESC",
      { limit: neo4j.int(Math.max(1, Math.min(20, limit))), embedding },
    ));
    const matches = result.records.map(row => Object.fromEntries(['id','kind','siteSlug','title','text','score'].map(k => [k, row.get(k)])));
    await redisClient.set(key, JSON.stringify(matches), { EX: 60 });
    return matches;
  } finally { await session.close(); }
}
