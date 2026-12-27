import { redisClient } from '../db/redis.js';

export const redisVectorsEnabled = () => process.env.REDIS_VECTOR_SEARCH === '1';
const index = 'battir:vec:index';
const prefix = 'battir:vec:doc:';
const ids = 'battir:vec:ids';
const keyFor = id => prefix + Buffer.from(id).toString('base64url');
function vectorBytes(vector) {
  const bytes = Buffer.alloc(vector.length * 4);
  vector.forEach((value, i) => bytes.writeFloatLE(value, i * 4));
  return bytes;
}
export async function ensureRedisVectorIndex() {
  if (!redisVectorsEnabled()) return;
  try {
    await redisClient.sendCommand(['FT.CREATE', index, 'ON', 'HASH', 'PREFIX', '1', prefix,
      'SCHEMA', 'kind', 'TAG', 'siteSlug', 'TAG', 'embedding', 'VECTOR', 'FLAT', '6',
      'TYPE', 'FLOAT32', 'DIM', '384', 'DISTANCE_METRIC', 'COSINE']);
  } catch (error) {
    if (!/index already exists/i.test(error.message)) throw error;
  }
}
export async function putRedisVectors(documents, vectors) {
  if (!redisVectorsEnabled()) return;
  for (let i = 0; i < documents.length; i++) {
    const d = documents[i];
    await redisClient.sendCommand(['HSET', keyFor(d.id), 'id', d.id, 'kind', d.kind,
      'siteSlug', d.siteSlug || '', 'title', d.title, 'text', d.text,
      'embedding', vectorBytes(vectors[i])]);
    await redisClient.sAdd(ids, d.id);
  }
}
export async function removeRedisVector(id) {
  if (!redisVectorsEnabled()) return;
  await redisClient.del(keyFor(id));
  await redisClient.sRem(ids, id);
}
export async function pruneRedisVectors(validIds) {
  if (!redisVectorsEnabled()) return;
  const valid = new Set(validIds);
  for (const id of await redisClient.sMembers(ids)) if (!valid.has(id)) await removeRedisVector(id);
}
export async function searchRedisVectors(vector, limit) {
  const raw = await redisClient.sendCommand(['FT.SEARCH', index, '*=>[KNN $K @embedding $B AS distance]',
    'PARAMS', '4', 'K', String(limit), 'B', vectorBytes(vector), 'SORTBY', 'distance',
    'RETURN', '6', 'id', 'kind', 'siteSlug', 'title', 'text', 'distance', 'DIALECT', '2']);
  const rows = Array.isArray(raw)
    ? Array.from({ length: Math.floor((raw.length - 1) / 2) }, (_, i) => {
        const fields = raw[2 + i * 2], row = {};
        for (let j = 0; j < fields.length; j += 2) row[String(fields[j])] = String(fields[j + 1]);
        return row;
      })
    : (raw.results || []).map(result => result.extra_attributes || {});
  return rows.map(row => ({ id: String(row.id), kind: String(row.kind), siteSlug: String(row.siteSlug),
    title: String(row.title), text: String(row.text), score: 1 - Number(row.distance) }));
}
