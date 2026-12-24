import test from 'node:test';
import assert from 'node:assert/strict';

const base = process.env.BASE_URL || 'http://localhost:3000';
async function get(path) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, 200, path);
  return response.json();
}
test('all four data stores respond to the monitor', async () => {
  const { databases } = await get('/api/database-dashboard');
  for (const name of ['MongoDB', 'Neo4j', 'Cassandra', 'Redis']) {
    assert.equal(databases[name].status, 'ok', name);
    assert.ok(Array.isArray(databases[name].counts), name);
  }
});
test('schema view includes observed collections and graph labels', async () => {
  const { schemas } = await get('/api/database-schemas');
  assert.ok(schemas.MongoDB.items.some(([name]) => name === 'sites'));
  assert.ok(schemas.Neo4j.items.some(([name]) => name === 'Site'));
  assert.ok(schemas.Cassandra.items.some(([name]) => name === 'visit_events_by_site_month'));
  assert.ok(schemas.Redis.items.length);
});
test('site details combine catalog and graph data', async () => {
  const { site } = await get('/api/sites/hisham-palace');
  assert.equal(site.slug, 'hisham-palace');
  assert.ok(site.connections || site.nearby || site.guides || site.providers);
});
test('multilingual search uses the local encoder when enabled', async () => {
  const result = await get('/api/semantic-search?q=' + encodeURIComponent('مدرجات الزيتون'));
  assert.ok(Array.isArray(result.matches));
  if (process.env.EXPECT_MULTILINGUAL === '1') {
    assert.equal(result.mode, 'multilingual');
    assert.ok(result.matches.length > 0);
  }
});
