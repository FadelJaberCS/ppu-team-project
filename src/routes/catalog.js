import { syncEncodedDocument } from '../services/semantic-encoder.js';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/mongo.js';
import { clearCatalogCache } from '../services/city-catalog.js';
import { syncCatalogProjection } from '../services/data-projections.js';

function problem(status, message) { return Object.assign(new Error(message), { status }); }
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
function text(value, label, max = 120, required = true) {
  const result = String(value ?? '').trim();
  if ((required && !result) || result.length > max) throw problem(400, 'تحقق من حقل ' + label + '.');
  return result;
}
export function catalogRoutes(requireAdminKey) {
  const router = Router();
  router.get('/cities', wrap(async (_req, res) => {
    const cities = await db().collection('cities').aggregate([
      { $lookup: { from: 'sites', localField: '_id', foreignField: 'cityId', as: 'sites' } },
      { $project: { name: 1, nameAr: 1, siteCount: { $size: '$sites' },
        sites: { $map: { input: '$sites', as: 's', in: { slug: '$$s.slug', nameAr: '$$s.nameAr', localityAr: '$$s.localityAr' } } } } },
      { $sort: { nameAr: 1 } },
    ]).toArray();
    res.json({ cities });
  }));
  router.post('/cities', wrap(async (req, res) => {
    requireAdminKey(req);
    const nameAr = text(req.body.nameAr, 'اسم المدينة');
    const name = text(req.body.name, 'الاسم الإنجليزي', 120, false) || nameAr;
    const city = { _id: randomUUID(), name, nameAr, graphProjectionPending: true, createdAt: new Date() };
    try { await db().collection('cities').insertOne(city); }
    catch (error) { if (error.code === 11000) throw problem(409, 'المدينة موجودة بالفعل، اخترها من القائمة.'); throw error; }
    const graphSynced = await syncCatalogProjection(city);
    res.status(201).json({ city, graphSynced });
  }));
  router.post('/catalog/sites', wrap(async (req, res) => {
    requireAdminKey(req);
    const city = await db().collection('cities').findOne({ _id: text(req.body.cityId, 'المدينة') });
    if (!city) throw problem(404, 'المدينة غير موجودة.');
    const nameAr = text(req.body.nameAr, 'اسم الموقع');
    const name = text(req.body.name, 'الاسم الإنجليزي', 120, false) || nameAr;
    const localityAr = text(req.body.localityAr, 'البلدة أو القرية', 120, false);
    const descriptionAr = text(req.body.descriptionAr, 'وصف الموقع', 1200, false);
    const categories = { archaeological: 'موقع أثري', 'old-city': 'مدينة تاريخية', religious: 'موقع ديني', village: 'قرية تراثية', landscape: 'مشهد ثقافي' };
    const category = text(req.body.category, 'التصنيف');
    if (!Object.hasOwn(categories, category)) throw problem(400, 'اختر تصنيفًا صحيحًا.');
    const slug = 'site-' + randomUUID();
    const site = { _id: slug, slug, name, nameAr, cityId: city._id, city: city.name, cityAr: city.nameAr,
      localityAr, descriptionAr, description: descriptionAr, category, categoryAr: categories[category],
      tags: [], interests: [], nearby: [], photos: [{ url: '/heritage-art.svg', altAr: nameAr, kind: 'illustration-placeholder' }],
      graphProjectionPending: true, createdAt: new Date() };
    const duplicate = await db().collection('sites').findOne({ cityId: city._id, nameAr });
    if (duplicate) throw problem(409, 'هذا الموقع مسجل في المدينة بالفعل.');
    await db().collection('sites').insertOne(site);
    try { await syncEncodedDocument('site', site); } catch (error) { console.error('[encoded site projection]', error.message); }
    await clearCatalogCache();
    const graphSynced = await syncCatalogProjection(city, site);
    res.status(201).json({ site, graphSynced });
  }));
  return router;
}
