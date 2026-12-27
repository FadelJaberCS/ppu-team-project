import { MongoClient } from 'mongodb';

let client;
let database;

export async function connectMongo() {
  const uri = process.env.BATTIR_MONGO_URI || process.env.MONGO_URI;
  client = new MongoClient(uri, { writeConcern: { w: 'majority' } });
  await client.connect();
  database = client.db('heritage_tourism');
  await ensureIndexes();
  return database;
}

export function db() {
  if (!database) throw new Error('MongoDB is not connected.');
  return database;
}

export async function ensureIndexes() {
  const database = db();
  await Promise.all([
    database.collection('visitors').createIndex({ email: 1 }, { unique: true }),
    database.collection('sites').createIndex({ slug: 1 }, { unique: true }),
    database.collection('sites').createIndex({ city: 1, category: 1 }),
    database.collection('providers').createIndex({ kind: 1, name: 1 }),
    database.collection('visitors').createIndex({ graphProfilePending: 1 }, { partialFilterExpression: { graphProfilePending: true } }),
    database.collection('cities').createIndex({ graphProjectionPending: 1 }, { partialFilterExpression: { graphProjectionPending: true } }),
    database.collection('sites').createIndex({ graphProjectionPending: 1 }, { partialFilterExpression: { graphProjectionPending: true } }),
    database.collection('booking_locks').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    database.collection('bookings').createIndex({ status: 1, projectionPending: 1 }),
    database.collection('bookings').createIndex({ visitorId: 1, createdAt: -1 }),
    database.collection('bookings').createIndex({ siteId: 1, status: 1, startAt: 1 }),
    database.collection('reviews').createIndex({ siteId: 1, createdAt: -1 }),
    database.collection('reviews').createIndex({ providerId: 1, createdAt: -1 }),
    database.collection('reviews').createIndex(
      { visitorId: 1, siteId: 1 },
      { unique: true, partialFilterExpression: { siteId: { $type: 'string' } } },
    ),
  ]);
}

export async function closeMongo() {
  await client?.close();
}
