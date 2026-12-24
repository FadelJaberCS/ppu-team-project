import { db } from '../db/mongo.js';
import { graph } from '../db/neo4j.js';
import { schemas } from './database-dashboard.js';

const typeOf = value => value === null ? 'null' : value instanceof Date ? 'date' :
  Array.isArray(value) ? 'array' : typeof value === 'object' ? 'object' : typeof value;
function fieldsFrom(rows) {
  const fields = new Map();
  for (const row of rows) for (const [key, value] of Object.entries(row)) {
    if (!fields.has(key)) fields.set(key, new Set());
    fields.get(key).add(typeOf(value));
  }
  return [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([key, types]) => key + ' · ' + [...types].join(' / '));
}
export async function observedSchemas() {
  const result = structuredClone(schemas);
  try {
    for (const item of result.MongoDB.items) {
      const collection = db().collection(item[0]);
      const [rows, indexes, count] = await Promise.all([
        collection.find().limit(200).toArray(), collection.indexes(), collection.countDocuments(),
      ]);
      if (rows.length) item[1] = fieldsFrom(rows);
      item[2] = indexes.map(index => JSON.stringify(index.key) + (index.unique ? ' · unique' : '') + (index.partialFilterExpression ? ' · partial' : ''));
      item[3] = count;
    }
  } catch (error) { console.error('[schema metadata MongoDB]', error.message); }
  const session = graph().session();
  try {
    for (const item of result.Neo4j.items) {
      const label = item[0].split(' / ')[0];
      if (!['Site','City','Visitor','Guide','Guesthouse'].includes(label)) continue;
      const rows = await session.executeRead(tx => tx.run('MATCH (n:' + label + ') RETURN properties(n) AS props LIMIT 100'));
      if (rows.records.length) item[1] = fieldsFrom(rows.records.map(r => r.get('props')));
    }
  } catch (error) { console.error('[schema metadata Neo4j]', error.message); }
  finally { await session.close(); }
  return result;
}
