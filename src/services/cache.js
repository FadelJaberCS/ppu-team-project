import { redisClient } from '../db/redis.js';

export async function getJson(key) {
  const value = await redisClient.get(key);
  if (!value) return null;

  try {
    return JSON.parse(value);
  } catch {
    await redisClient.del(key);
    return null;
  }
}

export async function setJson(key, value, seconds = 120) {
  await redisClient.set(key, JSON.stringify(value), { EX: seconds });
}

export async function invalidateSite(slug) {
  await Promise.all([
    redisClient.del(`cache:site:${slug}`),
    redisClient.del('cache:sites:list'),
    redisClient.del('cache:analytics'),
  ]);
}

export async function invalidateAnalytics() {
  await redisClient.del('cache:analytics');
}
