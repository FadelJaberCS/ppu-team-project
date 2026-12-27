import { recordDataEvent } from './data-events.js';
import { randomUUID } from 'node:crypto';
import { projectCompletedBooking } from './booking-projections.js';
import { db } from '../db/mongo.js';
import { recordCompletedVisit } from './graph.js';
import { recordCassandraVisit } from '../db/cassandra.js';
import { refreshCassandraSiteSummaries } from './analytics.js';
import { invalidateSite } from './cache.js';

export const tourDurationMs = 3 * 60 * 60 * 1000;
export function bookingEnd(booking) {
  return booking.type === 'stay' && booking.endAt
    ? new Date(booking.endAt) : new Date(new Date(booking.startAt).getTime() + tourDurationMs);
}
function failure(status, message) { return Object.assign(new Error(message), { status }); }

export async function expireBookings() {
  const collection = db().collection('bookings');
  const now = new Date();
  const pending = await collection.find({ status: { $in: ['requested', 'confirmed'] }, startAt: { $lte: now } }).toArray();
  for (const booking of pending) {
    const deadline = booking.status === 'requested' ? new Date(booking.startAt)
      : new Date(bookingEnd(booking).getTime() + 24 * 60 * 60 * 1000);
    if (deadline > now) continue;
    const result = await collection.updateOne(
      { _id: booking._id, status: booking.status },
      { $set: { status: 'expired' }, $push: { statusHistory: { status: 'expired', at: now } } },
    );
    if (result.modifiedCount) await invalidateSite(booking.siteId);
  }
}

export async function isAvailable(providerId, startAt, endAt, excludeId = null) {
  const filter = { providerId, status: 'confirmed', startAt: { $lt: endAt } };
  if (excludeId) filter._id = { $ne: excludeId };
  const existing = await db().collection('bookings').find(filter).toArray();
  return !existing.some((booking) => bookingEnd(booking) > startAt);
}

async function withProviderQueue(providerId, action) {
  const locks = db().collection('booking_locks');
  const owner = randomUUID();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const now = new Date();
    try {
      const lock = await locks.findOneAndUpdate(
        { _id: providerId, expiresAt: { $lte: now } },
        { $set: { owner, expiresAt: new Date(now.getTime() + 30000) } },
        { upsert: true, returnDocument: 'after' },
      );
      if (lock?.owner === owner) {
        try { return await action(); }
        finally { await locks.deleteOne({ _id: providerId, owner }); }
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 75));
  }
  throw failure(409, 'يُحدّث حجز آخر لهذا المقدم الآن. حاول مجددًا.');
}
export async function transitionBooking({ bookingId, actor, status }) {
  await expireBookings();
  const collection = db().collection('bookings');
  const booking = await collection.findOne({ _id: bookingId });
  if (!booking) throw failure(404, 'الحجز غير موجود.');
  const providerActor = actor.role === 'provider' && actor.providerId === booking.providerId;
  const visitorActor = actor.role !== 'provider' && actor._id === booking.visitorId;
  if (!providerActor && !visitorActor) throw failure(403, 'هذا الحجز غير مرتبط بحسابك.');
  const permitted = providerActor
    ? { requested: ['confirmed', 'cancelled'], confirmed: ['completed', 'cancelled'] }
    : { requested: ['cancelled'], confirmed: ['cancelled'] };
  if (!permitted[booking.status]?.includes(status)) throw failure(400, 'لا يمكن تنفيذ هذا الانتقال للحجز.');
  const now = new Date();
  if (status === 'completed' && now < bookingEnd(booking)) {
    throw failure(400, 'يمكن إكمال الحجز بعد انتهاء موعد الخدمة.');
  }
  const update = async () => {
    if (status === 'confirmed') {
      if (new Date(booking.startAt) <= new Date()) throw failure(400, 'انتهى موعد طلب الحجز.');
      if (!(await isAvailable(booking.providerId, new Date(booking.startAt), bookingEnd(booking), bookingId))) {
        throw failure(409, 'مقدم الخدمة لديه حجز مؤكد في هذا الموعد.');
      }
    }
    const result = await collection.updateOne(
      { _id: bookingId, status: booking.status },
      { $set: { status, ...(status === 'completed' ? { projectionPending: ['graph', 'cassandra'] } : {}) }, $push: { statusHistory: { status, at: now } } },
    );
    if (!result.modifiedCount) throw failure(409, 'تغيرت حالة الحجز. حدّث الصفحة.');
  };
  if (status === 'confirmed') await withProviderQueue(booking.providerId, update);
  else await update();

  let graphSynced = true, cassandraSynced = true;
  if (status === 'completed') {
    const result = await projectCompletedBooking({ ...booking, projectionPending: ['graph', 'cassandra'] });
    ({ graphSynced, cassandraSynced } = result);
  }
  await invalidateSite(booking.siteId);
  await recordDataEvent('MongoDB', 'booking.' + status, bookingId);
  return { booking: { ...booking, status, statusHistory: [...(booking.statusHistory || []), { status, at: now }] }, graphSynced, cassandraSynced };
}

