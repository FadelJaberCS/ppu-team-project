import { api, el, node, loginArea, dateText } from './service-common.js';
const list = el('liveBookings'), message = el('liveBookingMessage');
async function load(user) {
  list.replaceChildren();
  if (!user) return;
  const { bookings } = await api('/provider/bookings');
  const pending = bookings.filter(b => ['requested', 'confirmed'].includes(b.status));
  if (!pending.length) list.append(node('p', 'لا توجد طلبات لهذا الحساب.'));
  for (const b of pending) {
    const card = node('article', null, 'monitor-booking-card');
    card.append(node('h3', b.siteName || b.siteId), node('p', (b.type === 'tour' ? 'جولة' : 'إقامة') + ' · ' + b.status),
      node('p', dateText(b.startAt)));
    const actions = node('div', null, 'monitor-booking-actions');
    const options = b.status === 'requested' ? [['قبول الطلب','confirmed'],['إلغاء الطلب','cancelled']]
      : [['تسجيل الاكتمال','completed'],['إلغاء الطلب','cancelled']];
    for (const [label, status] of options) {
      const button = node('button', label); button.type = 'button';
      button.onclick = async () => {
        if (status === 'cancelled' && !confirm('هل تريد إلغاء هذا الحجز؟')) return;
        button.disabled = true;
        try {
          await api('/provider/bookings/' + encodeURIComponent(b._id), { method: 'PATCH', body: JSON.stringify({ status }) });
          message.textContent = 'تم تحديث الحجز.'; await load(user);
        } catch (error) { message.textContent = error.message; button.disabled = false; }
      };
      actions.append(button);
    }
    card.append(actions); list.append(card);
  }
}
loginArea(el('liveProviderLogin'), load, { provider: true }).catch(error => { message.textContent = error.message; });
