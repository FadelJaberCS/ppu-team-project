const el = (id) => document.getElementById(id);
let currentSite = null;
let visitor = null;
let providers = [];
let requestNumber = 0;
async function api(path, options = {}) {
  const response = await fetch('/api' + path, {
    credentials: 'same-origin', ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'تعذر إكمال الطلب.');
  return data;
}
function message(text) { el('message').textContent = text; }
function setVisitor(value) {
  visitor = value;
  el('loginPanel').hidden = Boolean(value && value.role !== 'provider');
  if (value?.role === 'provider') { visitor = null; message('سجّل الخروج من حساب مقدم الخدمة واستخدم حساب زائر.'); }
  el('submitBooking').disabled = !value || value.role === 'provider';
}
let availabilityRequest = 0;
async function checkAvailability() {
  const request = ++availabilityRequest;
  const provider = el('providerSelect').value;
  const date = el('startDate').value;
  const stay = el('serviceType').value === 'stay';
  const time = stay ? '12:00' : el('startTime').value;
  const end = el('endDate').value;
  el('availability').textContent = '';
  if (!provider || !date || !time || (stay && !end)) return;
  const startDate = new Date(date + 'T' + time + ':00');
  const endDate = stay ? new Date(end + 'T12:00:00') : null;
  if (!Number.isFinite(startDate.getTime()) || (stay && (!Number.isFinite(endDate.getTime()) || endDate <= startDate))) {
    el('availability').textContent = 'اختر فترة صحيحة.'; return;
  }
  const params = new URLSearchParams({provider, start:startDate.toISOString()});
  if (stay) params.set('end',endDate.toISOString());
  try {
    const result = await api('/availability?' + params);
    if (request === availabilityRequest) el('availability').textContent = result.available
      ? 'الموعد متاح مبدئيًا ويحتاج موافقة مقدم الخدمة.' : 'الموعد غير متاح. اختر تاريخًا آخر.';
  } catch (error) { if (request === availabilityRequest) el('availability').textContent = error.message; }
}
function showProvider() {
  const provider = providers.find((item) => item._id === el('providerSelect').value);
  el('providerDetails').textContent = provider
    ? [provider.descriptionAr, ...(provider.services || []), ...(provider.languages || [])].filter(Boolean).join(' · ')
    : 'لا تتوفر خدمات من هذا النوع حاليًا.';
}
function renderProviders() {
  const stay = el('serviceType').value === 'stay';
  providers = (stay ? currentSite?.guesthouses : currentSite?.guides) || [];
  el('providerSelect').replaceChildren(new Option(stay ? 'اختر بيت ضيافة' : 'اختر مرشدًا', ''));
  for (const provider of providers) el('providerSelect').add(new Option(provider.nameAr, provider._id));
  el('timeField').hidden = stay;
  el('startTime').required = !stay;
  el('endField').hidden = !stay;
  el('endDate').required = stay;
  showProvider();
  checkAvailability();
}
async function loadSite(slug) {
  const request = ++requestNumber;
  currentSite = null;
  renderProviders();
  try {
    const { site } = await api('/sites/' + encodeURIComponent(slug));
    if (request !== requestNumber) return;
    currentSite = site;
    const photo = site.photos?.[0];
    el('siteImage').src = photo?.url || '/heritage-art.svg';
    el('siteImage').alt = photo?.altAr || site.nameAr;
    el('siteImage').hidden = false;
    el('imageCredit').textContent = photo?.credit ? photo.credit + ' · ' + photo.license : '';
    if (photo?.sourceUrl) el('imageCredit').href = photo.sourceUrl;
    else el('imageCredit').removeAttribute('href');
    renderProviders();
  } catch (error) { message(error.message); }
}
el('siteSelect').addEventListener('change', () => loadSite(el('siteSelect').value));
el('serviceType').addEventListener('change', renderProviders);
el('providerSelect').addEventListener('change', () => { showProvider(); checkAvailability(); });
for (const id of ['startDate','startTime','endDate']) el(id).addEventListener('change', checkAvailability);
el('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  try {
    const result = await api('/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(data)) });
    setVisitor(result.visitor);
    message('تم تسجيل الدخول.');
  } catch (error) { message(error.message); }
});
el('reserveForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!visitor || !currentSite) return;
  if (el('availability').textContent.includes('غير متاح') || el('availability').textContent.includes('فترة صحيحة')) { message('اختر موعدًا متاحًا.'); return; }
  const type = el('serviceType').value;
  const payload = {
    siteId: currentSite.slug, type, providerId: el('providerSelect').value,
    startAt: new Date(el('startDate').value + 'T' + (type === 'tour' ? el('startTime').value : '12:00') + ':00').toISOString(),
    guests: Number(el('guestCount').value),
  };
  if (type === 'stay') payload.endAt = new Date(el('endDate').value + 'T12:00:00').toISOString();
  try {
    el('submitBooking').disabled = true;
    await api('/bookings', { method: 'POST', body: JSON.stringify(payload) });
    message('تم إرسال طلب الحجز وهو بانتظار التأكيد.');
    el('reserveForm').reset();
    renderProviders();
  } catch (error) { message(error.message); }
  finally { el('submitBooking').disabled = !visitor; }
});
async function init() {
  const today = new Date().toISOString().slice(0, 10);
  el('startDate').min = today;
  el('endDate').min = today;
  setVisitor(null);
  const [{ sites }, { visitor: loggedIn }] = await Promise.all([api('/sites'), api('/auth/me')]);
  setVisitor(loggedIn);
  for (const site of sites) el('siteSelect').add(new Option(site.nameAr, site.slug));
  const requested = new URLSearchParams(location.search).get('site');
  if (sites.some((site) => site.slug === requested)) el('siteSelect').value = requested;
  const params = new URLSearchParams(location.search);
  if (params.get('type') === 'stay') el('serviceType').value = 'stay';
  if (el('siteSelect').value) await loadSite(el('siteSelect').value);
  const providerId = params.get('provider');
  if (providers.some((provider) => provider._id === providerId)) {
    el('providerSelect').value = providerId;
    showProvider();
  }
}
init().catch((error) => message(error.message));

