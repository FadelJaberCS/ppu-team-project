import { redisClient } from '../db/redis.js';
const key = 'battir:events';
export async function recordDataEvent(store, operation, entity = '') {
  try {
    const event = JSON.stringify({ store, operation, entity: String(entity).slice(0, 120), createdAt: new Date() });
    await redisClient.multi().lPush(key, event).lTrim(key, 0, 79).expire(key, 86400).exec();
  } catch (error) { console.error('[data event]', error.message); }
}
export async function recentDataEvents() {
  return (await redisClient.lRange(key, 0, 79)).map(value => JSON.parse(value));
}
