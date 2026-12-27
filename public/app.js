const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

const state = {
  visitor: null,
  sites: [],
  officialSites: [],
  totalSiteCount: 0,
  providers: [],
  query: '',
  category: '',
  toastTimer: null,
};

const categoryLabels = {
  'old-city': 'بلدة تاريخية',
  archaeological: 'موقع أثري',
  religious: 'موقع ديني',
  landscape: 'مشهد ثقافي',
  village: 'قرية تراثية',
};

const statusLabels = {
  requested: 'ينتظر موافقة مقدم الخدمة',
  expired: 'انتهت المهلة',
  confirmed: 'مؤكد',
  completed: 'مكتمل',
  cancelled: 'ملغي',
};

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function imageUrl(site) {
  const url = site.photos?.[0]?.url || '/heritage-art.svg';
  return url.startsWith('/') || url.startsWith('https://') ? url : '/heritage-art.svg';
}

function photoCredit(site) {
  const media = site.photos?.[0];
  if (!media?.sourceUrl || !media?.credit || !media?.license) return '';
  return `<a class="photo-credit" href="${escapeHtml(media.sourceUrl)}" target="_blank" rel="noreferrer" aria-label="مصدر الصورة: ${escapeHtml(media.credit)}، ${escapeHtml(media.license)}">${escapeHtml(media.credit)} · ${escapeHtml(media.license)}</a>`;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3400);
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'تعذر إكمال الطلب.');
  return payload;
}

function formatNumber(value) {
  return new Intl.NumberFormat('ar-PS').format(Number(value || 0));
}

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ar-PS', { dateStyle: 'medium' }).format(new Date(value));
}

function setVisitor(visitor) {
  state.visitor = visitor;
  $('#authButton').hidden = Boolean(visitor);
  $('#registerButton').hidden = Boolean(visitor);
  $('#userMenu').hidden = !visitor;
  $('#bookingsNav').hidden = !visitor;
  $('#userGreeting').textContent = visitor ? `أهلًا، ${visitor.nameAr}` : '';
  $('#my-bookings').hidden = !visitor;
  if (visitor) {
    loadBookings();
    loadRecommendations();
  } else {
    $('#bookingList').innerHTML = '';
    $('#recommendationSection').hidden = true;
  }
}

function renderSiteCard(site, index) {
  return `
    <article class="site-card" data-open-site="${escapeHtml(site.slug)}" tabindex="0" role="button" aria-label="افتح ${escapeHtml(site.nameAr)}">
      <div class="site-image">
        <img src="${escapeHtml(imageUrl(site))}" alt="${escapeHtml(site.photos?.[0]?.altAr || site.nameAr)}" loading="lazy" />
        <span class="site-tag">${escapeHtml(site.categoryAr || categoryLabels[site.category] || 'موقع تراثي')}</span>
        <span class="site-rating">★ ${site.averageRating ? site.averageRating.toFixed(1) : '—'}</span>
        ${photoCredit(site)}
        <span class="site-number">0${index + 1}</span>
      </div>
      <div class="site-body">
        <span class="site-location">${escapeHtml(site.cityAr)}</span>
        <h3 class="site-title">${escapeHtml(site.nameAr)}</h3>
        <p class="site-desc">${escapeHtml((site.descriptionAr || '').slice(0, 105))}${(site.descriptionAr || '').length > 105 ? '…' : ''}</p>
        <div class="site-footer"><span>اكتشف حكاية المكان</span><span class="site-arrow" aria-hidden="true">←</span></div>
      </div>
    </article>`;
}

function renderFeaturedSites(sites) {
  const preferred = ['battir-terraces', 'sebastia', 'nativity-bethlehem', 'hisham-palace'];
  const siteBySlug = new Map(sites.map((site) => [site.slug, site]));
  const featured = preferred.map((slug) => siteBySlug.get(slug)).filter(Boolean);
  for (const site of sites) {
    if (featured.length >= 4) break;
    if (!featured.some((item) => item.slug === site.slug)) featured.push(site);
  }

  $('#featuredSiteGrid').innerHTML = featured.length
    ? featured.map((site) => `
      <article class="featured-card" data-open-site="${escapeHtml(site.slug)}" tabindex="0" role="button" aria-label="افتح ${escapeHtml(site.nameAr)}">
        <span class="featured-image"><img src="${escapeHtml(imageUrl(site))}" alt="${escapeHtml(site.photos?.[0]?.altAr || site.nameAr)}" loading="lazy" /><span class="featured-heart" aria-hidden="true">♡</span><span class="featured-rating">★ ${site.averageRating ? site.averageRating.toFixed(1) : '—'}</span>${photoCredit(site)}</span>
        <span class="featured-info"><strong>${escapeHtml(site.nameAr)}</strong><small><span aria-hidden="true">⌖</span> ${escapeHtml(site.cityAr)}</small></span>
      </article>`).join('')
    : '<p class="form-note">ستظهر الوجهات بعد تحميل المواقع.</p>';
}

function renderOfficialSources(sites) {
  const sourceGrid = $('#officialSourceGrid');
  const sourcedSites = sites.filter((site) => site.officialProfile?.sourceUrl && site.officialProfile?.summaryAr);
  if (!sourceGrid) return;
  sourceGrid.innerHTML = sourcedSites.length
    ? sourcedSites.map((site) => `
      <article class="official-source-card">
        <div class="official-source-meta"><span>مرجع رسمي</span><span>${escapeHtml(site.cityAr)}</span></div>
        <h3>${escapeHtml(site.nameAr)}</h3>
        <p>${escapeHtml(site.officialProfile.summaryAr)}</p>
        <a href="${escapeHtml(site.officialProfile.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(site.officialProfile.sourceTitleAr || site.officialProfile.sourceAgencyAr || 'المصدر الرسمي')} <span aria-hidden="true">↗</span></a>
      </article>`).join('')
    : '<p class="form-note">تعذر تحميل مراجع المواقع حاليًا.</p>';
}

function renderSites(sites) {
  const grid = $('#siteGrid');
  if (!state.query && !state.category) {
    state.totalSiteCount = sites.length;
    state.officialSites = sites;
  }
  $('#statSites').textContent = formatNumber(state.totalSiteCount || sites.length);
  $('#heroSiteCount').textContent = formatNumber(state.totalSiteCount || sites.length);
  $('#resultCount').textContent = `${formatNumber(sites.length)} أماكن`;
  renderFeaturedSites(sites);
  renderOfficialSources(state.officialSites.length ? state.officialSites : sites);
  grid.innerHTML = sites.length
    ? sites.map(renderSiteCard).join('')
    : '<div class="empty-state">لا توجد نتائج بهذا الوصف. جرّب كلمة أو تصنيفًا آخر.</div>';
}

async function loadSites() {
  $('#siteGrid').innerHTML = '<div class="loading">نبحث عن الحكايات المناسبة…</div>';
  const params = new URLSearchParams();
  if (state.query) params.set('q', state.query);
  if (state.category) params.set('category', state.category);
  const suffix = params.size ? `?${params.toString()}` : '';
  try {
    const { sites } = await api(`/sites${suffix}`);
    state.sites = sites;
    renderSites(sites);
  } catch (error) {
    $('#siteGrid').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

function openDialog(html) {
  $('#dialogContent').innerHTML = html;
  const dialog = $('#dialog');
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
}

function renderAuth(mode = 'login') {
  const registering = mode === 'register';
  openDialog(`
    <div class="dialog-content auth-dialog">
      <p class="eyebrow eyebrow-dark">${registering ? 'مسافر جديد؟' : 'أهلًا بعودتك'}</p>
      <h2 class="modal-site-title">${registering ? 'ابدأ رحلتك من هنا' : 'سجّل الدخول إلى بتير'}</h2>
      <p class="form-note">${registering ? 'أنشئ ملفًا بسيطًا لتتابع حجوزاتك وتصل إلى اقتراحات تناسب اهتماماتك.' : 'تابع حجوزاتك واحفظ الأماكن التي ترغب بزيارتها.'}</p>
      <form id="authForm" data-mode="${registering ? 'register' : 'login'}">
        <div class="form-grid">
          ${registering ? '<label class="form-label full">الاسم<input name="name" minlength="2" maxlength="100" required autocomplete="name" /></label>' : ''}
          <label class="form-label full">البريد الإلكتروني<input name="email" type="email" required autocomplete="email" /></label>
          <label class="form-label full">كلمة المرور<input name="password" type="password" minlength="8" required autocomplete="${registering ? 'new-password' : 'current-password'}" /></label>
          ${registering ? '<label class="form-label full">اهتماماتك <small>(افصل بينها بفاصلة)</small><input name="interests" placeholder="تاريخ، عمارة، طبيعة" /></label><label class="form-label full">اللغات المفضلة <small>(افصل بينها بفاصلة)</small><input name="preferredLanguages" value="العربية" /></label>' : ''}
        </div>
        <div class="form-actions">
          <button class="button button-primary" type="submit">${registering ? 'إنشاء الحساب' : 'تسجيل الدخول'}</button>
          <button class="switch-link" type="button" data-auth-mode="${registering ? 'login' : 'register'}">${registering ? 'لدي حساب بالفعل' : 'إنشاء حساب جديد'}</button>
        </div>
      </form>
      ${registering ? '' : '<p class="form-note demo-note">للتجربة: <strong>aya@example.test</strong> / <strong>visitor123</strong></p>'}
    </div>`);
}

function renderProviderOptions(site, type) {
  const options = type === 'tour' ? site.guides || [] : site.guesthouses || [];
  const label = type === 'tour' ? 'اختر مرشدًا' : 'اختر بيت ضيافة';
  if (!options.length) return `<option value="">لا يوجد ${type === 'tour' ? 'مرشد' : 'بيت ضيافة'} مرتبط بهذا الموقع</option>`;
  return `<option value="">${label}</option>${options.map((provider) => `<option value="${escapeHtml(provider._id)}">${escapeHtml(provider.nameAr)}${provider.languages?.length ? ` · ${escapeHtml(provider.languages.join('، '))}` : ''}</option>`).join('')}`;
}

function reviewsHtml(reviews) {
  if (!reviews?.length) return '<p class="form-note">لم تُكتب مراجعات بعد. كن أول من يشارك تجربته.</p>';
  return `<div class="review-list">${reviews.map((review) => `
    <article class="review-item"><div class="review-meta"><span>${escapeHtml(review.visitorName || 'زائر')}</span><span><strong>${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</strong> · ${formatDate(review.createdAt)}</span></div><p>${escapeHtml(review.text)}</p></article>
  `).join('')}</div>`;
}

async function openSite(slug) {
  try {
    const { site } = await api(`/sites/${encodeURIComponent(slug)}`);
    state.currentSite = site;
    const nearbyHtml = site.nearbySites?.length
      ? site.nearbySites.map((nearby) => `<button class="nearby-chip" type="button" data-open-site="${escapeHtml(nearby.slug)}">${escapeHtml(nearby.nameAr || nearby.slug)}</button>`).join('')
      : '<span class="form-note">لا توجد روابط مكانية مسجلة.</span>';
    const providers = [...(site.guides || []), ...(site.guesthouses || [])];
    const providerHtml = providers.length
      ? providers.map((provider) => `<article class="provider-detail-card"><strong>${escapeHtml(provider.nameAr)}</strong><p>${escapeHtml(provider.descriptionAr || '')}</p><a href="/booking.html?site=${encodeURIComponent(site.slug)}&amp;type=${provider.kind === 'guide' ? 'tour' : 'stay'}&amp;provider=${encodeURIComponent(provider._id)}">احجز هذه الخدمة</a></article>`).join('')
      : '<span class="form-note">لا يوجد مقدم خدمة مسجل هنا حاليًا.</span>';
    const officialProfile = site.officialProfile;
    const officialProfileHtml = officialProfile?.sourceUrl ? `
      <section class="official-site-source">
        <span class="official-source-label">معلومة تراثية موثقة</span>
        <p>${escapeHtml(officialProfile.summaryAr || '')}</p>
        <a href="${escapeHtml(officialProfile.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(officialProfile.sourceTitleAr || officialProfile.sourceAgencyAr || 'المصدر الرسمي')} <span aria-hidden="true">↗</span></a>
      </section>` : '';
    openDialog(`
      <div class="dialog-content">
        <div class="modal-site-image"><img src="${escapeHtml(imageUrl(site))}" alt="${escapeHtml(site.photos?.[0]?.altAr || site.nameAr)}" /></div>
        <p class="eyebrow eyebrow-dark">${escapeHtml(site.categoryAr || categoryLabels[site.category] || 'موقع تراثي')} · ${escapeHtml(site.cityAr)}</p>
        <h2 class="modal-site-title">${escapeHtml(site.nameAr)}</h2>
        <p class="modal-site-description">${escapeHtml(site.descriptionAr)}</p>
        <div class="form-actions"><a class="button button-primary" href="/booking.html?site=${encodeURIComponent(site.slug)}">إنشاء حجز لهذا الموقع</a></div>
        ${officialProfileHtml}
        <div class="modal-statline"><span>زيارات مكتملة <strong>${formatNumber(site.stats?.visits)}</strong></span><span>زيارات هذا الشهر <strong>${formatNumber(site.cassandra?.monthVisits)}</strong></span><span>متوسط التقييم <strong>${site.stats?.averageRating ? `${site.stats.averageRating} / 5` : '—'}</strong></span><span>مشاهدات اليوم <strong>${formatNumber(site.viewsToday)}</strong></span></div>
        <div class="modal-subheading"><h3>أماكن قريبة</h3><p>روابط مكانية من شبكة Neo4j</p></div>
        <div class="nearby-list">${nearbyHtml}</div>
        <div class="modal-subheading"><h3>مرشدون وإقامات</h3><p>ملفات الخدمات من MongoDB، وروابط المرشدين من الرسم البياني</p></div>
        <div class="provider-list">${providerHtml}</div>
        <div class="modal-subheading"><h3>آراء الزوار</h3><p>${formatNumber(site.stats?.reviewCount)} مراجعة</p></div>
        ${reviewsHtml(site.reviews)}
        ${state.visitor ? `
          <section class="form-card"><h3>اطلب جولة أو إقامة</h3>
            <form id="bookingForm" data-site="${escapeHtml(site.slug)}">
              <div class="form-grid">
                <label class="form-label">نوع الخدمة<select name="type" id="bookingType"><option value="tour">جولة مع مرشد</option><option value="stay">إقامة في بيت ضيافة</option></select></label>
                <label class="form-label">مقدم الخدمة<select name="providerId" id="providerSelect" required>${renderProviderOptions(site, 'tour')}</select></label>
                <label class="form-label">تاريخ الجولة / الوصول<input name="startAt" type="date" min="${new Date().toISOString().slice(0, 10)}" required /></label>
                <label class="form-label" id="checkoutField" hidden>تاريخ المغادرة<input name="endAt" type="date" min="${new Date().toISOString().slice(0, 10)}" /></label>
                <label class="form-label">عدد الزوار<input name="guests" type="number" min="1" max="12" value="2" required /></label>
              </div>
              <p class="form-note">سيُسجل الطلب بحالة «بانتظار التأكيد» ويمكنك متابعة الحالة من قسم حجوزاتي.</p>
              <div class="form-actions"><button class="button button-primary" type="submit">إرسال طلب الحجز</button></div>
            </form>
          </section>
          <section class="form-card"><h3>شاركنا تجربتك</h3><form id="reviewForm" data-site="${escapeHtml(site.slug)}"><div class="form-grid"><label class="form-label">التقييم<select name="rating"><option value="5">5 نجوم</option><option value="4">4 نجوم</option><option value="3">3 نجوم</option><option value="2">نجمتان</option><option value="1">نجمة واحدة</option></select></label><label class="form-label">الخدمة <select name="providerId"><option value="">تقييم الموقع فقط</option>${providers.map((provider) => `<option value="${escapeHtml(provider._id)}">${escapeHtml(provider.nameAr)}</option>`).join('')}</select></label><label class="form-label full">مراجعتك<textarea name="text" minlength="8" maxlength="700" required placeholder="ما الذي جعل زيارتك مميزة؟"></textarea></label></div><div class="form-actions"><button class="button button-primary" type="submit">نشر التقييم</button></div></form></section>
        ` : '<section class="form-card"><h3>خطط لزيارتك</h3><p class="form-note">سجّل الدخول لإنشاء حجز أو كتابة مراجعة، وستجد ملفات المرشدين وبيوت الضيافة المرتبطة بهذا الموقع هنا.</p><div class="form-actions"><button class="button button-primary" id="siteAuthButton" type="button">دخول / حساب جديد</button></div></section>'}
      </div>`);
  } catch (error) {
    showToast(error.message);
  }
}

function renderAnalytics(analytics) {
  const totalVisits = analytics.completedBookings;
  $('#statSites').textContent = formatNumber(state.totalSiteCount || state.sites.length);
  $('#statVisits').textContent = formatNumber(totalVisits);
  const ratedSites = analytics.siteRatings.filter((site) => site.reviewCount > 0);
  const ratingCount = ratedSites.reduce((sum, site) => sum + site.reviewCount, 0);
  const average = ratingCount ? ratedSites.reduce((sum, site) => sum + site.averageRating * site.reviewCount, 0) / ratingCount : 0;
  $('#statRating').textContent = average ? `${average.toFixed(1)} / 5` : '—';

  const recentMonths = analytics.monthlyVisits.slice(-2);
  const latestMonthVisits = recentMonths.at(-1)?.visits || 0;
  $('#quickMonthVisits').textContent = formatNumber(latestMonthVisits);
  if (recentMonths.length === 2 && recentMonths[0].visits > 0) {
    const change = Math.round(((recentMonths[1].visits - recentMonths[0].visits) / recentMonths[0].visits) * 100);
    $('#quickGrowth').textContent = `${change > 0 ? '+' : ''}${formatNumber(change)}%`;
  } else {
    $('#quickGrowth').textContent = '—';
  }

  const maxVisits = Math.max(1, ...analytics.topSites.map((site) => site.visits));
  $('#topSitesChart').innerHTML = analytics.topSites.length
    ? analytics.topSites.map((site) => `<div class="bar-row"><span>${escapeHtml(site.nameAr)}</span><span class="bar-track"><i class="bar-fill" style="width:${Math.max(4, (site.visits / maxVisits) * 100)}%"></i></span><strong class="bar-value">${formatNumber(site.visits)}</strong></div>`).join('')
    : '<p class="form-note">ستظهر المؤشرات بعد تسجيل زيارات مكتملة.</p>';

  const maxMonth = Math.max(1, ...analytics.monthlyVisits.map((item) => item.visits));
  $('#monthlyChart').innerHTML = analytics.monthlyVisits.length
    ? analytics.monthlyVisits.slice(-8).map((item) => `<div class="month-column"><i style="height:${Math.max(5, (item.visits / maxMonth) * 100)}%" data-value="${formatNumber(item.visits)}"></i><span>${escapeHtml(item.month)}</span></div>`).join('')
    : '<p class="form-note">لا توجد بيانات شهرية بعد.</p>';

  const maxDay = Math.max(1, ...analytics.busyDays.map((item) => item.visits));
  $('#weekdayList').innerHTML = analytics.busyDays.length
    ? analytics.busyDays.slice(0, 5).map((item) => `<div class="weekday-row"><span>${escapeHtml(item.day)}</span><span class="weekday-track"><i style="width:${Math.max(4, (item.visits / maxDay) * 100)}%"></i></span><strong>${formatNumber(item.visits)}</strong></div>`).join('')
    : '<p class="form-note">لا توجد بيانات أسبوعية بعد.</p>';

  const ratingLine = (name, rating, count) => `<div class="rating-line"><span>${escapeHtml(name)} <small>(${formatNumber(count)})</small></span><strong>${rating.toFixed(1)} <span class="rating-star">★</span></strong></div>`;
  $('#siteRatings').innerHTML = analytics.siteRatings.length ? analytics.siteRatings.slice(0, 4).map((item) => ratingLine(item.nameAr, item.averageRating, item.reviewCount)).join('') : '<p class="form-note">لا توجد تقييمات.</p>';
  $('#guideRatings').innerHTML = analytics.guideRatings.length ? analytics.guideRatings.slice(0, 4).map((item) => ratingLine(item.nameAr, item.averageRating, item.reviewCount)).join('') : '<p class="form-note">لا توجد تقييمات للمرشدين.</p>';
  $('#leadTime').textContent = formatNumber(analytics.averageLeadTimeDays);
}

async function loadProviderMetrics() {
  try {
    const { providers } = await api('/providers');
    state.providers = providers;
    const guides = providers.filter((provider) => provider.kind === 'guide').length;
    const stays = providers.filter((provider) => provider.kind === 'guesthouse').length;
    const cities = new Set(state.sites.map((site) => site.cityAr)).size;
    $('#statGuides').textContent = formatNumber(guides);
    $('#statStays').textContent = formatNumber(stays);
    $('#impactGuides').textContent = `+${formatNumber(guides)}`;
    $('#impactStays').textContent = `+${formatNumber(stays)}`;
    $('#statCities').textContent = `+${formatNumber(cities)}`;
  } catch {
    $('#statGuides').textContent = '—';
    $('#statStays').textContent = '—';
  }
}

async function loadAnalytics() {
  try {
    const { analytics } = await api('/analytics');
    renderAnalytics(analytics);
  } catch (error) {
    $('#topSitesChart').innerHTML = `<p class="form-note">تعذر تحميل المؤشرات: ${escapeHtml(error.message)}</p>`;
  }
}

async function loadBookings() {
  if (!state.visitor) return;
  try {
    const { bookings } = await api('/bookings/mine');
    const container = $('#bookingList');
    if (!bookings.length) {
      container.innerHTML = '<div class="empty-state">لا توجد حجوزات بعد. افتح أحد المواقع واطلب جولتك الأولى.</div>';
      return;
    }
    container.innerHTML = bookings.map((booking) => {
      const nextActions = ['requested', 'confirmed'].includes(booking.status)
        ? `<button class="booking-action" data-booking-status="cancelled" data-booking-id="${escapeHtml(booking._id)}">إلغاء</button>`
        : '';
      return `<article class="booking-card"><div><h3>${escapeHtml(booking.site?.nameAr || booking.siteId)}</h3><p>${booking.type === 'tour' ? 'جولة مع' : 'إقامة لدى'} ${escapeHtml(booking.provider?.nameAr || 'مقدم خدمة')} · ${formatDate(booking.startAt)} · ${formatNumber(booking.guests)} زوار</p></div><div class="booking-actions"><span class="status-pill ${escapeHtml(booking.status)}">${escapeHtml(statusLabels[booking.status] || booking.status)}</span>${nextActions}</div></article>`;
    }).join('');
  } catch (error) {
    $('#bookingList').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function loadRecommendations() {
  if (!state.visitor) return;
  try {
    const { recommendations } = await api(`/recommendations/${encodeURIComponent(state.visitor.id)}`);
    if (!recommendations.length) {
      $('#recommendationSection').hidden = true;
      return;
    }
    $('#recommendationGrid').innerHTML = recommendations.map((site, index) => `
      <button class="recommendation-card" data-open-site="${escapeHtml(site.slug)}" type="button"><span class="recommendation-no">0${index + 1}</span><span><strong>${escapeHtml(site.nameAr)}</strong><small>${formatNumber(site.similarVisitors)} زوار باهتمامات قريبة زاروا هذا المكان</small></span></button>
    `).join('');
    $('#recommendationSection').hidden = false;
  } catch {
    $('#recommendationSection').hidden = true;
  }
}

function setFormBusy(form, busy) {
  const button = $('button[type="submit"]', form);
  if (!button) return;
  button.disabled = busy;
  button.textContent = busy ? 'جارٍ الإرسال…' : button.dataset.originalText;
}

$('#searchForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  state.query = new FormData(event.currentTarget).get('q').trim();
  await loadSites();
  $('#places').scrollIntoView({ behavior: 'smooth' });
});

$('#categoryFilters').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-category]');
  if (!button) return;
  state.category = button.dataset.category;
  $$('.filter-chip').forEach((chip) => chip.classList.toggle('active', chip === button));
  await loadSites();
});

document.addEventListener('click', async (event) => {
  if (event.target.closest('.photo-credit')) return;
  const siteButton = event.target.closest('[data-open-site]');
  if (siteButton) {
    event.preventDefault();
    await openSite(siteButton.dataset.openSite);
    return;
  }

  const authModeButton = event.target.closest('[data-auth-mode]');
  if (authModeButton) {
    renderAuth(authModeButton.dataset.authMode);
    return;
  }

  if (event.target.closest('#authButton') || event.target.closest('#siteAuthButton')) {
    renderAuth('login');
    return;
  }

  if (event.target.closest('#registerButton')) {
    renderAuth('register');
    return;
  }

  const statusButton = event.target.closest('[data-booking-status]');
  if (statusButton) {
    statusButton.disabled = true;
    try {
      const result = await api(`/bookings/${encodeURIComponent(statusButton.dataset.bookingId)}/status`, {
        method: 'PATCH', body: JSON.stringify({ status: statusButton.dataset.bookingStatus }),
      });
      await Promise.all([loadBookings(), loadAnalytics()]);
      if (!result.graphSynced || !result.cassandraSynced) showToast('تم تحديث الحجز؛ تعذرت مزامنة إحدى قواعد بيانات الزيارات.');
      else showToast('تم تحديث حالة الحجز.');
    } catch (error) {
      statusButton.disabled = false;
      showToast(error.message);
    }
  }
});

document.addEventListener('keydown', async (event) => {
  const card = event.target.closest?.('.site-card, .featured-card');
  if (card && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    await openSite(card.dataset.openSite);
  }
});

$('#dialogClose').addEventListener('click', closeDialog);
$('#dialog').addEventListener('click', (event) => {
  if (event.target === $('#dialog')) closeDialog();
});

$('#dialog').addEventListener('change', (event) => {
  if (event.target.id === 'bookingType') {
    const type = event.target.value;
    const siteSlug = $('#bookingForm')?.dataset.site;
    const site = state.currentSite?.slug === siteSlug ? state.currentSite : null;
    if (site) $('#providerSelect').innerHTML = renderProviderOptions(site, type);
    $('#checkoutField').hidden = type !== 'stay';
    const checkoutInput = $('input[name="endAt"]');
    if (checkoutInput) checkoutInput.required = type === 'stay';
  }
});

$('#dialog').addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const button = $('button[type="submit"]', form);
  if (button) {
    button.dataset.originalText ||= button.textContent;
    button.disabled = true;
    button.textContent = 'جارٍ الإرسال…';
  }

  try {
    const data = new FormData(form);
    if (form.id === 'authForm') {
      const mode = form.dataset.mode;
      const payload = {
        email: data.get('email'),
        password: data.get('password'),
      };
      if (mode === 'register') {
        payload.name = data.get('name');
        payload.interests = String(data.get('interests') || '').split(',').map((item) => item.trim()).filter(Boolean);
        payload.preferredLanguages = String(data.get('preferredLanguages') || 'العربية').split(',').map((item) => item.trim()).filter(Boolean);
      }
      const result = await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
      setVisitor(result.visitor);
      closeDialog();
      showToast(mode === 'register' ? 'أهلًا بك في بتير، تم إنشاء حسابك.' : 'أهلًا بعودتك.');
      return;
    }

    if (form.id === 'bookingForm') {
      const type = data.get('type');
      const payload = {
        siteId: form.dataset.site,
        providerId: data.get('providerId'),
        type,
        startAt: new Date(`${data.get('startAt')}T12:00:00`).toISOString(),
        guests: Number(data.get('guests')),
      };
      if (type === 'stay') payload.endAt = new Date(`${data.get('endAt')}T12:00:00`).toISOString();
      await api('/bookings', { method: 'POST', body: JSON.stringify(payload) });
      closeDialog();
      $('#my-bookings').hidden = false;
      await Promise.all([loadBookings(), loadAnalytics()]);
      $('#my-bookings').scrollIntoView({ behavior: 'smooth' });
      showToast('وصل طلب الحجز، وحالته الآن بانتظار التأكيد.');
      return;
    }

    if (form.id === 'reviewForm') {
      await api('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          siteId: form.dataset.site,
          providerId: data.get('providerId') || undefined,
          rating: Number(data.get('rating')),
          text: data.get('text'),
        }),
      });
      showToast('شكرًا لمشاركة تجربتك.');
      await openSite(form.dataset.site);
      await loadAnalytics();
    }
  } catch (error) {
    showToast(error.message);
    if (button) {
      button.disabled = false;
      button.textContent = button.dataset.originalText || button.textContent;
    }
  }
});

$('#logoutButton').addEventListener('click', async () => {
  try {
    await api('/auth/logout', { method: 'POST', body: '{}' });
    setVisitor(null);
    showToast('تم تسجيل الخروج.');
  } catch (error) {
    showToast(error.message);
  }
});

async function initialise() {
  await Promise.all([loadSites(), loadAnalytics()]);
  const requestedSite = new URLSearchParams(location.search).get('site');
  if (requestedSite) await openSite(requestedSite);
  await loadProviderMetrics();
  try {
    const { visitor } = await api('/auth/me');
    if (visitor) setVisitor(visitor);
  } catch {
    // The public catalogue remains usable when a session is not available.
  }
}

initialise();


const homeMenu = document.querySelector('.more-menu');
if (homeMenu) homeMenu.addEventListener('click', (event) => {
  if (event.target.closest('a')) homeMenu.open = false;
});
