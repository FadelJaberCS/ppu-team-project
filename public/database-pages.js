import { api, node } from './service-common.js';
const names = ['MongoDB', 'Neo4j', 'Cassandra', 'Redis'];
const descriptions = { MongoDB: 'الوثائق والحجوزات', Neo4j: 'العلاقات والشبكة', Cassandra: 'أحداث الزيارات', Redis: 'التخزين المؤقت والجلسات' };
function element(tag, text, cls) { return node(tag, text, cls); }
function code(value) {
  const pre = element('pre', JSON.stringify(value, null, 2), 'db-code');
  pre.dir = 'ltr'; return pre;
}
let previousSnapshot = null;
function renderMonitor(snapshot) {
  const root = document.getElementById('dbCards'); root.replaceChildren();
  for (const name of names) {
    const data = snapshot.databases[name];
    const changed = previousSnapshot && JSON.stringify(previousSnapshot[name]?.counts) !== JSON.stringify(data.counts);
    const card = element('article', null, 'db-card db-' + name.toLowerCase() + (changed ? ' db-changed' : ''));
    const head = element('div', null, 'db-card-head');
    const title = element('div'); title.append(element('h2', name), element('p', descriptions[name]));
    head.append(title, element('span', data.status === 'ok' ? 'متصل' : 'تعذر القراءة', 'db-state ' + data.status));
    card.append(head);
    if (name === 'MongoDB' && data.deployment) {
      const d = data.deployment;
      card.append(element('p', (d.mode === 'replica-set' ? 'مجموعة نسخ' : 'عقدة مستقلة') +
        ' · العقد المعلنة: ' + d.advertisedMembers + ' · ' + (d.writable ? 'قابلة للكتابة' : 'غير قابلة للكتابة'), 'mongo-deployment'));
      if (data.bookingStatuses?.length) {
        const labels = { requested: 'مطلوب', confirmed: 'مؤكد', completed: 'مكتمل', cancelled: 'ملغي', expired: 'منتهي المهلة' };
        const status = element('p', 'الحجوزات · ' + data.bookingStatuses.map(x => (labels[x.status] || x.status) + ': ' + x.count).join(' | '), 'mongo-deployment');
        card.append(status);
      }
    }
    if (changed) card.append(element('p', 'تغيّرت أعداد السجلات منذ آخر قراءة', 'db-change-label'));
if (data.status !== 'ok') { card.append(element('p', 'تعذر جلب البيانات حاليًا.')); root.append(card); continue; }
    const counts = element('div', null, 'db-counts');
    for (const item of data.counts) {
      const pill = element('div', null, 'db-count');
      pill.append(element('strong', Number(item.count).toLocaleString('ar-PS')), element('span', item.name));
      counts.append(pill);
    }
    card.append(counts, element('h3', 'أمثلة من البيانات'));
    const samples = element('div', null, 'db-samples');
    for (const sample of data.samples) {
      const row = element('div', null, 'db-sample');
      row.append(element('strong', sample.name), code(sample.value)); samples.append(row);
    }
    if (!data.samples.length) samples.append(element('p', 'لا توجد أمثلة متاحة حاليًا.'));
    card.append(samples); root.append(card);
  }
  previousSnapshot = snapshot.databases;
  document.getElementById('readTime').textContent = 'آخر قراءة · ' + new Date(snapshot.readAt).toLocaleTimeString('ar-PS');
}
async function monitor() {
  let paused = false, busy = false;
  async function refresh() {
    if (busy) return;
    busy = true;
    try { renderMonitor(await api('/database-dashboard')); }
    catch { document.getElementById('readTime').textContent = 'تعذر تحديث البيانات. حاول مجددًا.'; }
    finally { busy = false; }
  }
  document.getElementById('refreshNow').addEventListener('click', refresh);
  const toggle = document.getElementById('toggleRefresh');
  toggle.addEventListener('click', () => {
    paused = !paused; toggle.setAttribute('aria-pressed', String(paused));
    toggle.textContent = paused ? 'تشغيل التحديث التلقائي' : 'إيقاف التحديث التلقائي';
    if (!paused) refresh();
  });
  await refresh(); setInterval(() => { if (!paused && !document.hidden) refresh(); }, 15000);
}
async function schemas() {
  const tabs = document.getElementById('schemaTabs'), content = document.getElementById('schemaContent');
  try {
    const response = await api('/database-schemas');
    let snapshot = null;
    try { snapshot = (await api('/database-dashboard')).databases; } catch { /* Models remain available without counts. */ }
    function show(name) {
      for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.textContent === name));
      const schema = response.schemas[name];
      content.replaceChildren(element('h2', name), element('p', schema.description, 'db-description'));
      const grid = element('div', null, 'schema-grid db-' + name.toLowerCase());
      for (const [title, fields, indexes, observedCount] of schema.items) {
        const card = element('article', null, 'schema-card');
        const heading = element('h3', title); heading.dir = 'auto'; card.append(heading);
        const count = observedCount != null ? { count: observedCount } : snapshot?.[name]?.counts.find(item => item.name === title);
        if (count) card.append(element('p', Number(count.count).toLocaleString('ar-PS') + ' سجل', 'schema-label'));
        const list = element('ul', null, 'schema-fields'); list.dir = 'ltr';
        for (const field of fields) list.append(element('li', field));
        card.append(list, element('p', 'المفاتيح والفهارس', 'schema-label'));
        const indexList = element('ul', null, 'schema-fields'); indexList.dir = 'ltr';
        for (const index of indexes) indexList.append(element('li', index));
        card.append(indexList); grid.append(card);
      }
      content.append(grid);
    }
    for (const name of names) {
      const button = element('button', name); button.type = 'button';
      button.addEventListener('click', () => show(name)); tabs.append(button);
    }
    show(names[0]);
  } catch { content.textContent = 'تعذر تحميل نماذج البيانات.'; }
}
if (document.body.dataset.page === 'monitor') monitor(); else schemas();
