import 'dotenv/config';
import { connectMongo, closeMongo, db } from './db/mongo.js';
import { connectCassandra, closeCassandra, recordCassandraVisit } from './db/cassandra.js';
import { refreshCassandraSiteSummaries } from './services/analytics.js';

try {
  await Promise.all([connectMongo(), connectCassandra()]);
  const bookings = await db().collection('bookings').find({ status: 'completed' }).toArray();
  const months = new Set();
  for (const booking of bookings) {
    const month = await recordCassandraVisit({
      siteSlug: booking.siteId,
      bookingId: booking._id,
      visitorId: booking.visitorId,
      visitedAt: booking.startAt,
    });
    months.add(month);
  }
  await refreshCassandraSiteSummaries([...months]);
  console.log('Rebuilt Cassandra summaries from ' + bookings.length + ' completed bookings.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([closeMongo(), closeCassandra()]);
}
