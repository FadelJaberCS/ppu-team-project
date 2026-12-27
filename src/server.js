import { startDataProjectionRetries } from './services/data-projections.js';
import { startProjectionRetries } from './services/booking-projections.js';
import { startEncodedIndex } from './services/semantic-encoder.js';
import { initializeCityCatalog } from './services/city-catalog.js';
import { expireBookings } from './services/bookings.js';
import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import { RedisStore } from 'connect-redis';
import { apiRouter } from './routes/api.js';
import { connectMongo, closeMongo } from './db/mongo.js';
import { connectNeo4j, closeNeo4j } from './db/neo4j.js';
import { connectRedis, closeRedis, redisClient } from './db/redis.js';
import { connectCassandra, closeCassandra } from './db/cassandra.js';

const app = express();
const port = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
app.use(session({
  name: 'heritage.sid',
  store: new RedisStore({ client: redisClient, prefix: 'heritage:sessions:' }),
  secret: process.env.SESSION_SECRET || 'local-development-secret-change-before-sharing',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.SESSION_COOKIE_SECURE === 'true',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  },
}));

app.use('/api', apiRouter);
app.use(express.static('public', { extensions: ['html'] }));

app.use((error, _req, res, _next) => {
  console.error('[server]', error);
  res.status(500).json({ error: 'تعذر إكمال الطلب.' });
});

async function start() {
  await Promise.all([connectMongo(), connectNeo4j(), connectRedis(), connectCassandra()]);
  if (process.env.APP_WORKER_ROLE !== 'secondary') await initializeCityCatalog();
  startEncodedIndex();
  await expireBookings();
  if (process.env.APP_WORKER_ROLE !== 'secondary') { startProjectionRetries(); startDataProjectionRetries(); }
  setInterval(() => expireBookings().catch((error) => console.error('[booking expiry]', error.message)), 60000).unref();
  app.listen(port, () => console.log(`Heritage platform ready at http://localhost:${port}`));
}

async function shutdown(signal) {
  console.log(`Received ${signal}; closing database connections.`);
  await Promise.allSettled([closeMongo(), closeNeo4j(), closeRedis(), closeCassandra()]);
  process.exit(0);
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

start().catch((error) => {
  console.error('[startup]', error);
  process.exit(1);
});
