import { api, node, link } from './service-common.js';
const grid = document.getElementById('officialSourceGrid');
try {
  const { sites } = await api('/sites');
  const profiles = sites.filter(site => site.officialProfile?.sourceUrl && site.officialProfile?.summaryAr);
  grid.replaceChildren();
  for (const site of profiles) {
    const card = node('article', null, 'official-source-card');
    const meta = node('div', null, 'official-source-meta');
    meta.append(node('span', 'مرجع رسمي'), node('span', site.cityAr));
    const source = link((site.officialProfile.sourceTitleAr || site.officialProfile.sourceAgencyAr || 'المصدر الرسمي') + ' ↗', site.officialProfile.sourceUrl);
    source.target = '_blank'; source.rel = 'noopener noreferrer';
    card.append(meta, node('h3', site.nameAr), node('p', site.officialProfile.summaryAr), source);
    grid.append(card);
  }
  if (!profiles.length) grid.append(node('p', 'لا توجد مراجع متاحة حاليًا.'));
} catch {
  grid.replaceChildren(node('p', 'تعذر تحميل المصادر. يرجى تحديث الصفحة والمحاولة مجددًا.'));
}