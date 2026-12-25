import { graph } from '../db/neo4j.js';

export async function upsertGraphSeed({ sites, providers, visitors, completedBookings }) {
  const driver = graph();
  const session = driver.session();

  try {
    await session.run('CREATE CONSTRAINT site_slug IF NOT EXISTS FOR (site:Site) REQUIRE site.slug IS UNIQUE');
    await session.run('CREATE CONSTRAINT visitor_id IF NOT EXISTS FOR (visitor:Visitor) REQUIRE visitor.id IS UNIQUE');
    await session.run('CREATE CONSTRAINT guide_id IF NOT EXISTS FOR (guide:Guide) REQUIRE guide.id IS UNIQUE');
    await session.run('CREATE CONSTRAINT provider_id IF NOT EXISTS FOR (provider:Provider) REQUIRE provider.id IS UNIQUE');
    await session.run('CREATE CONSTRAINT city_name IF NOT EXISTS FOR (city:City) REQUIRE city.name IS UNIQUE');

    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MERGE (city:City {name: row.city})
       SET city.nameAr = row.cityAr
       MERGE (site:Site {slug: row.slug})
       SET site.nameAr = row.nameAr,
           site.name = row.name,
           site.cityAr = row.cityAr,
           site.category = row.category,
           site.tags = row.tags
       MERGE (site)-[:IN_CITY]->(city)`,
      {
        rows: sites.map((site) => ({
          slug: site.slug,
          name: site.name,
          nameAr: site.nameAr,
          city: site.city,
          cityAr: site.cityAr,
          category: site.category,
          tags: site.tags,
        })),
      },
    ));

    const nearbyPairs = sites.flatMap((site) => (site.nearby || []).map((slug) => ({
      from: site.slug,
      to: slug,
    })));
    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MATCH (a:Site {slug: row.from})
       MATCH (b:Site {slug: row.to})
       MERGE (a)-[:NEAR]-(b)`,
      { rows: nearbyPairs },
    ));

    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MERGE (guide:Guide:Provider {id: row.id})
       SET guide.name = row.name,
           guide.nameAr = row.nameAr,
           guide.languages = row.languages,
           guide.kind = 'guide'
       WITH guide, row
       UNWIND row.siteSlugs AS slug
       MATCH (site:Site {slug: slug})
       MERGE (guide)-[:COVERS]->(site)`,
      {
        rows: providers.filter((provider) => provider.kind === 'guide').map((provider) => ({
          id: provider._id,
          name: provider.name,
          nameAr: provider.nameAr,
          languages: provider.languages,
          siteSlugs: provider.siteSlugs,
        })),
      },
    ));

    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MERGE (house:Guesthouse:Provider {id: row.id})
       SET house.name = row.name,
           house.nameAr = row.nameAr,
           house.services = row.services,
           house.kind = 'guesthouse'
       WITH house, row
       UNWIND row.siteSlugs AS slug
       MATCH (site:Site {slug: slug})
       MERGE (house)-[:SERVES]->(site)`,
      {
        rows: providers.filter((provider) => provider.kind === 'guesthouse').map((provider) => ({
          id: provider._id,
          name: provider.name,
          nameAr: provider.nameAr,
          services: provider.services,
          siteSlugs: provider.siteSlugs,
        })),
      },
    ));

    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MERGE (visitor:Visitor {id: row.id})
       SET visitor.interests = row.interests,
           visitor.preferredLanguages = row.preferredLanguages`,
      {
        rows: visitors.map((visitor) => ({
          id: visitor._id,
          interests: visitor.interests,
          preferredLanguages: visitor.preferredLanguages,
        })),
      },
    ));

    await session.executeWrite((tx) => tx.run(
      `UNWIND $rows AS row
       MATCH (visitor:Visitor {id: row.visitorId})
       MATCH (site:Site {slug: row.siteId})
       MERGE (visitor)-[visit:VISITED {bookingId: row.bookingId}]->(site)
       SET visit.visitedAt = row.visitedAt`,
      {
        rows: completedBookings.map((booking) => ({
          visitorId: booking.visitorId,
          siteId: booking.siteId,
          bookingId: booking._id,
          visitedAt: booking.startAt.toISOString(),
        })),
      },
    ));
  } finally {
    await session.close();
  }
}

export async function getSiteConnections(slug) {
  const session = graph().session();

  try {
    const nearbyResult = await session.executeRead((tx) => tx.run(
      `MATCH (site:Site {slug: $slug})
       OPTIONAL MATCH (site)-[:NEAR]-(nearby:Site)
       RETURN collect(DISTINCT CASE WHEN nearby IS NULL THEN null ELSE {
         slug: nearby.slug,
         name: nearby.name,
         nameAr: nearby.nameAr,
         cityAr: nearby.cityAr
       } END) AS nearby`,
      { slug },
    ));
    const guideResult = await session.executeRead((tx) => tx.run(
      `MATCH (site:Site {slug: $slug})
       OPTIONAL MATCH (guide:Guide)-[:COVERS]->(site)
       RETURN collect(DISTINCT CASE WHEN guide IS NULL THEN null ELSE {
         id: guide.id,
         name: guide.name,
         nameAr: guide.nameAr,
         languages: guide.languages
       } END) AS guides`,
      { slug },
    ));
    const providerResult = await session.executeRead((tx) => tx.run(
      `MATCH (site:Site {slug: $slug})
       OPTIONAL MATCH (provider:Provider)-[:COVERS|SERVES]->(site)
       RETURN collect(DISTINCT CASE WHEN provider IS NULL THEN null ELSE {
         id: provider.id,
         nameAr: provider.nameAr,
         kind: provider.kind
       } END) AS providers`,
      { slug },
    ));

    return {
      nearby: nearbyResult.records[0]?.get('nearby')?.filter(Boolean) ?? [],
      guides: guideResult.records[0]?.get('guides')?.filter(Boolean) ?? [],
      providers: providerResult.records[0]?.get('providers')?.filter(Boolean) ?? [],
    };
  } finally {
    await session.close();
  }
}

export async function recordCompletedVisit({ visitorId, interests = [], preferredLanguages = [], siteId, bookingId, visitedAt }) {
  const session = graph().session();

  try {
    await session.executeWrite((tx) => tx.run(
      `MERGE (visitor:Visitor {id: $visitorId})
       ON CREATE SET visitor.interests = $interests,
                     visitor.preferredLanguages = $preferredLanguages
       MATCH (site:Site {slug: $siteId})
       MERGE (visitor)-[visit:VISITED {bookingId: $bookingId}]->(site)
       SET visit.visitedAt = $visitedAt`,
      { visitorId, interests, preferredLanguages, siteId, bookingId, visitedAt },
    ));
  } finally {
    await session.close();
  }
}

export async function updateVisitorProfile({ visitorId, interests, preferredLanguages, revision = 0 }) {
  const session = graph().session();

  try {
    await session.executeWrite((tx) => tx.run(
      `MERGE (visitor:Visitor {id: $visitorId}) WITH visitor WHERE coalesce(visitor.profileRevision, 0) <= $revision SET visitor.interests = $interests, visitor.preferredLanguages = $preferredLanguages, visitor.profileRevision = $revision`,
      { visitorId, interests, preferredLanguages, revision },
    ));
  } finally {
    await session.close();
  }
}

export async function upsertNearbyRelation(fromSlug, toSlug) {
  const session = graph().session();

  try {
    const result = await session.executeWrite((tx) => tx.run(
      `MATCH (from:Site {slug: $fromSlug}), (to:Site {slug: $toSlug})
       WHERE from <> to
       MERGE (from)-[:NEAR]-(to)
       RETURN count(*) AS matched`,
      { fromSlug, toSlug },
    ));
    return result.records[0]?.get('matched').toNumber() ?? 0;
  } finally {
    await session.close();
  }
}

export async function deleteNearbyRelation(fromSlug, toSlug) {
  const session = graph().session();

  try {
    const result = await session.executeWrite((tx) => tx.run(
      `MATCH (:Site {slug: $fromSlug})-[relation:NEAR]-(:Site {slug: $toSlug})
       WITH collect(relation) AS relations, count(relation) AS removed
       FOREACH (item IN relations | DELETE item)
       RETURN removed`,
      { fromSlug, toSlug },
    ));
    return result.records[0]?.get('removed').toNumber() ?? 0;
  } finally {
    await session.close();
  }
}

export async function getRecommendations(visitorId) {
  const session = graph().session();

  try {
    const result = await session.executeRead((tx) => tx.run(
      `MATCH (me:Visitor {id: $visitorId})-[:VISITED]->(:Site)<-[:VISITED]-(similar:Visitor)
       WHERE similar <> me
       MATCH (similar)-[:VISITED]->(suggestion:Site)
       WHERE NOT (me)-[:VISITED]->(suggestion)
       RETURN suggestion.slug AS slug,
              suggestion.nameAr AS nameAr,
              count(DISTINCT similar) AS similarVisitors
       ORDER BY similarVisitors DESC, suggestion.slug
       LIMIT 5`,
      { visitorId },
    ));

    return result.records.map((record) => ({
      slug: record.get('slug'),
      nameAr: record.get('nameAr'),
      similarVisitors: record.get('similarVisitors').toNumber(),
    }));
  } finally {
    await session.close();
  }
}
