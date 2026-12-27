import {el,api,node,nav,loginArea,statusLabels,dateText} from './service-common.js';
nav();
function message(t) { el('message').textContent=t; }
async function load(user) {
  const root=el('providerBookings'); root.replaceChildren();
  if (!user) return;
  const {bookings}=await api('/provider/bookings');
  for (const b of bookings) {
    const card=node('article',null,'service-card');
    card.append(node('h3',b.siteName || b.siteId),node('p',(b.type === 'tour' ? 'جولة' : 'إقامة') + ' · ' + (b.visitorName || 'زائر')),
      node('p','البداية · ' + dateText(b.startAt)),node('p','النهاية · ' + dateText(b.serviceEnd)),
      node('span',statusLabels[b.status] || b.status,'service-status'));
    const actions=node('div',null,'service-actions');
    const options=b.status === 'requested' ? [['تأكيد','confirmed'],['إلغاء','cancelled']]
      : b.status === 'confirmed' ? [['تسجيل الاكتمال','completed'],['إلغاء','cancelled']] : [];
    for (const [label,status] of options) {
      const button=node('button',label);
      button.onclick=async () => {
        button.disabled=true;
        try {
          const result=await api('/provider/bookings/' + encodeURIComponent(b._id),{method:'PATCH',body:JSON.stringify({status})});
          message(result.graphSynced && result.cassandraSynced ? 'تم تحديث الحجز.' : 'تم التحديث وتحتاج إحدى الإحصاءات إلى مزامنة.');
          await load(user);
        } catch(e) { message(e.message); button.disabled=false; }
      };
      actions.append(button);
    }
    card.append(actions); root.append(card);
  }
  if (!bookings.length) root.append(node('p','لا توجد طلبات لهذا الحساب حتى الآن.'));
}
loginArea(el('loginArea'),load,{provider:true}).catch((e) => message(e.message));

