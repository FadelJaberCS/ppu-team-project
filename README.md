# بتير | منصة السياحة التراثية في فلسطين

نموذج أولي لمشروع قواعد البيانات غير العلائقية. يربط موقع **بتير** ملفات الزوار والحجوزات والتقييمات في MongoDB، والعلاقات في Neo4j، وأحداث الزيارات وملخصاتها في Cassandra، والجلسات والكاش في Redis.

> الصور الظاهرة للوجهات المختارة صور فوتوغرافية حقيقية منشورة على Wikimedia Commons. بقية الصور التي لم يخصص لها مصدر بعد تستخدم الرسم التوضيحي المحلي. أسماء الأماكن واقعية، لكن الحجوزات والأعداد والتقييمات بيانات مولّدة لعرض المشروع وليست إحصاءات رسمية.

## تشغيل المشروع

المتطلب المحلي هو Docker Desktop مع Docker Compose. يجهز Docker قواعد البيانات والخادم معًا.

```powershell
Copy-Item .env.example .env
docker compose up --build -d
docker compose exec app npm run seed
```

افتح [http://localhost:3000](http://localhost:3000). لعرض واجهات قواعد البيانات أثناء الشرح:

- MongoDB: `localhost:27017`
- Neo4j Browser: [http://localhost:7474](http://localhost:7474) — اسم الدخول `neo4j`، وكلمة المرور الافتراضية من `.env`
- Redis: `localhost:6379`
- Cassandra/CQL: `localhost:9042` — ينشئ التطبيق keyspace باسم `heritage_tourism` والجداول عند التشغيل.

يمكن مشاهدة سجل التطبيق بهذا الأمر:

```powershell
docker compose logs -f app
```

لإيقاف الخدمات مع الإبقاء على بيانات الحاويات:

```powershell
docker compose down
```

يضيف `npm run seed` بيانات تجريبية بطريقة upsert، فلا يمسح قواعد البيانات. حساب العرض:

```text
aya@example.test / visitor123
```

يمكن إنشاء حساب زائر من الواجهة. تُرسل طلبات الحجز إلى لوحة مقدم الخدمة للموافقة عليها أو إلغائها، ويُسجل اكتمال الزيارة بعد انتهاء موعد الخدمة.

## بنية النظام

```mermaid
flowchart LR
  Browser[واجهة عربية RTL] --> API[Express API]
  API --> Mongo[(MongoDB)]
  API --> Neo[(Neo4j)]
  API --> Redis[(Redis)]
  API --> Cas[(Cassandra)]
  Mongo -->|ملفات المواقع والحجوزات والتقييمات| API
  Neo -->|روابط القرب والتغطية والتشابه| API
  Redis -->|جلسات وكاش وترتيب مشاهدات اليوم| API
  Cas -->|أحداث الزيارة وملخصات المواقع الشهرية| API
```

| النظام | ما يخزنه | سبب الاختيار |
| --- | --- | --- |
| MongoDB | ملفات الزوار ومقدمو الخدمة والمواقع والحجوزات وسجل تغير حالتها والتقييمات | مستندات مستقلة تتغير معًا كثيرًا في واجهات الملف والحجز؛ يدعم فهارس مركبة وتجميعات `$lookup` و`$dateTrunc` و`$dateDiff`. |
| Neo4j | عقد المدن والمواقع والمرشدين والزوار، وروابط `IN_CITY` و`NEAR` و`COVERS` و`VISITED` | استعلامات العلاقات متعددة القفزات والتوصية بالزوار ذوي المسارات المتشابهة أبسط من وصل مستندات كثيرة يدويًا. |
| Cassandra | أحداث الزيارة المرتبة زمنيًا حسب الموقع والشهر، وملخص عدد الزيارات لكل موقع وشهر | كتابة أحداث متتابعة وقراءة سجل موقع لفترة محددة. تصميم الجدول يعكس مفتاح الاستعلام بدل محاولة تنفيذ join أو تجميع عام داخل قاعدة wide-column. |
| Redis | جلسات الدخول، كاش صفحات المواقع والقوائم، و`Sorted Set` لمشاهدات المواقع خلال اليوم | بيانات قصيرة العمر تحتاج قراءة سريعة؛ يمكن إعادة بنائها من MongoDB، لذلك لا يكون Redis مصدر الحقيقة. |

### نماذج البيانات وأنماط الوصول

**MongoDB**

- `visitors`: الاسم والبريد الفريد وملف الاهتمامات واللغات وتجزئة كلمة المرور.
- `providers`: مرشد أو بيت ضيافة، وصف وخدمات ولغات وبيانات الصور وقائمة المواقع التي يخدمها. العلاقات التي تحتاج traversal محفوظة كذلك في الرسم البياني.
- `sites`: اسم عربي/إنجليزي، المدينة والفئة والوصف والوسوم والإحداثيات وبيانات الصور.
- `bookings`: مراجع `visitorId` و`siteId` و`providerId` ونوع الخدمة والتواريخ والحالة و`statusHistory`.
- `reviews`: الزائر والموقع ومقدم الخدمة الاختياري والتقييم والنص والتاريخ.

أهم أنماط القراءة: التصفح حسب المدينة/الفئة، صفحة الموقع مع المراجعات، حجوزات زائر واحد، وتجميع الزيارات والتقييمات حسب الموقع والشهر واليوم. أهم الفهارس: بريد الزائر الفريد، (المدينة، الفئة) للمواقع، (الزائر، تاريخ الإنشاء) للحجوزات، (الموقع، الحالة، تاريخ البداية)، (الموقع، تاريخ المراجعة) للمراجعات، و(مقدم الخدمة، تاريخ المراجعة).

**Neo4j**

```text
(Site)-[:IN_CITY]->(City)
(Site)-[:NEAR]-(Site)
(Guide:Provider)-[:COVERS]->(Site)
(Guesthouse:Provider)-[:SERVES]->(Site)
(Visitor)-[:VISITED {bookingId, visitedAt}]->(Site)
```

أنشئ قيود الهوية في Neo4j Browser عند مناقشة تحسينات الإنتاج:

```cypher
CREATE CONSTRAINT site_slug IF NOT EXISTS FOR (s:Site) REQUIRE s.slug IS UNIQUE;
CREATE CONSTRAINT visitor_id IF NOT EXISTS FOR (v:Visitor) REQUIRE v.id IS UNIQUE;
CREATE CONSTRAINT guide_id IF NOT EXISTS FOR (g:Guide) REQUIRE g.id IS UNIQUE;
CREATE CONSTRAINT provider_id IF NOT EXISTS FOR (p:Provider) REQUIRE p.id IS UNIQUE;
```

**Cassandra**

- `visit_events_by_site_month`: مفتاح التقسيم `(site_slug, visit_month)` ثم ترتيب تنازلي حسب `visited_at`؛ يسترجع سجل زيارة موقع ضمن شهر دون مسح الجدول كله.
- `site_monthly_summary`: مفتاح التقسيم `month` ومعه `site_slug`؛ تحفظ فيه مجاميع كل شهر والملخص العام `all` الذي تستخدمه لوحة «الأكثر زيارة».
- مصدر الحجوزات المرجعي هو MongoDB. عند إكمال حجز، يسجل التطبيق حدثًا في Cassandra ويعيد بناء الملخص للشهر المتأثر وللملخص العام. بيانات العينة تتضمن أحداث الزيارات المكتملة.

```sql
SELECT booking_id, visited_at, event_type
FROM heritage_tourism.visit_events_by_site_month
WHERE site_slug = 'battir-terraces' AND visit_month = '2026-12'
LIMIT 8;

SELECT site_slug, visits
FROM heritage_tourism.site_monthly_summary
WHERE month = 'all';
```

**Redis**

- `heritage:sessions:<sid>`: جلسات Express مع مدة أسبوع.
- `cache:site:<slug>`: صفحة موقع مركبة لمدة 120 ثانية.
- `cache:sites:list:<city>:<category>:<search>`: نتائج الفهرس لمدة 90 ثانية.
- `cache:analytics`: لوحة المؤشرات لمدة 45 ثانية.
- `views:YYYY-MM-DD`: Sorted Set؛ `ZINCRBY` عند فتح الموقع و`ZREVRANGE` لإظهار الأكثر مشاهدة اليوم، مع انتهاء بعد 14 يومًا.

## أمثلة الاستعلامات التي ينفذها النموذج

**MongoDB — ترتيب المواقع المكتملة الزيارة وربط الاسم من مجموعة المواقع:**

```javascript
db.bookings.aggregate([
  { $match: { status: "completed" } },
  { $group: { _id: "$siteId", visits: { $sum: 1 } } },
  { $sort: { visits: -1 } },
  { $lookup: { from: "sites", localField: "_id", foreignField: "_id", as: "site" } },
  { $unwind: "$site" },
  { $project: { nameAr: "$site.nameAr", visits: 1 } }
])
```

وتستخدم لوحة البيانات pipeline إضافية للفترة الشهرية، واليوم الأكثر ازدحامًا، ومتوسط التقييم لكل موقع/مرشد، ومتوسط أيام الحجز المسبق.

**Neo4j — اقتراح المواقع التي زارها زوار بمسارات قريبة:**

```cypher
MATCH (me:Visitor {id: $visitorId})-[:VISITED]->(:Site)<-[:VISITED]-(similar:Visitor)
WHERE similar <> me
MATCH (similar)-[:VISITED]->(suggestion:Site)
WHERE NOT (me)-[:VISITED]->(suggestion)
RETURN suggestion.slug, suggestion.nameAr, count(DISTINCT similar) AS similarVisitors
ORDER BY similarVisitors DESC
LIMIT 5
```

**Redis — لوحة المشاهدات اليومية:**

```text
ZINCRBY views:YYYY-MM-DD 1 old-city-jerusalem
ZREVRANGE views:YYYY-MM-DD 0 5 WITHSCORES
```

**Cassandra — سجل الزيارات وملخص المواقع:** الاستعلام الأول يقرأ أحداث موقع ضمن partition الشهر، والثاني يقرأ ملخص المواقع لشهر واحد.

```sql
SELECT booking_id, visited_at, event_type
FROM heritage_tourism.visit_events_by_site_month
WHERE site_slug = 'battir-terraces' AND visit_month = '2026-12'
LIMIT 8;

SELECT site_slug, visits
FROM heritage_tourism.site_monthly_summary
WHERE month = 'all';
```

تجمع صفحة الموقع الواحدة تفاصيل MongoDB ومراجعاته مع روابط القرب من Neo4j، ومشاهدات اليوم من Redis، وملخص الزيارات الشهرية وأحدث أحداثها من Cassandra. لوحة التحليلات تقرأ ترتيب المواقع من ملخص Cassandra، بينما تجمع تقييمات المواقع والمرشدين ومتوسط مهلة الحجز من MongoDB.

## مسارات API الأساسية

| الطريقة والمسار | الوظيفة |
| --- | --- |
| `GET /api/sites?q=&category=` | قائمة المواقع والبحث والتصفية |
| `GET /api/health` | حالة MongoDB وNeo4j وRedis وCassandra |
| `GET /api/sites/:slug` | صفحة مدمجة للموقع والقرب والمرشدين والتقييمات والزيارات |
| `POST /api/auth/register` و`POST /api/auth/login` | إنشاء حساب وزيارة مع جلسة Redis وكلمة مرور مجزأة |
| `PATCH /api/auth/profile` | تحديث اهتمامات ولغات الزائر في MongoDB وإسقاطها إلى Neo4j |
| `POST /api/auth/logout` و`GET /api/auth/me` | إدارة الجلسة |
| `POST /api/bookings` | إنشاء طلب جولة أو إقامة بالحالة `requested` |
| `PATCH /api/bookings/:id/status` | انتقال حالة الحجز؛ إكماله يسجل `VISITED` في Neo4j، وحدث الزيارة وملخص الشهر في Cassandra |
| `GET /api/bookings/mine` | عرض حجوزات المستخدم وسجل الحالة |
| `POST /api/reviews` | إضافة تقييم نصي ومقياس من 1 إلى 5 |
| `GET /api/reviews/mine`, `PATCH /api/reviews/:id`, `DELETE /api/reviews/:id` | قراءة مراجعات المستخدم وتعديلها أو حذفها؛ الحذف يقتصر على صاحبها |
| `GET /api/analytics` | ترتيب الزيارات من Cassandra، ومجاميع التقييمات والحجوزات من MongoDB، ومشاهدات Redis |
| `GET /api/recommendations/:visitorId` | اقتراحات Neo4j للمستخدم المسجل نفسه |
| `PUT` و`DELETE /api/admin/graph/nearby` | إدارة علاقة القرب في Neo4j باستخدام ترويسة `x-admin-key` من `.env` |

تغطي عمليات النموذج الأساسية دورة CRUD عبر الأنظمة: إنشاء وقراءة وتحديث ملف الزائر والحجز والتقييم في MongoDB، وإنشاء/تعديل/قراءة/حذف علاقة القرب في Neo4j، وقراءة/كتابة/انتهاء/حذف مفاتيح الكاش وترتيب Redis. الحذف من المراجعات يقتصر على صاحب المراجعة، وتغيير بيانات شبكة المواقع محمي بمفتاح الإدارة المحلي.

## قرارات التصميم والمفاضلات

- **لماذا لا نستخدم MongoDB وحده؟** تخزين مصفوفات `nearby` و`guides` داخل كل موقع ممكن، لكن سؤال «من يغطي هذه المواقع؟» أو «من زار المواقع نفسها؟» سيحتاج تحديثات متكررة ووصلًا يدويًا. لذلك جعلنا Neo4j إسقاطًا للعلاقات ذات traversal.
- **لماذا لا نستخدم PostgreSQL للعلاقات والحجوزات؟** بديل علائقي قوي للحجوزات والمعاملات، لكنه يجعل استكشاف مسارات الزوار المتشابهة متعدد الوصلات. النموذج يوزع الأنماط على أربعة أنواع NoSQL، مع قبول عبء تشغيلها ومزامنتها.
- **الاتساق:** MongoDB هو المصدر المرجعي للحساب والحجز والتقييم. Neo4j وCassandra إسقاطان مشتقان من الحجز المكتمل؛ Redis كاش قصير العمر. عند إكمال زيارة، يحفظ الخادم حالة الحجز أولًا في MongoDB ثم يحدّث Neo4j وCassandra، ولا توجد معاملة موزعة. يعيد seed بناء الإسقاطات، ويعرض API علامتي `graphSynced` و`cassandraSynced`. للإنتاج، يوصى بـ Transactional Outbox مع عامل إعادة محاولة ومصالحة دورية.
- **تصميم Cassandra والتوسع:** مفتاحا التقسيم يطابقان قراءات الموقع/الشهر وملخص الشهر. الإعداد الأساسي يستخدم عامل نسخ `1` للتجربة. يتوفر إعداد اختياري بثلاث عقد وعامل نسخ `3` عبر compose.cassandra-cluster.yml، وقد شُغّل محليًا. عند نمو عدد المواقع، يمكن تقسيم ملخص الشهر إلى نطاقات جغرافية أو buckets لتجنب تركّز القراءة والكتابة في partition واحدة.
- **CAP/PACELC:** عند انقسام الشبكة، نفضّل إتاحة ملفات الكتالوج والحجز المرجعي من MongoDB على إيقاف كل القراءة بسبب Neo4j أو Cassandra؛ قد تتأخر روابط الشبكة وملخصات الزيارات حتى المصالحة. عند توفر الشبكة، نفضّل زمن استجابة منخفضًا عبر Redis والكاش، مع إبطالها بعد التحديث. الكتابة المرجعية للحجز تبقى في MongoDB.
- **التقسيم والتوسع:** تقسم الحجوزات على `visitorId` أو منطقة/مدينة بعد قياس التوزيع؛ فهرس الموقع يدعم تقارير المدينة. يمكن قراءة MongoDB من replicas للتحليلات، مع توجيه الكتابات إلى primary. Neo4j يبدأ بعقد وفهارس/قيود هوية، ثم يتوسع بالنسخ أو Fabric بحسب حجم الرسم البياني. Redis يستخدم TTL ويمكن تشغيله في وضع Sentinel أو Cluster عند تجاوز عقدة واحدة.
- **البديل المرفوض:** Elasticsearch لكل البحث النصي والمتجهات سيضيف خدمة وتشغيلًا ومزامنة لا يحتاجهما نموذج صغير. يستخدم النموذج فهرس متجهات Neo4j للبحث الدلالي المحدود، وتبقى MongoDB مصدر النصوص المرجعي.

## الملفات

```text
src/db/              اتصالات MongoDB وNeo4j وRedis وCassandra
src/routes/api.js    واجهات الحساب والحجز والتقييم والمواقع
src/services/        كاش، علاقات الرسم البياني، والتحليلات
src/seed.js          بيانات تجريبية قابلة للتكرار
public/              واجهة RTL والرسم التوضيحي المحلي
docker-compose.yml   تشغيل الخدمات الأربع محليًا
```

## مصادر الصور والتراخيص

الصور تُعرض مباشرة من Wikimedia Commons عبر صفحة `Special:FilePath`. أسماء أصحاب الصور وروابط المصدر والترخيص محفوظة أيضًا مع بيانات صورة الموقع في MongoDB. لم نغيّر ملفات الصور؛ تعرضها الواجهة داخل إطارات ذات قصّ مناسب.

| المكان | المصور / الناشر | الترخيص | المصدر |
| --- | --- | --- | --- |
| قرية بتير والمدرجات | Labour Palestine | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Village_of_Battir.jpg) |
| القدس القديمة | Itay Tyomkin | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Jerusalem_old_city_panorama.jpg) |
| كنيسة المهد | Stanislav Kozlovskiy | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Church_of_the_nativity_outside.jpg) |
| قصر هشام | Iyad Njoum | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hisham%27s_Palace_of_Jericho.jpg) |
| البلدة القديمة في نابلس | Mohammad Hijjawi | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Nablus_old_city_10.jpg) |
| سبسطية | Bukvoed | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sebastia-2-086.jpg) |

## تنبيه قبل العرض أو النشر

القيم الافتراضية في `.env.example` للتطوير المحلي فقط. غيّر كلمات المرور و`SESSION_SECRET` قبل مشاركة المشروع، واستخدم صورًا مرخصة/مصرحًا بها بدل الرسم التوضيحي. حسابات مقدمي الخدمة المضافة مخصصة للعرض المحلي. يلزم توفير حسابات فعلية وسياسات تشغيل مناسبة قبل النشر. لا تتضمن هذه النسخة دفعًا إلكترونيًا أو حجزًا حيًا متصلًا بتوافر الأماكن.

## شرائح العرض

ملف عرض المشروع بصيغة PDF موجود في [`output/pdf/بتير-عرض-السياحة-التراثية.pdf`](output/pdf/بتير-عرض-السياحة-التراثية.pdf). تحتوي الشريحة الأخيرة على موضع رابط المستودع. يلزم نشر المستودع وإضافة عنوانه الفعلي إلى الشريحة قبل التسليم.

## صفحة الحجز وكتالوج الخدمات

افتح [صفحة إنشاء حجز](http://localhost:3000/booking.html) أو اختر الخدمة من تفاصيل الموقع. لكل موقع مرشد متخصص وثلاثة بيوت ضيافة تجريبية إضافية. الصور المحلية لوادي القلط والخليل موثقة في صفحة مصادر الصور. أسماء مقدمي الخدمات المضافة وبياناتهم لأغراض العرض ولا تمثل عروضًا حقيقية.

لتحديث الكتالوج في قواعد بيانات قائمة بعد إعادة بناء التطبيق، نفّذ `docker compose exec app npm run update-catalog`. يحدّث هذا الأمر الصور ومقدمي الخدمات التجريبيين وروابطهم ويمسح كاش التطبيق.

## صفحات الخدمات ودورة الحجز

- [المرشدون](http://localhost:3000/guides.html) و[بيوت الضيافة](http://localhost:3000/guesthouses.html) يعرضان الخدمات المرتبطة بكل موقع.
- [التقييمات](http://localhost:3000/reviews.html) تعرض المراجعات وتتيح للزائر نشر تقييم.
- [إنشاء حجز](http://localhost:3000/booking.html) يفحص الموعد ويتيح اختيار الجولة أو الإقامة.
- [لوحة مقدم الخدمة](http://localhost:3000/provider.html) تعرض طلبات الحساب المرتبط بالمرشد أو بيت الضيافة. من دليل الخدمات افتح رابط لوحة مقدم الخدمة التجريبية لتعبئة بيانات دخوله. كلمة المرور التجريبية لجميع مقدمي الخدمة `provider123`.

يبدأ الحجز بحالة `requested` ثم يؤكده مقدم الخدمة أو يلغيه. يمكن للزائر إلغاء طلبه أو الحجز المؤكد. بعد انتهاء الخدمة يستطيع مقدمها تسجيل `completed`. تنتهي مهلة الطلب غير المؤكد عند بداية الموعد، وتنتهي مهلة الحجز المؤكد غير المكتمل بعد 24 ساعة من نهاية الخدمة. مدة الجولة الافتراضية ثلاث ساعات. تحفظ الحالات وتواريخها في MongoDB، وتُرسل الزيارات المكتملة إلى Neo4j وCassandra وتُحدّث مفاتيح Redis.

للتجربة بعد إعادة البناء شغّل `docker compose exec app npm run update-catalog` لإنشاء حسابات مقدمي الخدمة التجريبية في قاعدة البيانات القائمة. افتح جلسة متصفح أخرى لتجربة موافقة مقدم الخدمة أثناء بقاء جلسة الزائر مفتوحة.

## دليل العرض والتسليم

راجع [دليل التسليم وتوزيع العرض](docs/course-delivery.md) لربط متطلبات المساق بالوظائف والاستعلامات وخطوات العرض.

بعد تشغيل الخدمات وزرع البيانات يمكن عرض قراءة مدمجة من القواعد الأربع

```powershell
docker compose exec app node src/demo-overview.js battir-terraces
```

بعد بناء التطبيق حدّث كتالوج مقدمي الخدمة التجريبيين باستخدام `docker compose exec app npm run update-catalog`. رابط المستودع النهائي يحتاج عنوان مستودع منشور ليضاف إلى الشريحة الأخيرة.


## البحث الدلالي الاختياري

تتوفر صفحة /semantic.html للبحث في أوصاف المواقع والمراجعات. يحول النموذج النص إلى متجه من 18 مفهومًا عربيًا وإنجليزيًا باستخدام مفردات محلية محددة، ثم يرتب النتائج بتشابه جيب التمام عبر فهرس Neo4j للمتجهات. هذا نموذج تعليمي محدود بالمفردات، ولا يستخدم نموذج لغة مدربًا. تُزامن تعديلات المراجعات مع الفهرس بعد حفظها في MongoDB.

لإعادة بناء الفهرس من البيانات المرجعية

```powershell
docker compose exec app node src/rebuild-semantic.js
```

لعرض قراءة مدمجة من القواعد الأربع

```powershell
docker compose exec app node src/demo-overview.js battir-terraces
```


## Local multilingual search and data projections

The visual identity and four databases remain unchanged. The optional local
encoder generates multilingual embeddings in Docker. Neo4j stores the vector
index, Redis caches ranked results, MongoDB remains the catalog and booking
source of truth, and Cassandra stores visit events and summaries.

Start the full demonstration with:

```powershell
docker compose -f docker-compose.yml -f compose.cassandra-cluster.yml -f compose.semantic.yml up --build -d app
```

The first encoder build downloads the pinned
[paraphrase-multilingual-MiniLM-L12-v2 ONNX model](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2)
and Python dependencies. Queries are encoded locally. The index is rebuilt in
the background at startup and periodically to reconcile missed changes. Until
it is ready, or if the encoder is unavailable, search uses the existing
concept-vector fallback. The base Compose setup works without the encoder.

Completed bookings record pending projection jobs in MongoDB. Successful
Neo4j and Cassandra writes remove their respective jobs. The app retries
remaining jobs every 30 seconds. This is eventual consistency, and a failed
projection can temporarily lag behind the booking state.

Monitor refreshes data counts and highlights changes. The schema page shows
observed MongoDB fields and indexes and sampled Neo4j properties, with
declared Cassandra and Redis models. Observed fields are sampled, so rare
optional fields may not appear.

Run read-only integration checks against the running app:

```powershell
node --test tests/smoke.mjs
$env:EXPECT_MULTILINGUAL="1"
node --test tests/smoke.mjs
```

Set `BASE_URL` to test another local address. The first command permits the
concept fallback. The second requires the multilingual encoder to be ready.

## Optional two-worker deployment

The optional gateway distributes requests to two Node workers. Both workers
share the existing MongoDB, Neo4j, Redis and Cassandra services. Redis stores
shared sessions. Booking confirmation uses a short MongoDB lease per provider
to coordinate concurrent workers. The primary worker maintains projections
and the multilingual index.

```powershell
$env:BATTIR_ENCODER_URL="http://encoder:8090"
docker compose -f docker-compose.yml -f compose.cassandra-cluster.yml -f compose.semantic.yml -f compose.scale.yml up --build -d gateway
```

Open http://localhost:3081/ for the gateway or http://localhost:3000/ for the
original worker. This example expects the three-node Cassandra overlay. Set
`BATTIR_CASSANDRA_KEYSPACE=heritage_tourism` when using only the base Cassandra
service. The gateway and workers are optional.

## Native Redis vector search

Combine the overlays to run the full Battir demonstration:

```powershell
$env:BATTIR_ENCODER_URL="http://encoder:8090"
$env:BATTIR_REDIS_VECTOR_SEARCH="1"
docker compose -f docker-compose.yml -f compose.cassandra-cluster.yml -f compose.semantic.yml -f compose.scale.yml -f compose.redis-vector.yml up --build -d gateway
```

Redis 8 stores the multilingual vectors and serves cosine KNN queries. Neo4j
also retains the vector projection as a fallback. The Redis 8 overlay uses
a separate volume; the original Redis 7 volume remains intact. Switching
over resets cache entries and requires signing in again. MongoDB, Neo4j and
Cassandra volumes are reused.

Monitor includes provider actions for the signed-in provider and a bounded
feed of application data events. It records operation names and entity
references, without storing raw database commands or visitor details.
## Profile and catalog projection retries

Visitor profile changes carry a monotonically increasing revision. Neo4j
accepts only the latest revision, so a delayed retry cannot overwrite a
newer profile. MongoDB retains a pending flag for failed profile, city and
site projections. The primary worker retries pending projections every
30 seconds. Booking visit projections to Neo4j and Cassandra retain their
separate retry mechanism.

The integration check with a temporary visitor confirmed that a stale
profile revision does not overwrite the newer graph record. MongoDB remains
a single-node deployment in this project.
## Team file ownership

See [team allocation](docs/team/README.md).
