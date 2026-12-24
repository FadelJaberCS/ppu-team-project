import { Client } from 'cassandra-driver';

const keyspace = process.env.CASSANDRA_KEYSPACE || 'heritage_tourism';
if (!/^[a-z][a-z0-9_]{0,47}$/.test(keyspace)) {
  throw new Error('CASSANDRA_KEYSPACE must be a lowercase CQL identifier.');
}

const qualified = `"${keyspace}"`;
let client;

export async function connectCassandra() {
  if (client) return client;

  client = new Client({
    contactPoints: (process.env.CASSANDRA_CONTACT_POINT || 'localhost').split(',').map((value) => value.trim()),
    localDataCenter: process.env.CASSANDRA_DATACENTER || 'datacenter1',
    protocolOptions: { port: Number(process.env.CASSANDRA_PORT || 9042) },
  });
  await client.connect();
  const replication = process.env.CASSANDRA_REPLICATION_MODE === 'network'
    ? "{'class': 'NetworkTopologyStrategy', 'datacenter1': 3}"
    : "{'class': 'SimpleStrategy', 'replication_factor': 1}";
  await client.execute(`CREATE KEYSPACE IF NOT EXISTS ${qualified} WITH replication = ${replication}`);
  await client.execute(
    `CREATE TABLE IF NOT EXISTS ${qualified}.visit_events_by_site_month (
      site_slug text,
      visit_month text,
      visited_at timestamp,
      booking_id text,
      visitor_id text,
      event_type text,
      PRIMARY KEY ((site_slug, visit_month), visited_at, booking_id)
    ) WITH CLUSTERING ORDER BY (visited_at DESC, booking_id ASC)`,
  );
  await client.execute(
    `CREATE TABLE IF NOT EXISTS ${qualified}.site_monthly_summary (
      month text,
      site_slug text,
      visits int,
      updated_at timestamp,
      PRIMARY KEY ((month), site_slug)
    )`,
  );
  return client;
}

function getClient() {
  if (!client) throw new Error('Cassandra is not connected.');
  return client;
}

export async function checkCassandra() {
  await getClient().execute('SELECT release_version FROM system.local');
}

export async function recordCassandraVisit({ siteSlug, bookingId, visitorId, visitedAt }) {
  const timestamp = new Date(visitedAt);
  if (Number.isNaN(timestamp.getTime())) throw new Error('Invalid visit timestamp for Cassandra.');
  const month = timestamp.toISOString().slice(0, 7);
  await getClient().execute(
    `INSERT INTO ${qualified}.visit_events_by_site_month
      (site_slug, visit_month, visited_at, booking_id, visitor_id, event_type)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [siteSlug, month, timestamp, bookingId, visitorId, 'visit'],
    { prepare: true },
  );
  return month;
}

export async function getSiteVisitEvents(siteSlug, month, limit = 8) {
  const result = await getClient().execute(
    `SELECT booking_id, visited_at, event_type
     FROM ${qualified}.visit_events_by_site_month
     WHERE site_slug = ? AND visit_month = ? LIMIT ?`,
    [siteSlug, month, Math.max(1, Math.min(25, Number(limit) || 8))],
    { prepare: true },
  );
  return result.rows.map((row) => ({
    bookingId: row.booking_id,
    visitedAt: row.visited_at,
    eventType: row.event_type,
  }));
}

export async function replaceSiteMonthlySummary(month, rows) {
  const dbClient = getClient();
  await dbClient.execute(
    `DELETE FROM ${qualified}.site_monthly_summary WHERE month = ?`,
    [month],
    { prepare: true },
  );
  if (!rows.length) return;

  await dbClient.batch(rows.map((row) => ({
    query: `INSERT INTO ${qualified}.site_monthly_summary (month, site_slug, visits, updated_at) VALUES (?, ?, ?, ?)`,
    params: [month, row.siteSlug, row.visits, new Date()],
  })), { prepare: true, logged: false });
}

export async function getSiteMonthlySummary(month) {
  const result = await getClient().execute(
    `SELECT site_slug, visits, updated_at
     FROM ${qualified}.site_monthly_summary WHERE month = ?`,
    [month],
    { prepare: true },
  );
  return result.rows.map((row) => ({
    siteSlug: row.site_slug,
    visits: row.visits,
    updatedAt: row.updated_at,
  }));
}

export async function deleteCassandraVisit({ siteSlug, month, bookingId, visitedAt }) {
  const timestamp = new Date(visitedAt);
  if (Number.isNaN(timestamp.getTime()) || timestamp.toISOString().slice(0, 7) !== month) {
    throw new Error('Invalid Cassandra visit partition key.');
  }
  await getClient().execute(
    `DELETE FROM ${qualified}.visit_events_by_site_month
     WHERE site_slug = ? AND visit_month = ? AND visited_at = ? AND booking_id = ?`,
    [siteSlug, month, timestamp, bookingId],
    { prepare: true },
  );
}

export async function closeCassandra() {
  if (client) {
    const connected = client;
    client = undefined;
    await connected.shutdown();
  }
}

