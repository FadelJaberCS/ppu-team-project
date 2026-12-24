import { recordDataEvent } from './data-events.js';
import { db } from '../db/mongo.js';
import { recordCompletedVisit } from './graph.js';
import { recordCassandraVisit } from '../db/cassandra.js';
import { refreshCassandraSiteSummaries } from './analytics.js';

const active = new Map();
async function runProjection(booking) {
  const pending = booking.projectionPending || ['graph', 'cassandra'];
  const result = { graphSynced: !pending.includes('graph'), cassandraSynced: !pending.includes('cassandra') };
  const visitor = pending.includes('graph') ? await db().collection('visitors').findOne({ _id: booking.visitorId }) : null;
  for (const job of pending) {
    try {
      if (job === 'graph') {
        await recordCompletedVisit({ visitorId: booking.visitorId, interests: visitor?.interests || [],
          preferredLanguages: visitor?.preferredLanguages || [], siteId: booking.siteId,
          bookingId: booking._id, visitedAt: new Date(booking.startAt).toISOString() });
      } else if (job === 'cassandra') {
        const month = await recordCassandraVisit({ siteSlug: booking.siteId, bookingId: booking._id,
          visitorId: booking.visitorId, visitedAt: booking.startAt });
        await refreshCassandraSiteSummaries([month]);
      } else continue;
      await recordDataEvent(job === 'graph' ? 'Neo4j' : 'Cassandra', 'visit.projected', booking.siteId);
      await db().collection('bookings').updateOne({ _id: booking._id }, { $pull: { projectionPending: job } });
      result[job + 'Synced'] = true;
    } catch (error) { console.error('[booking projection ' + job + ']', error.message); }
  }
  return result;
}
export function projectCompletedBooking(booking) {
  if (!active.has(booking._id)) {
    const task = runProjection(booking).finally(() => active.delete(booking._id));
    active.set(booking._id, task);
  }
  return active.get(booking._id);
}
export function startProjectionRetries() {
  let running = false;
  const retry = async () => {
    if (running) return;
    running = true;
    try {
      const bookings = await db().collection('bookings').find({
        status: 'completed', projectionPending: { $in: ['graph', 'cassandra'] },
      }).limit(50).toArray();
      for (const booking of bookings) await projectCompletedBooking(booking);
    } catch (error) { console.error('[projection retry]', error.message); }
    finally { running = false; }
  };
  retry();
  setInterval(retry, 30000).unref();
}
