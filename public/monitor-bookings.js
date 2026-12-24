import { el, node } from './service-common.js';
const root = el('monitorBookings'), message = el('monitorBookingMessage');
const examples = [
  { site: 'قصر هشام', type: 'جولة سياحية', date: '2027-01-15', visitor: 'زائر تجريبي ١' },
  { site: 'مدرجات بتير', type: 'إقامة في بيت ضيافة', date: '2027-01-18', visitor: 'زائر تجريبي ٢' },
  { site: 'البلدة القديمة في نابلس', type: 'جولة سياحية', date: '2027-01-22', visitor: 'زائر تجريبي ٣' }
];
let requests = examples.map((item, index) => ({ ...item, id: index, status: 'requested' }));
function render() {
  root.replaceChildren();
  for (const request of requests) {
    const card = node('article', null, 'monitor-booking-card');
    const labels = { requested: 'بانتظار القرار', confirmed: 'مقبول', cancelled: 'ملغي' };
    card.append(node('h3', request.site), node('p', request.type + ' · ' + request.visitor),
      node('p', 'الموعد التجريبي · ' + request.date), node('p', labels[request.status], 'demo-booking-status'));
    if (request.status === 'requested') {
      const actions = node('div', null, 'monitor-booking-actions');
      for (const [label, status] of [['قبول الطلب', 'confirmed'], ['إلغاء الطلب', 'cancelled']]) {
        const button = node('button', label); button.type = 'button';
        button.onclick = () => {
          request.status = status;
          message.textContent = status === 'confirmed' ? 'تم قبول الطلب التجريبي.' : 'تم إلغاء الطلب التجريبي.';
          render();
        };
        actions.append(button);
      }
      card.append(actions);
    }
    root.append(card);
  }
}
el('resetDemoBookings').onclick = () => {
  requests = examples.map((item, index) => ({ ...item, id: index, status: 'requested' }));
  message.textContent = 'أُعيدت الطلبات التجريبية إلى حالتها الأولى.'; render();
};
render();
