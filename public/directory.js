import {el,api,node,link,nav} from './service-common.js';
nav();
const kind = document.body.dataset.kind;
let providers = [], sites = [];
function render() {
  const selected = el('siteFilter').value;
  const root = el('directory'); root.replaceChildren();
  const matches = providers.filter((p) => !selected || p.siteSlugs?.includes(selected));
  for (const p of matches) {
    const card = node('article', null, 'service-card');
    card.append(node('h3',p.nameAr),node('p',p.descriptionAr || ''));
    card.append(node('p',(p.services || []).join(' · '),'service-muted'));
    card.append(node('p','اللغات · ' + (p.languages || []).join('، '),'service-muted'));
    const names = (p.siteSlugs || []).map((slug) => sites.find((s) => s.slug === slug)?.nameAr || slug);
    card.append(node('p','المواقع · ' + names.join('، '),'service-muted'));
    const actions = node('div',null,'service-actions');
    for (const slug of (selected ? [selected] : p.siteSlugs || [])) {
      const type = kind === 'guide' ? 'tour' : 'stay';
      actions.append(link('احجز · ' + (sites.find((s) => s.slug === slug)?.nameAr || slug),
        '/booking.html?' + new URLSearchParams({site:slug,type,provider:p._id}), 'service-action'));
    }
    actions.append(link('لوحة مقدم الخدمة التجريبية','/provider.html?' + new URLSearchParams({provider:p._id}),'service-action'));
    card.append(actions); root.append(card);
  }
  if (!matches.length) root.append(node('p','لا توجد خدمات لهذا الموقع.'));
}
async function init() {
  const [p,s] = await Promise.all([api('/providers?kind=' + kind),api('/sites')]);
  providers=p.providers; sites=s.sites;
  el('siteFilter').add(new Option('كل المواقع',''));
  for (const site of sites) el('siteFilter').add(new Option(site.nameAr,site.slug));
  const requested = new URLSearchParams(location.search).get('site');
  if (sites.some((s) => s.slug === requested)) el('siteFilter').value=requested;
  el('siteFilter').onchange=render; render();
}
init().catch((e) => el('message').textContent=e.message);

