import { el, api, node, link, nav } from './service-common.js';
nav();
el('semanticForm').onsubmit = async (event) => {
  event.preventDefault();
  const message = el('semanticMessage');
  const results = el('semanticResults');
  message.textContent = 'جار البحث…';
  results.replaceChildren();
  try {
    const { matches, mode } = await api('/semantic-search?q=' + encodeURIComponent(el('semanticQuery').value));
    message.textContent = matches.length ? mode === 'multilingual' ? 'نتائج مرتبة بالتشابه اللغوي متعدد اللغات' : 'نتائج مرتبة حسب تشابه المفاهيم' : 'لا توجد نتائج ضمن مفردات النموذج. جرّب التاريخ أو الزراعة أو العمارة.';
    for (const match of matches) {
      const card = node('article', null, 'service-card');
      card.append(node('h3', match.title), node('p', match.kind === 'site' ? 'موقع تراثي' : 'مراجعة'), node('p', match.text),
        link('عرض الموقع', '/?site=' + encodeURIComponent(match.siteSlug) + '#places'));
      results.append(card);
    }
  } catch (error) { message.textContent = error.message; }
};
