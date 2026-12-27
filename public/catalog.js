import { api, el, node } from './service-common.js';
const cityForm = el('cityForm'), siteForm = el('siteForm'), select = el('citySelect'), message = el('catalogMessage');
async function loadCities(selected = '') {
  const { cities } = await api('/cities');
  const previous = selected || select.value;
  select.replaceChildren(new Option('اختر المدينة', ''));
  const grid = el('cityGrid'); grid.replaceChildren();
  for (const city of cities) {
    select.add(new Option(city.nameAr, city._id));
    const card = node('article', null, 'catalog-city');
    card.append(node('h3', city.nameAr), node('p', city.siteCount + ' موقع مسجل'));
    const list = node('ul');
    for (const site of city.sites) {
      list.append(node('li', site.nameAr + (site.localityAr ? ' · ' + site.localityAr : '')));
    }
    card.append(list); grid.append(card);
  }
  if (previous && cities.some(city => city._id === previous)) select.value = previous;
  if (!cities.length) grid.append(node('p', 'أضف أول مدينة للبدء.'));
}
async function save(path, form) {
  const key = el('adminKey').value.trim();
  if (!key) throw new Error('أدخل مفتاح إدارة الدليل أولًا.');
  const body = Object.fromEntries(new FormData(form));
  return api(path, { method: 'POST', headers: { 'x-admin-key': key }, body: JSON.stringify(body) });
}
for (const [form, path] of [[cityForm, '/cities'], [siteForm, '/catalog/sites']]) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button'); button.disabled = true;
    try {
      const result = await save(path, form);
      const selected = result.city?._id || select.value;
      form.reset();
      await loadCities(selected);
      message.textContent = (result.city ? 'تم حفظ المدينة.' : 'تم حفظ الموقع وربطه بالمدينة.') +
        (result.graphSynced ? '' : ' حُفظت البيانات، وستُحدّث شبكة العلاقات عند إعادة تشغيل التطبيق.');
    } catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; }
  });
}
loadCities().catch(error => { el('cityGrid').textContent = error.message; });
