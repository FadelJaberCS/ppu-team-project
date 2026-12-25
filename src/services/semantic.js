import { encoderReady, searchEncoded, syncEncodedDocument } from './semantic-encoder.js';
import neo4j from 'neo4j-driver';
import { graph } from '../db/neo4j.js';
import { db } from '../db/mongo.js';

// A small, curated multilingual concept vocabulary for the course demonstration.
const concepts = [
  ['زراع', 'مدرج', 'زيتون', 'agricultur', 'terrace', 'olive'],
  ['طبيعه', 'وادي', 'جبل', 'مسار', 'طبيعي', 'nature', 'valley', 'hiking'],
  ['دير', 'كنيس', 'حجاج', 'مسيحي', 'monastery', 'church', 'pilgrim'],
  ['مسجد', 'قبه', 'اسلام', 'صخره', 'mosque', 'islamic', 'dome'],
  ['اثر', 'تنقيب', 'روماني', 'archaeolog', 'roman', 'excavat'],
  ['عماره', 'مباني', 'حجر', 'قصر', 'architecture', 'palace', 'stone'],
  ['سوق', 'تجار', 'حرف', 'صابون', 'market', 'craft', 'soap'],
  ['تاريخ', 'قديم', 'تراث', 'history', 'heritage', 'historic'],
  ['ماء', 'مياه', 'ري', 'عين', 'water', 'irrigation', 'spring'],
  ['جول', 'مرشد', 'شرح', 'guide', 'tour', 'explain'],
  ['اقام', 'ضياف', 'غرف', 'فندق', 'stay', 'guesthouse', 'hotel'],
  ['عائل', 'اطفال', 'اسره', 'family', 'children'],
  ['طعام', 'فطور', 'وجبه', 'food', 'breakfast', 'meal'],
  ['فسيفساء', 'زخرف', 'حمام', 'mosaic', 'decorat', 'bath'],
  ['مشي', 'رياضه', 'تسلق', 'walk', 'hike', 'climb'],
  ['ثقافه', 'متحف', 'فن', 'culture', 'museum', 'art'],
  ['تنظيم', 'خدمه', 'مريح', 'تجربه', 'service', 'comfortable', 'experience'],
  ['اطلاله', 'منظر', 'جمال', 'view', 'scenic', 'landscape'],
];
function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
}
export function conceptVector(text) {
  const normalized = normalize(text);
  const vector = concepts.map((terms) => Number(terms.some((term) => normalized.includes(normalize(term)))));
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return length ? vector.map((value) => value / length) : null;
}
export async function ensureSemanticIndex() {
  const session = graph().session();
  try {
    await session.run("CREATE VECTOR INDEX heritage_search IF NOT EXISTS FOR (d:HeritageSearchDocument) ON (d.embedding) OPTIONS {indexConfig: {\x60vector.dimensions\x60: 18, \x60vector.similarity_function\x60: 'cosine'}}");
    await session.run("CALL db.awaitIndex('heritage_search', 120)");
  } finally { await session.close(); }
}
function documentFor(kind, item) {
  const site = kind === 'site';
  const id = kind + ':' + item._id;
  const text = site ? [item.nameAr, item.descriptionAr, item.officialProfile?.summaryAr, ...(item.interests || [])].filter(Boolean).join(' ') : item.text;
  return { id, kind, siteSlug: site ? item.slug : item.siteId, title: site ? item.nameAr : 'مراجعة زائر', text, embedding: conceptVector(text) };
}
export async function syncSearchDocument(kind, item) {
  const document = documentFor(kind, item);
  const session = graph().session();
  try {
    await session.executeWrite((tx) => tx.run(
      'MERGE (d:HeritageSearchDocument {id: $id}) SET d.kind = $kind, d.siteSlug = $siteSlug, d.title = $title, d.text = $text, d.embedding = $embedding, d.active = $active',
      { ...document, active: Boolean(document.embedding) },
    ));
  } finally { await session.close(); }
}
export async function deactivateSearchDocument(kind, id) {
  const session = graph().session();
  try {
    await session.executeWrite((tx) => tx.run('MATCH (d:HeritageSearchDocument {id: $id}) SET d.active = false', { id: kind + ':' + id }));
  } finally { await session.close(); }
}
export async function rebuildSemanticIndex() {
  await ensureSemanticIndex();
  const [sites, reviews] = await Promise.all([
    db().collection('sites').find().toArray(), db().collection('reviews').find().toArray(),
  ]);
  const documents = [...sites.map((item) => documentFor('site', item)), ...reviews.map((item) => documentFor('review', item))];
  for (const document of documents) {
    await syncSearchDocument(document.kind, document.kind === 'site'
      ? { _id: document.id.slice(5), slug: document.siteSlug, nameAr: document.title, descriptionAr: document.text, interests: [] }
      : { _id: document.id.slice(7), siteId: document.siteSlug, text: document.text });
  }
  const session = graph().session();
  try {
    await session.executeWrite((tx) => tx.run(
      'MATCH (d:HeritageSearchDocument) WHERE NOT d.id IN $ids SET d.active = false',
      { ids: documents.map((document) => document.id) },
    ));
  } finally { await session.close(); }
  return documents.length;
}
async function searchConcepts(query, limit = 8) {
  const embedding = conceptVector(query);
  if (!embedding) return [];
  const session = graph().session();
  try {
    const result = await session.executeRead((tx) => tx.run(
      "CALL db.index.vector.queryNodes('heritage_search', $limit, $embedding) YIELD node, score WHERE node.active = true AND score >= 0.6 RETURN node.id AS id, node.kind AS kind, node.siteSlug AS siteSlug, node.title AS title, node.text AS text, score ORDER BY score DESC",
      { limit: neo4j.int(Math.max(1, Math.min(20, limit))), embedding },
    ));
    return result.records.map((record) => Object.fromEntries(['id', 'kind', 'siteSlug', 'title', 'text', 'score'].map((key) => [key, record.get(key)])));
  } finally { await session.close(); }
}
export async function syncReviewSearch(review, removed = false) {
  try { await syncEncodedDocument('review', review, removed); }
  catch (error) { console.error('[encoded review projection]', error.message); }
  try {
    if (removed) await deactivateSearchDocument('review', review._id);
    else await syncSearchDocument('review', review);
  } catch (error) { console.error('[semantic projection]', error.message); }
}

export async function searchSemantic(query, limit = 8) {
  if (encoderReady()) {
    try { return await searchEncoded(query, limit); }
    catch (error) { console.error('[encoded search]', error.message); }
  }
  return searchConcepts(query, limit);
}
export function semanticMode() { return encoderReady() ? 'multilingual' : 'concepts'; }