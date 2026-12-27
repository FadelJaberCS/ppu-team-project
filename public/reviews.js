import {el,api,node,nav,loginArea} from './service-common.js';
nav();
let sites=[], providers=[];
function message(t) { el('message').textContent=t; }
async function loadReviews() {
  const site=el('siteFilter').value;
  const {reviews}=await api('/reviews' + (site ? '?site=' + encodeURIComponent(site) : ''));
  const root=el('reviews'); root.replaceChildren();
  for (const r of reviews) {
    const card=node('article',null,'service-card');
    card.append(node('h3',r.siteName || r.siteId),node('div','★'.repeat(r.rating) + '☆'.repeat(5-r.rating),'service-stars'),
      node('p',r.text),node('p',[r.visitorName,r.providerName].filter(Boolean).join(' · '),'service-muted'));
    root.append(card);
  }
  if (!reviews.length) root.append(node('p','لا توجد تقييمات لهذا الموقع بعد.'));
}
function updateProviders() {
  const select=el('reviewProvider'); select.replaceChildren(new Option('تقييم الموقع فقط',''));
  for (const p of providers.filter((p) => p.siteSlugs?.includes(el('reviewSite').value))) select.add(new Option(p.nameAr,p._id));
}
async function init() {
  const [s,p]=await Promise.all([api('/sites'),api('/providers')]); sites=s.sites; providers=p.providers;
  el('siteFilter').add(new Option('كل المواقع',''));
  for (const site of sites) {
    el('siteFilter').add(new Option(site.nameAr,site.slug));
    el('reviewSite').add(new Option(site.nameAr,site.slug));
  }
  el('siteFilter').onchange=() => loadReviews().catch((e) => message(e.message));
  el('reviewSite').onchange=updateProviders; updateProviders();
  el('reviewForm').onsubmit=async (event) => {
    event.preventDefault();
    try {
      await api('/reviews',{method:'POST',body:JSON.stringify({siteId:el('reviewSite').value,providerId:el('reviewProvider').value || null,rating:Number(el('rating').value),text:el('reviewText').value})});
      el('reviewText').value=''; message('تم نشر التقييم.'); await loadReviews();
    } catch(e) { message(e.message); }
  };
  await loadReviews();
  await loginArea(el('loginArea'),async (user) => { el('reviewForm').hidden=!user; });
}
init().catch((e) => message(e.message));

