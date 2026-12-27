import { createClient } from 'redis';

export const redisClient = createClient({ url: process.env.REDIS_URL });
redisClient.on('error', (error) => console.error('[redis]', error.message));

export async function connectRedis() {
  if (!redisClient.isOpen) await redisClient.connect();
  return redisClient;
}

export async function closeRedis() {
  if (redisClient.isOpen) await redisClient.quit();
}
