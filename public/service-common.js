export const el = (id) => document.getElementById(id);
export async function api(path, options = {}) {
  const response = await fetch('/api' + path, {
    credentials: 'same-origin', ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'تعذر إكمال الطلب.');
  return data;
}
export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
export function link(text, href, className) {
  const a = node('a', text, className);
  a.href = href;
  return a;
}
export function nav() {
  const root = el('serviceNav');
  const bar = node('nav', null, 'service-nav');
  for (const [label, href] of [['بتير','/'],['المرشدون','/guides.html'],['بيوت الضيافة','/guesthouses.html'],['التقييمات','/reviews.html'],['البحث الدلالي','/semantic.html'],['إنشاء حجز','/booking.html'],['لوحة مقدم الخدمة','/provider.html']]) {
    const a = link(label, href);
    if (location.pathname === href) a.setAttribute('aria-current','page');
    bar.append(a);
  }
  root.append(bar);
}
export const statusLabels = { requested:'ينتظر موافقة مقدم الخدمة', confirmed:'مؤكد', completed:'مكتمل', cancelled:'ملغي', expired:'انتهت المهلة' };
export const dateText = (value) => value ? new Date(value).toLocaleString('ar-PS', { dateStyle:'medium', timeStyle:'short' }) : '—';
export function loginArea(root, onChange, { provider = false } = {}) {
  async function refresh() {
    const { visitor } = await api('/auth/me');
    root.replaceChildren();
    const valid = visitor && (provider ? visitor.role === 'provider' : visitor.role !== 'provider');
    if (valid) {
      root.append(node('p', 'مرحبًا، ' + visitor.nameAr));
      const out = node('button','تسجيل الخروج');
      out.onclick = async () => { await api('/auth/logout', { method:'POST' }); await refresh(); };
      root.append(out);
    } else {
      if (visitor) {
        const out = node('button','الخروج لتبديل الحساب');
        out.onclick = async () => { await api('/auth/logout', { method:'POST' }); await refresh(); };
        root.append(node('p','يلزم تبديل الحساب للمتابعة.'), out);
      } else {
        const form = node('form');
        const email = node('input'); email.type = 'email'; email.required = true; email.placeholder = 'البريد الإلكتروني';
        const pass = node('input'); pass.type = 'password'; pass.required = true; pass.placeholder = 'كلمة المرور';
        const preset = new URLSearchParams(location.search).get('provider');
        if (provider && preset) { email.value = preset + '@example.test'; pass.value = 'provider123'; }
        const submit = node('button','تسجيل الدخول');
        const error = node('p','', 'service-message');
        for (const [label, input] of [['البريد الإلكتروني',email],['كلمة المرور',pass]]) {
          const field = node('label',label); field.append(input); form.append(field);
        }
        form.append(submit,error);
        form.onsubmit = async (event) => {
          event.preventDefault();
          try { await api('/auth/login', { method:'POST', body:JSON.stringify({ email:email.value, password:pass.value }) }); await refresh(); }
          catch (e) { error.textContent = e.message; }
        };
        root.append(form);
        if (provider) root.append(node('p','للتجربة استخدم حساب مقدم الخدمة الظاهر في دليل المرشدين أو بيوت الضيافة. كلمة المرور التجريبية provider123.', 'service-muted'));
        else root.append(link('إنشاء حساب زائر من الرئيسية','/'));
      }
    }
    await onChange(valid ? visitor : null);
  }
  return refresh();
}


