import { provisionDemoProviderAccounts } from './services/demo-providers.js';
import { localSitePhotos, makeLocalProviders } from './catalog.js';
import { rebuildSemanticIndex } from './services/semantic.js';
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectMongo, db, closeMongo, ensureIndexes } from './db/mongo.js';
import { connectNeo4j, closeNeo4j } from './db/neo4j.js';
import { connectRedis, closeRedis, redisClient } from './db/redis.js';
import { connectCassandra, closeCassandra, recordCassandraVisit } from './db/cassandra.js';
import { upsertGraphSeed } from './services/graph.js';
import { refreshCassandraSiteSummaries } from './services/analytics.js';

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const daysFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

const photo = (altAr, tone = 'sandstone', media = null) => ({
  url: media?.url || '/heritage-art.svg',
  altAr,
  kind: media ? 'photograph' : 'illustration-placeholder',
  tone,
  ...(media ? { credit: media.credit, sourceUrl: media.sourceUrl, license: media.license } : {}),
});

const photos = {
  battir: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Village_of_Battir.jpg?width=1800',
    credit: 'Labour Palestine', license: 'CC BY 2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Village_of_Battir.jpg',
  },
  jerusalem: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Jerusalem_old_city_panorama.jpg?width=1600',
    credit: 'Itay Tyomkin', license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Jerusalem_old_city_panorama.jpg',
  },
  nativity: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Church_of_the_nativity_outside.jpg?width=1600',
    credit: 'Stanislav Kozlovskiy', license: 'CC BY-SA 3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Church_of_the_nativity_outside.jpg',
  },
  hisham: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Hisham%27s_Palace_of_Jericho.jpg?width=1400',
    credit: 'Iyad Njoum', license: 'CC0 1.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Hisham%27s_Palace_of_Jericho.jpg',
  },
  nablus: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Nablus_old_city_10.jpg?width=1400',
    credit: 'Mohammad Hijjawi', license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Nablus_old_city_10.jpg',
  },
  sebastia: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Sebastia-2-086.jpg?width=1400',
    credit: 'Bukvoed', license: 'CC BY 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Sebastia-2-086.jpg',
  },
  hebron: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Old_City_of_Hebron.jpg?width=1400',
    credit: 'Mohammad Hani Badareen', license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Old_City_of_Hebron.jpg',
  },
  wadiQelt: {
    url: 'https://commons.wikimedia.org/wiki/Special:FilePath/PikiWiki_34272_St._George_Monastery_in_Wadi_Qelt.jpg?width=1400',
    credit: 'Dr. Avishai Teicher · Pikiwiki Israel', license: 'CC BY 2.5',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:PikiWiki_34272_St._George_Monastery_in_Wadi_Qelt.jpg',
  },
};

const sites = [
  {
    _id: 'old-city-jerusalem', slug: 'old-city-jerusalem', name: 'Jerusalem Old City', nameAr: 'البلدة القديمة في القدس',
    city: 'Jerusalem', cityAr: 'القدس', category: 'old-city', categoryAr: 'مدينة تاريخية',
    description: 'A living historic center shaped by many centuries of architecture, worship, craft, and daily life.',
    descriptionAr: 'نسيج تاريخي حيّ تتقاطع فيه العمارة والعبادة والحرف والحياة اليومية عبر قرون طويلة.',
    tags: ['history', 'architecture', 'culture'], interests: ['تاريخ', 'عمارة', 'ثقافة'],
    coordinates: { lat: 31.7767, lng: 35.2345 }, durationHours: 4, entrance: 'public-areas',
    photos: [photo('مشهد بانورامي للبلدة القديمة في القدس', 'olive', photos.jerusalem)], nearby: ['dome-of-rock'],
    officialProfile: {
      summaryAr: 'تصف الوزارة البلدة القديمة بأنها نموذج للمدينة العربية الإسلامية، وتذكر أكثر من 220 معلماً تاريخياً وأثرياً في القدس إجمالاً.',
      sourceTitleAr: 'المتحف الافتراضي الفلسطيني — القدس القديمة',
      sourceUrl: 'https://virtualmuseum.tourism.ps/article/90/index.html',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'dome-of-rock', slug: 'dome-of-rock', name: 'Dome of the Rock', nameAr: 'قبة الصخرة',
    city: 'Jerusalem', cityAr: 'القدس', category: 'religious', categoryAr: 'موقع ديني',
    description: 'An iconic sanctuary within the historic Jerusalem landscape, known for its distinctive architecture and mosaic work.',
    descriptionAr: 'معلم بارز في المشهد التاريخي للقدس، تشتهر عمارته بالقبة الفسيفسائية والتفاصيل الزخرفية.',
    tags: ['history', 'architecture', 'religion'], interests: ['تاريخ', 'عمارة', 'ثقافة'],
    coordinates: { lat: 31.7781, lng: 35.2354 }, durationHours: 2, entrance: 'check-local-access',
    photos: [photo('قبة الصخرة ضمن مشهد القدس القديمة', 'gold', photos.jerusalem)], nearby: ['old-city-jerusalem'],
    officialProfile: {
      summaryAr: 'تورد الوزارة قبة الصخرة ضمن معالم القدس التاريخية، وتربط بناءها بالعهد الأموي في القرن السابع الميلادي.',
      sourceTitleAr: 'وزارة السياحة والآثار — لمحة عن فلسطين والقدس',
      sourceUrl: 'https://tourism.ps/palestine/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'nativity-bethlehem', slug: 'nativity-bethlehem', name: 'Church of the Nativity', nameAr: 'كنيسة المهد',
    city: 'Bethlehem', cityAr: 'بيت لحم', category: 'religious', categoryAr: 'موقع ديني',
    description: 'A major historic church and pilgrimage destination at the heart of Bethlehem.',
    descriptionAr: 'كنيسة تاريخية بارزة ومقصد للحجاج في قلب مدينة بيت لحم.',
    tags: ['history', 'architecture', 'religion'], interests: ['تاريخ', 'عمارة', 'ثقافة'],
    coordinates: { lat: 31.7044, lng: 35.2076 }, durationHours: 2, entrance: 'free-subject-to-opening-hours',
    photos: [photo('الواجهة الخارجية لكنيسة المهد في بيت لحم', 'terracotta', photos.nativity)], nearby: ['battir-terraces'],
    officialProfile: {
      summaryAr: 'أُدرجت كنيسة المهد ومسار الحجاج على قائمة التراث العالمي سنة 2012، وأُخرج الموقع من قائمة الخطر سنة 2019 بعد أعمال الترميم.',
      sourceTitleAr: 'وزارة السياحة والآثار — كنيسة المهد ومسار الحجاج',
      sourceUrl: 'https://tourism.ps/%D9%85%D9%83%D8%A7%D9%86-%D9%88%D9%84%D8%A7%D8%AF%D8%A9-%D8%A7%D9%84%D8%B3%D9%8A%D8%AF-%D8%A7%D9%84%D9%85%D8%B3%D9%8A%D8%AD-%D9%83%D9%86%D9%8A%D8%B3%D8%A9-%D8%A7%D9%84%D9%85%D9%87%D8%AF-%D9%88%D9%85/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'hisham-palace', slug: 'hisham-palace', name: 'Hisham’s Palace', nameAr: 'قصر هشام',
    city: 'Jericho', cityAr: 'أريحا', category: 'archaeological', categoryAr: 'موقع أثري',
    description: 'An early Islamic archaeological complex with palace remains, bathhouse, and intricate mosaic floors.',
    descriptionAr: 'مجمّع أثري من العصر الإسلامي المبكر يضم بقايا قصر وحمّامًا وأرضيات فسيفسائية دقيقة.',
    tags: ['history', 'archaeology', 'architecture'], interests: ['تاريخ', 'آثار', 'عمارة'],
    coordinates: { lat: 31.8714, lng: 35.4444 }, durationHours: 2, entrance: 'ticketed',
    photos: [photo('أعمدة قصر هشام في أريحا', 'desert', photos.hisham)], nearby: ['wadi-qult', 'hebron-old-city'],
    officialProfile: {
      summaryAr: 'يقع المجمع على بعد نحو كيلومترين شمال مركز أريحا، ويضم القصر والحمّام والمسجد وحوضاً مزخرفاً بالفسيفساء.',
      sourceTitleAr: 'المتحف الافتراضي الفلسطيني — قصر هشام',
      sourceUrl: 'https://virtualmuseum.tourism.ps/article/56/index.html',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'hebron-old-city', slug: 'hebron-old-city', name: 'Hebron Old City', nameAr: 'البلدة القديمة في الخليل',
    city: 'Hebron', cityAr: 'الخليل', category: 'old-city', categoryAr: 'مدينة تاريخية',
    description: 'A historic urban center with traditional markets, stone architecture, and long-standing craft traditions.',
    descriptionAr: 'مركز حضري تاريخي بأسواق تقليدية وعمارة حجرية وحرف متوارثة.',
    tags: ['history', 'architecture', 'crafts'], interests: ['تاريخ', 'عمارة', 'ثقافة'],
    coordinates: { lat: 31.5245, lng: 35.1095 }, durationHours: 3, entrance: 'public-areas',
    photos: [photo('زقاق حجري في البلدة القديمة بالخليل', 'olive', photos.hebron)], nearby: [],
    officialProfile: {
      summaryAr: 'تذكر الوزارة أن البلدة تضم 13 حارة تاريخية، وأن نسيجها المعماري يحمل طابعاً مملوكياً وعثمانياً حول الحرم الإبراهيمي.',
      sourceTitleAr: 'وزارة السياحة والآثار — البلدة القديمة في الخليل',
      sourceUrl: 'https://tourism.ps/palestine/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'nablus-old-city', slug: 'nablus-old-city', name: 'Nablus Old City', nameAr: 'البلدة القديمة في نابلس',
    city: 'Nablus', cityAr: 'نابلس', category: 'old-city', categoryAr: 'مدينة تاريخية',
    description: 'A compact historic center known for its markets, soap-making heritage, and Ottoman-era streets.',
    descriptionAr: 'مركز تاريخي نابض بأسواقه وتراث صناعة الصابون وأزقته العثمانية.',
    tags: ['history', 'crafts', 'food'], interests: ['تاريخ', 'حرف', 'طعام'],
    coordinates: { lat: 32.2211, lng: 35.2604 }, durationHours: 3, entrance: 'public-areas',
    photos: [photo('أحد أزقة البلدة القديمة في نابلس', 'terracotta', photos.nablus)], nearby: ['sebastia'],
    officialProfile: {
      summaryAr: 'تصف الوزارة أحياء نابلس القديمة السبعة كنموذج للعمارة الحضرية التقليدية، وتذكر أسواقها والحمّامات ومصانع الصابون.',
      sourceTitleAr: 'وزارة السياحة والآثار — مدينة نابلس',
      sourceUrl: 'https://tourism.ps/palestine/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'sebastia', slug: 'sebastia', name: 'Sebastia Archaeological Site', nameAr: 'الموقع الأثري في سبسطية',
    city: 'Nablus', cityAr: 'نابلس', localityAr: 'سبسطية', category: 'archaeological', categoryAr: 'موقع أثري',
    description: 'An archaeological landscape with remains from several periods and views over the surrounding countryside.',
    descriptionAr: 'مشهد أثري يضم شواهد من فترات تاريخية متعددة وإطلالات على الريف المحيط.',
    tags: ['history', 'archaeology', 'nature'], interests: ['تاريخ', 'آثار', 'طبيعة'],
    coordinates: { lat: 32.2768, lng: 35.1906 }, durationHours: 2, entrance: 'check-local-access',
    photos: [photo('آثار المدينة القديمة في سبسطية', 'olive', photos.sebastia)], nearby: ['nablus-old-city'],
    officialProfile: {
      summaryAr: 'تذكر الوزارة أن آثار سبسطية تضم شواهد من العصر الحديدي ومبانٍ رومانية؛ ومن عناصرها شارع معمد يضم نحو 600 عمود ومسرح.',
      sourceTitleAr: 'وزارة السياحة والآثار — سبسطية',
      sourceUrl: 'https://tourism.ps/palestine/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'battir-terraces', slug: 'battir-terraces', name: 'Battir Village', nameAr: 'قرية بتير',
    city: 'Bethlehem', cityAr: 'بيت لحم', localityAr: 'بتير', category: 'village', categoryAr: 'قرية تراثية',
    description: 'A historic Palestinian village set among terraced hillsides, stone walls, and traditional water channels.',
    descriptionAr: 'قرية فلسطينية تاريخية تحيط بها مدرجات زراعية وجدران حجرية وقنوات مياه تقليدية.',
    tags: ['nature', 'agriculture', 'history'], interests: ['طبيعة', 'تاريخ', 'زراعة'],
    coordinates: { lat: 31.7289, lng: 35.1167 }, durationHours: 3, entrance: 'public-trails',
    photos: [photo('المدرجات الزراعية في قرية بتير', 'olive', photos.battir)], nearby: ['nativity-bethlehem'],
    officialProfile: {
      summaryAr: 'تسجل الوزارة نظام توزيع المياه التقليدي والمدرجات الحجرية وممرات المزارعين في بتير، المدرجة على قائمة التراث العالمي سنة 2014.',
      sourceTitleAr: 'وزارة السياحة والآثار — المشهد الثقافي لمدرجات بتير',
      sourceUrl: 'https://tourism.ps/batir/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
  {
    _id: 'wadi-qult', slug: 'wadi-qult', name: 'Wadi Qelt and St. George Monastery', nameAr: 'وادي القلط ودير القديس جورج',
    city: 'Jericho', cityAr: 'أريحا', category: 'landscape', categoryAr: 'مشهد ثقافي',
    description: 'A historic desert valley with a monastery built into the cliffs and established walking routes.',
    descriptionAr: 'وادٍ صحراوي تاريخي يضم ديرًا منحوتًا في الجرف ومسارات مشي معروفة.',
    tags: ['nature', 'history', 'religion'], interests: ['طبيعة', 'تاريخ', 'ثقافة'],
    coordinates: { lat: 31.8355, lng: 35.4224 }, durationHours: 3, entrance: 'check-local-access',
    photos: [photo('دير القديس جورج على جرف وادي القلط', 'desert', photos.wadiQelt)], nearby: ['hisham-palace', 'dome-of-rock'],
    officialProfile: {
      summaryAr: 'تصف الوزارة الوادي بأنه يمتد نحو 45 كم بين تلال القدس وأريحا، وتذكر سكن النساك فيه منذ القرن الثالث ودير القديس جورج.',
      sourceTitleAr: 'وزارة السياحة والآثار — وادي القلط ودير القديس جورج',
      sourceUrl: 'https://tourism.ps/palestine/',
      sourceAgencyAr: 'وزارة السياحة والآثار الفلسطينية',
      dataType: 'official-heritage-description',
    },
  },
];

const cityIds = { 'القدس': 'jerusalem', 'بيت لحم': 'bethlehem', 'أريحا': 'jericho', 'الخليل': 'hebron', 'نابلس': 'nablus' };
for (const site of sites) { site.cityId = cityIds[site.cityAr]; }
for (const site of sites) { if (localSitePhotos[site.slug]) site.photos = [localSitePhotos[site.slug]]; }

const providers = [
  {
    _id: 'guide-lina', kind: 'guide', name: 'Lina Khalil', nameAr: 'لينا خليل',
    descriptionAr: 'مرشدة متخصصة في العمارة الإسلامية وتاريخ القدس.', services: ['جولات مشي', 'مجموعات صغيرة'],
    languages: ['العربية', 'English'], siteSlugs: ['old-city-jerusalem', 'dome-of-rock'],
    photo: photo('المرشدة لينا خليل', 'gold'),
  },
  {
    _id: 'guide-yousef', kind: 'guide', name: 'Yousef Nassar', nameAr: 'يوسف نصّار',
    descriptionAr: 'مرشد محلي للبلدات التاريخية والحرف التقليدية في شمال الضفة.', services: ['جولات تراثية', 'ورش حرف'],
    languages: ['العربية', 'English'], siteSlugs: ['nablus-old-city', 'sebastia'],
    photo: photo('المرشد يوسف نصّار', 'olive'),
  },
  {
    _id: 'guide-mariam', kind: 'guide', name: 'Mariam Awad', nameAr: 'مريم عوض',
    descriptionAr: 'مرشدة في بيت لحم والمشهد الزراعي في بتّير.', services: ['جولات مشي', 'جولات عائلية'],
    languages: ['العربية', 'English', 'Français'], siteSlugs: ['nativity-bethlehem', 'battir-terraces'],
    photo: photo('المرشدة مريم عوض', 'terracotta'),
  },
  {
    _id: 'guide-salim', kind: 'guide', name: 'Salim Darwish', nameAr: 'سليم درويش',
    descriptionAr: 'مرشد للمواقع الأثرية ومسارات أريحا الطبيعية.', services: ['جولات أثرية', 'جولات طبيعة'],
    languages: ['العربية', 'English'], siteSlugs: ['hisham-palace', 'wadi-qult'],
    photo: photo('المرشد سليم درويش', 'desert'),
  },
  {
    _id: 'stay-bethlehem', kind: 'guesthouse', name: 'Dar Sitti Aziza', nameAr: 'دار ستّي عزيزة',
    descriptionAr: 'بيت ضيافة عائلي قريب من مركز بيت لحم.', services: ['إفطار محلي', 'واي فاي', 'غرف عائلية'],
    languages: ['العربية', 'English'], cityAr: 'بيت لحم', siteSlugs: ['nativity-bethlehem', 'battir-terraces'],
    photo: photo('بيت ضيافة تراثي في بيت لحم', 'terracotta'),
  },
  {
    _id: 'stay-jericho', kind: 'guesthouse', name: 'Jericho Garden House', nameAr: 'بيت حديقة أريحا',
    descriptionAr: 'إقامة هادئة مع فناء داخلي بالقرب من المواقع الأثرية في أريحا.', services: ['فناء داخلي', 'إفطار', 'نقل محلي'],
    languages: ['العربية', 'English'], cityAr: 'أريحا', siteSlugs: ['hisham-palace', 'wadi-qult'],
    photo: photo('بيت ضيافة في أريحا', 'olive'),
  },
  {
    _id: 'stay-nablus', kind: 'guesthouse', name: 'Khan Al-Tujjar Guesthouse', nameAr: 'بيت خان التجّار',
    descriptionAr: 'إقامة صغيرة بطابع محلي بالقرب من أسواق نابلس القديمة.', services: ['غرف تراثية', 'وجبات محلية', 'واي فاي'],
    languages: ['العربية', 'English'], cityAr: 'نابلس', siteSlugs: ['nablus-old-city', 'sebastia'],
    photo: photo('بيت ضيافة في نابلس', 'gold'),
  },
];

providers.push(...makeLocalProviders(sites));

const visitorSeeds = [
  ['visitor-aya', 'آية منصور', 'aya@example.test', ['تاريخ', 'عمارة'], ['العربية', 'English']],
  ['visitor-omar', 'عمر حمدان', 'omar@example.test', ['آثار', 'طبيعة'], ['العربية']],
  ['visitor-nour', 'نور أبو عيطة', 'nour@example.test', ['ثقافة', 'حرف'], ['العربية', 'English']],
  ['visitor-sami', 'سامي جابر', 'sami@example.test', ['تاريخ', 'طعام'], ['العربية']],
  ['visitor-rawan', 'روان خوري', 'rawan@example.test', ['عمارة', 'ثقافة'], ['العربية', 'English', 'Français']],
  ['visitor-layla', 'ليلى صالح', 'layla@example.test', ['طبيعة', 'زراعة'], ['العربية']],
  ['visitor-tariq', 'طارق عيسى', 'tariq@example.test', ['آثار', 'تاريخ'], ['العربية', 'English']],
].map(([id, nameAr, email, interests, preferredLanguages]) => ({ _id: id, name: nameAr, nameAr, email, interests, preferredLanguages }));

const bookingSeeds = [
  ['demo-booking-01', 'visitor-aya', 'old-city-jerusalem', 'guide-lina', 'tour', 'completed', 125],
  ['demo-booking-02', 'visitor-omar', 'hisham-palace', 'guide-salim', 'tour', 'completed', 119],
  ['demo-booking-03', 'visitor-nour', 'nativity-bethlehem', 'guide-mariam', 'tour', 'completed', 101],
  ['demo-booking-04', 'visitor-sami', 'nablus-old-city', 'guide-yousef', 'tour', 'completed', 96],
  ['demo-booking-05', 'visitor-rawan', 'dome-of-rock', 'guide-lina', 'tour', 'completed', 88],
  ['demo-booking-06', 'visitor-layla', 'battir-terraces', 'guide-mariam', 'tour', 'completed', 82],
  ['demo-booking-07', 'visitor-tariq', 'sebastia', 'guide-yousef', 'tour', 'completed', 74],
  ['demo-booking-08', 'visitor-aya', 'nativity-bethlehem', 'stay-bethlehem', 'stay', 'completed', 69],
  ['demo-booking-09', 'visitor-omar', 'wadi-qult', 'guide-salim', 'tour', 'completed', 63],
  ['demo-booking-10', 'visitor-nour', 'old-city-jerusalem', 'guide-lina', 'tour', 'completed', 55],
  ['demo-booking-11', 'visitor-sami', 'hebron-old-city', 'guide-yousef', 'tour', 'completed', 49],
  ['demo-booking-12', 'visitor-rawan', 'nablus-old-city', 'stay-nablus', 'stay', 'completed', 41],
  ['demo-booking-13', 'visitor-layla', 'hisham-palace', 'guide-salim', 'tour', 'completed', 34],
  ['demo-booking-14', 'visitor-tariq', 'nativity-bethlehem', 'guide-mariam', 'tour', 'completed', 27],
  ['demo-booking-15', 'visitor-aya', 'battir-terraces', 'guide-mariam', 'tour', 'confirmed', 8],
  ['demo-booking-16', 'visitor-omar', 'sebastia', 'guide-yousef', 'tour', 'confirmed', 5],
  ['demo-booking-17', 'visitor-nour', 'hisham-palace', 'stay-jericho', 'stay', 'requested', 3],
  ['demo-booking-18', 'visitor-sami', 'old-city-jerusalem', 'guide-lina', 'tour', 'requested', 2],
].map(([id, visitorId, siteId, providerId, type, status, ageDays], index) => {
  const startAt = status === 'completed' ? daysAgo(ageDays) : daysFromNow(Math.max(3, 18 - index));
  const createdAt = status === 'completed' ? daysAgo(ageDays + 5 + (index % 7)) : daysAgo(4 + (index % 4));
  return {
    _id: id, visitorId, siteId, providerId, type, guests: 1 + (index % 4), startAt,
    endAt: type === 'stay' ? new Date(startAt.getTime() + 24 * 60 * 60 * 1000) : null,
    status, createdAt,
    statusHistory: [{ status: 'requested', at: createdAt }, ...(status === 'requested' ? [] : [{ status: 'confirmed', at: new Date(startAt.getTime() - 24 * 60 * 60 * 1000) }]), ...(status === 'completed' ? [{ status: 'completed', at: startAt }] : [])],
  };
});

const reviewSeeds = [
  ['review-01', 'visitor-aya', 'old-city-jerusalem', 'guide-lina', 5, 'جولة جميلة وتفاصيل دقيقة عن العمارة والحياة اليومية.'],
  ['review-02', 'visitor-omar', 'hisham-palace', 'guide-salim', 5, 'شرح واضح للموقع الأثري وفسيفسائه.'],
  ['review-03', 'visitor-nour', 'nativity-bethlehem', 'guide-mariam', 5, 'تجربة مريحة ومعلومات تاريخية ثرية.'],
  ['review-04', 'visitor-sami', 'nablus-old-city', 'guide-yousef', 4, 'جولة ممتعة في الأسواق والحارات القديمة.'],
  ['review-05', 'visitor-rawan', 'dome-of-rock', 'guide-lina', 5, 'المكان مدهش والمرشدة أجابت عن كل الأسئلة.'],
  ['review-06', 'visitor-layla', 'battir-terraces', 'guide-mariam', 5, 'المشي بين المدرجات تجربة لا تُنسى.'],
  ['review-07', 'visitor-tariq', 'sebastia', 'guide-yousef', 4, 'موقع مهم وإطلالة جميلة على المنطقة.'],
  ['review-08', 'visitor-aya', 'nativity-bethlehem', 'stay-bethlehem', 5, 'بيت ضيافة دافئ وفطور محلي ممتاز.'],
  ['review-09', 'visitor-omar', 'wadi-qult', 'guide-salim', 4, 'مسار رائع ويحتاج إلى حذاء مناسب.'],
  ['review-10', 'visitor-nour', 'old-city-jerusalem', 'guide-lina', 5, 'جولة متوازنة بين التاريخ والثقافة.'],
  ['review-11', 'visitor-sami', 'hebron-old-city', 'guide-yousef', 4, 'تعرفت على الحرف والأسواق من منظور محلي.'],
  ['review-12', 'visitor-rawan', 'nablus-old-city', 'stay-nablus', 5, 'موقع مناسب وخدمة لطيفة.'],
  ['review-13', 'visitor-layla', 'hisham-palace', 'guide-salim', 4, 'شرح مفيد ومناسب للعائلة.'],
  ['review-14', 'visitor-tariq', 'nativity-bethlehem', 'guide-mariam', 5, 'تنظيم ممتاز وجولة مريحة.'],
].map(([id, visitorId, siteId, providerId, rating, text], index) => ({
  _id: id, visitorId, siteId, providerId, rating, text,
  createdAt: daysAgo(12 + index * 5),
}));

async function upsertMany(collectionName, records) {
  const collection = db().collection(collectionName);
  if (!records.length) return;
  await collection.bulkWrite(records.map((record) => ({
    replaceOne: { filter: { _id: record._id }, replacement: record, upsert: true },
  })), { ordered: false });
}

async function main() {
  await connectMongo();
  await connectNeo4j();
  await connectRedis();
  await connectCassandra();

  const passwordHash = await bcrypt.hash('visitor123', 10);
  const visitors = visitorSeeds.map((visitor) => ({
    ...visitor,
    passwordHash,
    role: 'visitor',
    createdAt: daysAgo(190),
  }));
  const providersWithMeta = providers.map((provider) => ({
    ...provider,
    photos: [provider.photo],
    services: provider.services,
    createdAt: daysAgo(240),
  }));
  const sitesWithMeta = sites.map((site) => ({ ...site, createdAt: daysAgo(500), updatedAt: daysAgo(30) }));

  await upsertMany('sites', sitesWithMeta);
  await upsertMany('providers', providersWithMeta);
  await upsertMany('visitors', visitors);
  await provisionDemoProviderAccounts();
  await upsertMany('bookings', bookingSeeds);
  await upsertMany('reviews', reviewSeeds);
  await ensureIndexes();
  await upsertGraphSeed({
    sites: sitesWithMeta,
    providers: providersWithMeta,
    visitors,
    completedBookings: bookingSeeds.filter((booking) => booking.status === 'completed'),
  });
  const completedBookings = bookingSeeds.filter((booking) => booking.status === 'completed');
  await Promise.all(completedBookings.map((booking) => recordCassandraVisit({
    siteSlug: booking.siteId,
    bookingId: booking._id,
    visitorId: booking.visitorId,
    visitedAt: booking.startAt,
  })));
  const seededMonths = completedBookings.map((booking) => booking.startAt.toISOString().slice(0, 7));
  await refreshCassandraSiteSummaries(seededMonths);
  await rebuildSemanticIndex();
  const viewKey = `views:${new Date().toISOString().slice(0, 10)}`;
  await redisClient.zAdd(viewKey, sites.map((site, index) => ({
    score: Math.max(4, 52 - index * 5),
    value: site.slug,
  })));
  await redisClient.expire(viewKey, 60 * 60 * 24 * 14);
  const siteListCacheKeys = await redisClient.keys('cache:sites:list:*');
  await redisClient.del('cache:analytics', ...siteListCacheKeys, ...sites.map((site) => `cache:site:${site.slug}`));

  console.log(`Seeded ${sites.length} sites, ${providers.length} providers, ${visitors.length} visitors, ${bookingSeeds.length} bookings, ${reviewSeeds.length} reviews, and ${completedBookings.length} Cassandra visit events.`);
  console.log('Demo visitor: aya@example.test / visitor123');
}

main()
  .catch((error) => {
    console.error('[seed]', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([closeMongo(), closeNeo4j(), closeRedis(), closeCassandra()]);
  });

