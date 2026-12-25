import neo4j from 'neo4j-driver';

let driver;

export function connectNeo4j() {
  driver = neo4j.driver(
    process.env.NEO4J_URI,
    neo4j.auth.basic(process.env.NEO4J_USER, process.env.NEO4J_PASSWORD),
  );
  return driver.verifyConnectivity();
}

export function graph() {
  if (!driver) throw new Error('Neo4j is not connected.');
  return driver;
}

export async function closeNeo4j() {
  await driver?.close();
}
