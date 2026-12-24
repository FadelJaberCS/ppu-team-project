import { api, el, node } from './service-common.js';
const examples = {
  'booking.requested': 'db.bookings.insertOne(booking)',
  'booking.confirmed': 'db.bookings.updateOne({ _id, status: "requested" }, { $set: { status: "confirmed" } })',
  'booking.cancelled': 'db.bookings.updateOne({ _id }, { $set: { status: "cancelled" } })',
  'booking.completed': 'db.bookings.updateOne({ _id }, { $set: { status: "completed" } })',
  'review.created': 'db.reviews.insertOne(review)',
  'review.deleted': 'db.reviews.deleteOne({ _id, visitorId })',
  'site.cache-hit': 'GET cache:site:{slug}',
  'site.cached': 'SET cache:site:{slug} <json> EX 120',
  'site.connections-read': 'MATCH (s:Site {slug: $slug})-[:NEAR]-(nearby:Site) RETURN nearby',
  'site.visits-read': 'SELECT booking_id, visited_at FROM visit_events_by_site_month WHERE site_slug = ? AND visit_month = ?',
  'visit.projected': 'Neo4j: MERGE (v:Visitor {id: $visitorId})-[r:VISITED {bookingId: $bookingId}]->(s:Site)\nCassandra: INSERT INTO visit_events_by_site_month (...) VALUES (...)',
  'projection.retry': 'إعادة محاولة إسقاط البيانات المعلقة إلى Neo4j',
};
let busy = false;
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    const { events } = await api('/database-events');
    const root = el('eventFeed'); root.replaceChildren();
    for (const event of events) {
      const row = node('li', null, 'event-row');
      const heading = node('div', null, 'event-heading');
      heading.append(node('strong', event.store), node('span', event.operation + (event.entity ? ' · ' + event.entity : '')),
        node('time', new Date(event.createdAt).toLocaleTimeString('ar-PS')));
      row.append(heading);
      const example = examples[event.operation];
      if (example) {
        const details = node('details', null, 'event-example');
        const code = node('pre', example); code.dir = 'ltr';
        details.append(node('summary', 'نموذج توضيحي للعملية'), code); row.append(details);
      }
      root.append(row);
    }
    if (!events.length) root.append(node('li', 'ستظهر تغيّرات المنصة هنا عند تنفيذ العمليات.'));
  } catch { el('eventFeed').replaceChildren(node('li', 'تعذر قراءة سجل التغيّرات.')); }
  finally { busy = false; }
}
refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 15000);
