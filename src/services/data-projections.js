import { db } from '../db/mongo.js';
import { updateVisitorProfile } from './graph.js';
import { syncCatalogGraph } from './city-catalog.js';
import { recordDataEvent } from './data-events.js';

export async function syncVisitorProjection(visitor) {
  try {
    const revision = visitor.profileRevision || 0;
    await updateVisitorProfile({ visitorId: visitor._id, interests: visitor.interests || [],
      preferredLanguages: visitor.preferredLanguages || [], revision });
    await db().collection('visitors').updateOne(
      { _id: visitor._id, profileRevision: revision }, { $set: { graphProfilePending: false } },
    );
    return true;
  } catch (error) { console.error('[visitor projection]', error.message); return false; }
}
export async function syncCatalogProjection(city, site = null) {
  try {
    await syncCatalogGraph(city, site);
    const collection = db().collection(site ? 'sites' : 'cities');
    await collection.updateOne({ _id: (site || city)._id }, { $set: { graphProjectionPending: false } });
    return true;
  } catch (error) { console.error('[catalog projection]', error.message); return false; }
}
export function startDataProjectionRetries() {
  let running = false;
  async function retry() {
    if (running) return;
    running = true;
    try {
      const visitors = await db().collection('visitors').find({ graphProfilePending: true }).limit(50).toArray();
      for (const visitor of visitors) await syncVisitorProjection(visitor);
      const cities = await db().collection('cities').find({ graphProjectionPending: true }).limit(50).toArray();
      for (const city of cities) await syncCatalogProjection(city);
      const sites = await db().collection('sites').find({ graphProjectionPending: true }).limit(50).toArray();
      for (const site of sites) {
        const city = await db().collection('cities').findOne({ _id: site.cityId });
        if (city) await syncCatalogProjection(city, site);
      }
      if (visitors.length || cities.length || sites.length) {
        await recordDataEvent('Neo4j', 'projection.retry', String(visitors.length + cities.length + sites.length));
      }
    } catch (error) { console.error('[data projection retry]', error.message); }
    finally { running = false; }
  }
  retry();
  setInterval(retry, 30000).unref();
}
