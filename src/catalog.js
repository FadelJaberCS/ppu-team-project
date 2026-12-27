export const localSitePhotos = {
  'wadi-qult': {
    url: '/images/wadi-qelt.jpg', altAr: 'دير القديس جورج في وادي القلط',
    kind: 'photograph', tone: 'desert', credit: 'Holyland2026', license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Monastery_of_Saint_George.jpg',
  },
  'hebron-old-city': {
    url: '/images/hebron-old-city.jpg', altAr: 'البلدة القديمة في الخليل',
    kind: 'photograph', tone: 'olive', credit: 'Makbula Nassar', license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hebron_old_city.jpg',
  },
};

export function makeLocalProviders(sites) {
  return sites.flatMap((site, index) => {
    const slug = site.slug;
    const guide = {
      _id: 'local-guide-' + slug, kind: 'guide',
      name: 'Local guide - ' + slug, nameAr: ['ليان', 'أحمد', 'سارة', 'خالد', 'ريم', 'عمر', 'نور', 'رامي', 'هبة'][index % 9] + ' · مرشد ' + site.nameAr,
      descriptionAr: 'مرشد تجريبي متخصص بجولات ' + site.nameAr + '.',
      services: ['جولة تراثية', 'شرح محلي'], languages: ['العربية', 'English'],
      cityAr: site.cityAr, siteSlugs: [slug],
      photo: { url: '/heritage-art.svg', altAr: 'مرشد تجريبي', kind: 'illustration-placeholder', tone: 'olive' },
    };
    const stays = ['الدار', 'الكرم', 'الواحة'].map((name, index) => ({
      _id: 'local-stay-' + slug + '-' + index, kind: 'guesthouse',
      name: 'Demo guesthouse ' + slug + ' ' + (index + 1),
      nameAr: 'بيت ' + name + ' في ' + site.cityAr + ' · ' + (index + 1),
      descriptionAr: 'بيت ضيافة تجريبي ضمن خيارات الإقامة المرتبطة بموقع ' + site.nameAr + '.',
      services: index === 0 ? ['إفطار محلي', 'واي فاي'] : index === 1 ? ['غرف عائلية', 'فناء'] : ['إقامة ريفية', 'واي فاي'],
      languages: ['العربية', 'English'], cityAr: site.cityAr, siteSlugs: [slug],
      photo: { url: '/heritage-art.svg', altAr: 'بيت ضيافة تجريبي', kind: 'illustration-placeholder', tone: 'sandstone' },
    }));
    return [guide, ...stays];
  });
}

