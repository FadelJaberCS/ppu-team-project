import { randomUUID } from 'node:crypto';
import { db } from '../db/mongo.js';
import { graph } from '../db/neo4j.js';
import { redisClient } from '../db/redis.js';

const knownCities = {
  'القدس': ['jerusalem', 'Jerusalem'],
  'بيت لحم': ['bethlehem', 'Bethlehem'],
  'أريحا': ['jericho', 'Jericho'],
  'الخليل': ['hebron', 'Hebron'],
  'نابلس': ['nablus', 'Nablus'],
};
const localityOverrides = {
  sebastia: { cityAr: 'نابلس', localityAr: 'سبسطية' },
  'battir-terraces': { cityAr: 'بيت لحم', localityAr: 'بتير' },
};

export async function syncCatalogGraph(city, site = null) {
  const session = graph().session();
  try {
    await session.executeWrite(async tx => {
      await tx.run(
        'MERGE (c:City {name: $name}) SET c.nameAr = $nameAr, c.id = $id',
        { name: city.name, nameAr: city.nameAr, id: city._id },
      );
      if (site) {
        await tx.run(
          `MATCH (c:City {name: $city})
           MERGE (s:Site {slug: $slug})
           SET s.name = $name, s.nameAr = $nameAr, s.cityAr = $cityAr,
               s.category = $category, s.tags = $tags
           WITH s, c
           OPTIONAL MATCH (s)-[old:IN_CITY]->(previous:City)
           WHERE previous <> c
           DELETE old
           WITH DISTINCT s, c
           MERGE (s)-[:IN_CITY]->(c)`,
          { city: city.name, slug: site.slug, name: site.name, nameAr: site.nameAr,
            cityAr: city.nameAr, category: site.category, tags: site.tags || [] },
        );
      }
    });
  } finally { await session.close(); }
}

export async function clearCatalogCache() {
  const keys = [];
  for await (const key of redisClient.scanIterator({ MATCH: 'cache:sites:list:*', COUNT: 100 })) {
    keys.push(...(Array.isArray(key) ? key : [key]));
  }
  if (keys.length) await redisClient.del(keys);
}

export async function initializeCityCatalog() {
  const database = db();
  const cities = database.collection('cities');
  const sites = database.collection('sites');
  await cities.createIndex({ nameAr: 1 }, { unique: true });
  await sites.createIndex({ cityId: 1 });
  for (const city of await cities.find().toArray()) await syncCatalogGraph(city);
  for (const site of await sites.find().toArray()) {
    const override = localityOverrides[site.slug];
    const cityAr = override?.cityAr || site.cityAr;
    if (!cityAr) continue;
    let city = site.cityId ? await cities.findOne({ _id: site.cityId }) : null;
    if (override && city?.nameAr !== cityAr) city = null;
    if (!city) {
      const known = knownCities[cityAr];
      city = await cities.findOne({ nameAr: cityAr });
      if (!city) {
        city = { _id: known?.[0] || randomUUID(), name: known?.[1] || site.city || cityAr, nameAr: cityAr };
        await cities.insertOne(city);
      }
    }
    const fields = { cityId: city._id, city: city.name, cityAr: city.nameAr };
    if (override) fields.localityAr = override.localityAr;
    await sites.updateOne({ _id: site._id }, { $set: fields });
    await redisClient.del('cache:site:' + site.slug);
    await syncCatalogGraph(city, { ...site, ...fields });
  }
  await clearCatalogCache();
}
