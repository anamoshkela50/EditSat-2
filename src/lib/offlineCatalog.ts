import type { Channel, DeviceEncyclopediaEntry } from '../types';

export interface OfflineChannelListCatalogItem {
  id: string;
  title: string;
  processor: string;
  brand: string;
  listType: 'عربي' | 'متحرك' | 'ثابت' | 'إنجليزي';
  satellites: string;
  format: string;
  updatedDate: string;
  notes: string;
}

export interface OfflineFirmwareCatalogItem {
  id: string;
  title: string;
  brand: string;
  processor: string;
  version: string;
  releaseDate: string;
  features: string[];
  notes: string;
}

const RAW_EXTRA_DEVICES: Array<Omit<DeviceEncyclopediaEntry, 'notes'>> = [
  {
    id: 'dev_senator_999_pro',
    brand: 'Senator',
    model: 'Senator 999 / S3030 / S4040 / Captain',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 2507 / 1506TV / 1506HV',
    system: 'Forever / Alpha / Apollo',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.28 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحسين استقرار السيرفر + تحديث مكتبة اليوتيوب + دعم ملفات قنوات داكي الحديثة.',
    secretMenuCode: 'Menu + 6666 أو Menu + 8888 أو F1 + 000',
    updateInstructions: 'ضع السوفت على فلاشة FAT32 ← التحديث ← ترقية USB ← اختر الملف ← انتظر حتى إعادة التشغيل.',
  },
  {
    id: 'dev_senator_hulk_prime',
    brand: 'Senator',
    model: 'Senator Hulk / Prime / Gold / Platinum',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Sunplus 2517 / 2507D / GX',
    system: 'Forever Pro / Apollo IPTV',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v2.94 (2026)',
    releaseDate: '2026-12',
    changelog: 'تسريع التنقل بين القنوات + تحسين الصوتيات + معالجة التهنيج.',
    secretMenuCode: 'Menu + 6666 | F1 + 333 (BISS)',
    updateInstructions: 'حدّث السوفت من القائمة أو عبر التحديث الأونلاين FTP بعد أخذ نسخة احتياطية.',
  },
  {
    id: 'dev_starsat_2000_extreme_2026',
    brand: 'StarSat',
    model: 'SR-2000HD Extreme / Hyper / T13 / T14',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'ALi 3516 / 3521 / GX',
    system: 'Forever SE / G-Share',
    supportedFormats: ['.bin', '.sdx', '.chl'],
    latestFirmware: 'v3.49 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحديث بروتوكول Forever + تحسين دعم PowerVU و Tandberg.',
    secretMenuCode: 'F1 + 000 (باتش) | F1 + 111 (وضع الاتصال) | F1 + 333 (BISS)',
    updateInstructions: 'مرّر ملف السوفت عبر USB وتأكد من مطابقة الموديل الكامل خلف الجهاز.',
  },
  {
    id: 'dev_starsat_x7_4k',
    brand: 'StarSat',
    model: 'SR-X7 / SR-X4 / SR-X2 4K / T15 Extreme',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon / ALi 2661 4K',
    system: 'Forever Pro 4K / Apollo',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.72 (2026)',
    releaseDate: '2026-12',
    changelog: 'دعم صوتيات متزامنة + استقرار قنوات 4K + تحديث SoftCam.',
    secretMenuCode: 'F1 + 000 | F1 + 666 (السيرفر)',
    updateInstructions: 'خذ نسخة قنوات أولاً ثم مرّر السوفت من USB دون فصل الكهرباء.',
  },
  {
    id: 'dev_tiger_t8_forever',
    brand: 'Tiger',
    model: 'Tiger T8 High Class V2 / V3 / Forever',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'GX6605S / 6621 / ALi',
    system: 'Forever / Funcam',
    supportedFormats: ['.bin', '.sdx'],
    latestFirmware: 'v4.12 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحسين باقات التشفير ورفع كفاءة الإشارة على الترددات الضعيفة.',
    secretMenuCode: 'F1 + 000 | F1 + 333 (BISS) | F1 + 111',
    updateInstructions: 'فك الضغط قبل وضع السوفت على فلاشة FAT32 ثم التحديث عبر USB.',
  },
  {
    id: 'dev_tiger_one_million',
    brand: 'Tiger',
    model: 'Tiger One Million V1 / V2 / V4 / Premium',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon 3798 / ALi 2661',
    system: 'Forever / Apollo',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.85 (2026)',
    releaseDate: '2026-12',
    changelog: 'ترقية نظام التشغيل الداخلي + سرعة فتح القنوات المشفرة.',
    secretMenuCode: 'F1 + 000 | F1 + 777',
    updateInstructions: 'يُنصح بضبط مصنع بعد السوفت الكبير ثم إعادة ملف القنوات.',
  },
  {
    id: 'dev_icone_iron_pro',
    brand: 'Icone',
    model: 'Icone Iron / Iron Pro / Wegoo / Vogue',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon 3798MV200',
    system: 'Android + Orca',
    supportedFormats: ['.xml', '.bin', 'lamedb', '.tv'],
    latestFirmware: 'v1.9.98 (2026)',
    releaseDate: '2026-12',
    changelog: 'تحسين سيرفر Orca + تحديث تطبيقات النظام ودعم ملفات Enigma2.',
    secretMenuCode: 'Menu → System → Orca Settings (0000)',
    updateInstructions: 'يتم التحديث مباشرة عبر الإنترنت من قائمة Upgrade أو عبر فلاشة USB.',
  },
  {
    id: 'dev_qmax_999_h_series',
    brand: 'Qmax',
    model: 'Qmax MST-999 H1 / H2 / H3 / H4 / H7 / H8',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'GX6605S / ALi 3511 / 3516',
    system: 'Forever / Vanilla / Nashare',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v2.90 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحسين فتح الشفرات ودعم ملفات قنوات GX الحديثة.',
    secretMenuCode: 'F1 + 000 | F1 + 111 | Menu + 6666',
    updateInstructions: 'استخدم سوفت مطابقاً لرقم الفيرجن (H2 / H4 / H7 / H8) بدقة.',
  },
  {
    id: 'dev_nova_i_air_max',
    brand: 'Nova',
    model: 'Nova I-Air / I-Max / Pro / Plus / X1',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 2507 / 1506TV',
    system: 'Nova / Orca / Forever',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.18 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحسين الواجهة العربية + تحديث قائمة الترددات واليوتيوب.',
    secretMenuCode: 'Menu + 6666 | Menu + 1506',
    updateInstructions: 'التحديث يتم من قائمة USB Upgrade مع عدم فصل الجهاز أثناء الكتابة.',
  },
  {
    id: 'dev_geant_mamo_ott',
    brand: 'Geant',
    model: 'Geant 2500 Hybrid / Mamo / RS8 / OTT 750',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'GX6605S / ALi 3516 / Hisilicon',
    system: 'Forever / Funcam / Apollo',
    supportedFormats: ['.bin', '.sdx'],
    latestFirmware: 'v3.40 (2026)',
    releaseDate: '2026-12',
    changelog: 'تحسين ثبات القنوات + تحديث ملفات التشفير الحديثة.',
    secretMenuCode: 'F1 + 000 | F1 + 111 | F1 + 333',
    updateInstructions: 'مرّر ملف السوفت عبر USB بعد فك الضغط على فلاشة نظيفة.',
  },
  {
    id: 'dev_mediastar_phoenix',
    brand: 'MediaStar',
    model: 'MS-Diamond / MS-Phoenix / MS-Mini 1000-4030',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'GX / ALi / Hisilicon',
    system: 'Forever / Funcam',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.62 (2026)',
    releaseDate: '2026-12',
    changelog: 'تحديث Forever الجديد + تحسين سرعة الإقلاع ودعم Audio Delay.',
    secretMenuCode: 'F1 + 000 | F1 + 333 | F1 + 666',
    updateInstructions: 'تأكد من مطابقة الموديل على الملصق السفلي ثم مرّر عبر USB.',
  },
  {
    id: 'dev_redline_ts_golden',
    brand: 'Redline',
    model: 'Redline TS4000 / TS3000 / Golden / M220',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus / Montage / GX',
    system: 'RedShare / RedIPTV / CCCam',
    supportedFormats: ['.bin', '.xml', '.sdx'],
    latestFirmware: 'v2.45 (2026)',
    releaseDate: '2026-10',
    changelog: 'تحسين القنوات الصوتية ودعم الترددات الجديدة.',
    secretMenuCode: 'Menu + 6969 | Menu + 6666',
    updateInstructions: 'التحديث عبر USB من قائمة الإعدادات ← ترقية البرنامج.',
  },
  {
    id: 'dev_spider_t888_s900',
    brand: 'Spider',
    model: 'Spider T888 Ultra / Forever / S900 / V888',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 2507 / 1506 / GX',
    system: 'Forever / Nashare / Spider IPTV',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'v3.10 (2026)',
    releaseDate: '2026-11',
    changelog: 'تحديث خوادم IPTV + تحسين ملفات القنوات العربية.',
    secretMenuCode: 'Menu + 6666 | Menu + 8888',
    updateInstructions: 'مرّر السوفت بصيغة .bin من فلاشة FAT32.',
  },
  {
    id: 'dev_sunplus_daki_generic',
    brand: 'Sunplus / Daki',
    model: '1506TV / 1506HV / 1506G / 1506F / 1507G / 2507L',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus SPHE1506 / 2507',
    system: 'Daki / Vanilla / Nashare / CCCam',
    supportedFormats: ['.bin', '.abs', '.sdx'],
    latestFirmware: 'Daki 2026.12',
    releaseDate: '2026-12',
    changelog: 'دعم أحدث ملفات القنوات العربية والمنوعة + ثبات السيرفرات.',
    secretMenuCode: 'Menu + 1506 | Menu + 6666 | Menu + 8888',
    updateInstructions: 'طابق حجم الفلاشة (4MB أو 8MB) ونوع الواي فاي (5370 أو 7601) قبل التحويل.',
  },
  {
    id: 'dev_gx6605s_generic',
    brand: 'GX / NationalChip',
    model: 'GX6605S / GX6605H / GX6621 (4MB / 8MB)',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'NationalChip GX6605S',
    system: 'Funcam / Nashare / Vanilla / CCCam',
    supportedFormats: ['.bin', '.xml', '.sdx'],
    latestFirmware: 'GX 2026.12',
    releaseDate: '2026-12',
    changelog: 'دعم PowerVU AutoRoll + Tandberg + ترتيب قنوات عربي.',
    secretMenuCode: 'Menu + 6666 | Info + 111 | F1 + 000',
    updateInstructions: 'تأكد من حجم الفلاشة ونوع الواي فاي والريموت لتجنب التوقف على اللوجو.',
  },
  {
    id: 'dev_ali_legacy_sd',
    brand: 'ALi',
    model: 'ALi 3329C / 3329B / 3329E (أجهزة قديمة SD)',
    category: 'رسيفر ساتلايت',
    era: 'SD',
    chipset: 'ALi M3329',
    system: 'Classic SD / BISS',
    supportedFormats: ['.abs', '.bin', '.udf'],
    latestFirmware: 'Archive SD Stable',
    releaseDate: '2025-12',
    changelog: 'ثبات كامل لتمرير ملفات قنوات نايل سات SD عبر اللودر.',
    secretMenuCode: '9339 | 2020 | Menu + 1111',
    updateInstructions: 'يُمرّر عبر كابل RS232 باستخدام لودر AliUpgrade مع اختيار UserDB للقنوات فقط.',
  },
  {
    id: 'dev_vu_plus_4k',
    brand: 'Vu+',
    model: 'Vu+ Zero 4K / Uno 4K SE / Solo 4K / Duo 4K',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Broadcom ARM 4K',
    system: 'Enigma2 (OpenATV / OpenPLI / BlackHole)',
    supportedFormats: ['lamedb', '.tv', '.radio', '.xml'],
    latestFirmware: 'OpenATV 7.5.1 / OpenPLI 9.1',
    releaseDate: '2026-12',
    changelog: 'تحديث Python 3 + دعم OSCam / NCam الحديث + ثبات 4K HDR.',
    secretMenuCode: 'Blue Panel → SoftCam Panel | http://IP:8888',
    updateInstructions: 'انسخ ملفات القنوات داخل /etc/enigma2/ ثم نفذ Reload Settings.',
  },
  {
    id: 'dev_zgemma_octagon',
    brand: 'Zgemma / Octagon',
    model: 'Zgemma H7S / H9S / Octagon SF8008 4K',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon HI3798MV200',
    system: 'Enigma2 MultiBoot (OpenATV / OpenViX / Pure2)',
    supportedFormats: ['lamedb', '.tv', '.radio', '.xml'],
    latestFirmware: 'OpenATV 7.5.1 (2026)',
    releaseDate: '2026-12',
    changelog: 'دعم Multistream + T2-MI + قنوات نايل سات وأوروبا بدقة عالية.',
    secretMenuCode: 'Plugins → SoftCam | Menu → Standby → Multiboot',
    updateInstructions: 'يدعم تحديث الصورة مباشرة Online Flash مع الاحتفاظ بالإعدادات.',
  },
];

export const EXTRA_DEVICES_CATALOG: DeviceEncyclopediaEntry[] = RAW_EXTRA_DEVICES.map((d) => ({
  ...d,
  notes: d.changelog || 'يدعم التحديث عبر USB أو القنوات المحدثة.',
}));

export const BUILTIN_CHANNEL_LISTS_CATALOG: OfflineChannelListCatalogItem[] = [
  { id: 'cl_sp_daki_ar_nile', title: 'ملف قنوات صن بلاس داكي عربي — نايل سات', processor: 'Sunplus 1506 / 2507', brand: 'Sunplus / Daki', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.bin / .db', updatedDate: '2026-12', notes: 'مرتب: دينية ← أخبار ← أطفال ← عامة ← مسلسلات ← أفلام ← رياضة.' },
  { id: 'cl_sp_daki_moving', title: 'ملف قنوات صن بلاس داكي عربي متحرك (35 قمر)', processor: 'Daki / داكي', brand: 'Sunplus / Daki', listType: 'متحرك', satellites: 'نايل سات حتى يامال 90°E', format: '.bin', updatedDate: '2026-12', notes: 'يشمل نايل سات، بدر، سهيل، هوت بيرد، أسترا، ياه سات، تركسات، أموس.' },
  { id: 'cl_sp_1506tv_ar', title: 'ملف قنوات Sunplus 1506TV / 1506G / 1506F عربي', processor: 'Sunplus 1506 / 2507', brand: 'Sunplus', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.bin', updatedDate: '2026-12', notes: 'يدعم أجهزة 4 ميجا و8 ميجا بدون تهنيج.' },
  { id: 'cl_sp_2507_ar', title: 'ملف قنوات Sunplus 2507L / 2517 عربي حديث', processor: 'Sunplus 1506 / 2507', brand: 'Nova / Senator / Spider', listType: 'عربي', satellites: 'نايل سات + بدر + هوت بيرد', format: '.bin / .sdx', updatedDate: '2026-12', notes: 'معرب بالكامل مع فصل القنوات الدينية والأطفال والرياضة.' },
  { id: 'cl_gx6605s_nile_ar', title: 'ملف قنوات GX6605S عربي — نايل سات', processor: 'GX 6605S', brand: 'GX / NationalChip', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.bin / .xml', updatedDate: '2026-12', notes: 'مناسب لأجهزة Qmax و Astra و Tiger و Redline بمعالج GX.' },
  { id: 'cl_gx6605s_moving', title: 'ملف قنوات GX6605S متحرك — 25 قمر', processor: 'GX 6605S', brand: 'GX / NationalChip', listType: 'متحرك', satellites: '30°W حتى 70.5°E', format: '.bin', updatedDate: '2026-12', notes: 'ترددات نشطة فقط مع ترتيب قياسي لكل قمر.' },
  { id: 'cl_senator_999_ar', title: 'ملف قنوات سيناتور 999 / S3030 / S4040 عربي', processor: 'Starsat / Tiger / Nova', brand: 'Senator', listType: 'عربي', satellites: 'نايل سات + عرب سات', format: '.sdx / .bin', updatedDate: '2026-12', notes: 'متوافق مع أجهزة سيناتور وسيناتور كابتن.' },
  { id: 'cl_senator_moving', title: 'ملف قنوات سيناتور متحرك (عربي وإنجليزي)', processor: 'Starsat / Tiger / Nova', brand: 'Senator', listType: 'متحرك', satellites: '30+ قمر', format: '.sdx', updatedDate: '2026-12', notes: 'يحتوي على القنوات الرياضية العالمية والعربية.' },
  { id: 'cl_starsat_forever_ar', title: 'ملف قنوات StarSat Forever عربي — نايل سات', processor: 'Starsat / Tiger / Nova', brand: 'StarSat', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.sdx / .chl', updatedDate: '2026-12', notes: 'يدعم 2000 Hyper / Extreme / T13 / T14 / X7.' },
  { id: 'cl_starsat_moving', title: 'ملف قنوات StarSat متحرك 40 قمر', processor: 'Starsat / Tiger / Nova', brand: 'StarSat', listType: 'متحرك', satellites: '30°W حتى 90°E', format: '.sdx', updatedDate: '2026-12', notes: 'مرتب بالباقات والقنوات الرياضية.' },
  { id: 'cl_tiger_t8_ar', title: 'ملف قنوات Tiger T8 / One Million عربي', processor: 'Starsat / Tiger / Nova', brand: 'Tiger', listType: 'عربي', satellites: 'نايل سات + بدر + هوت بيرد', format: '.sdx / .bin', updatedDate: '2026-12', notes: 'متوافق مع T8 High Class و V2/V3.' },
  { id: 'cl_qmax_h_ar', title: 'ملف قنوات Qmax 999 H1-H8 عربي', processor: 'GX 6605S', brand: 'Qmax', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.bin / .sdx', updatedDate: '2026-12', notes: 'ترتيب عائلي جاهز مع القنوات المصرية والخليجية.' },
  { id: 'cl_ali_3516_ar', title: 'ملف قنوات ALi 3510 / 3511 / 3516 / 3521 عربي', processor: 'ALi', brand: 'ALi', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.abs / .bin', updatedDate: '2026-11', notes: 'مخصص لمعالجات ALi HD الكلاسيكية والحديثة.' },
  { id: 'cl_ali_sd_legacy', title: 'ملف قنوات أجهزة ALi SD القديمة (ترومان / بريفيكس / ساليك)', processor: 'ALi', brand: 'ALi SD', listType: 'عربي', satellites: 'نايل سات 7°W (SD)', format: '.abs / .udf', updatedDate: '2026-11', notes: 'قنوات SD فقط متوافقة مع أجهزة الجيل القديم.' },
  { id: 'cl_montage_ar', title: 'ملف قنوات معالج Montage عربي — نايل سات', processor: 'Montage', brand: 'Montage', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.bin', updatedDate: '2026-11', notes: 'خفيف وسريع لأجهزة المونتاج الصغيرة.' },
  { id: 'cl_enigma2_moving', title: 'ملف قنوات Enigma2 (lamedb + Bouquets) متحرك', processor: 'Enigma2', brand: 'Vu+ / Zgemma / Octagon / Dreambox', listType: 'متحرك', satellites: '30°W حتى 75°E', format: 'lamedb / .tv', updatedDate: '2026-12', notes: 'مقسم لبوكيهات جاهزة مع أحدث ترددات Multistream.' },
  { id: 'cl_enigma2_ar_nile', title: 'ملف قنوات Enigma2 عربي — نايل سات وبدر', processor: 'Enigma2', brand: 'Vu+ / Zgemma / Octagon', listType: 'عربي', satellites: '7°W + 26°E + 13°E', format: 'lamedb / .tv', updatedDate: '2026-12', notes: 'جاهز للرفع عبر برنامج EditSat أو FTP.' },
  { id: 'cl_samsung_tv_ar', title: 'ملف قنوات شاشة Samsung Smart TV عربي (رسيفر داخلي)', processor: 'الكل', brand: 'Samsung', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.scm / .xml', updatedDate: '2026-12', notes: 'فورمة موحدة مناسبة لريموت شاشات سامسونج.' },
  { id: 'cl_lg_tv_ar', title: 'ملف قنوات شاشة LG webOS عربي (رسيفر داخلي)', processor: 'الكل', brand: 'LG', listType: 'عربي', satellites: 'نايل سات 7°W', format: '.tll / .xml', updatedDate: '2026-12', notes: 'متوافق مع شاشات LG UHD / NanoCell / OLED.' },
  { id: 'cl_sony_tv_ar', title: 'ملف قنوات شاشة Sony BRAVIA عربي (sdb.xml)', processor: 'الكل', brand: 'Sony', listType: 'عربي', satellites: 'نايل سات 7°W', format: 'sdb.xml', updatedDate: '2026-12', notes: 'يمكن رفعه وترتيبه وتصديره مباشرة من EditSat.' },
  { id: 'cl_fixed_4sats_ar', title: 'ملف ثابت 4 أقمار (نايل سات + بدر + هوت بيرد + أسترا)', processor: 'الكل', brand: 'متعدد', listType: 'ثابت', satellites: '7°W / 26°E / 13°E / 19.2°E', format: '.xml / .sdx / .bin', updatedDate: '2026-12', notes: 'أفضل تركيبة دايزك ثابتة للمنازل.' },
  { id: 'cl_en_sports_euro', title: 'ملف قنوات أوروبي رياضي (إنجليزي)', processor: 'الكل', brand: 'متعدد', listType: 'إنجليزي', satellites: '13°E + 19.2°E + 28.2°E + 39°E + 42°E', format: '.sdx / .xml', updatedDate: '2026-12', notes: 'القنوات الرياضية والترفيهية الأوروبية بأسمائها الأصلية.' },
];

export const BUILTIN_FIRMWARE_CATALOG: OfflineFirmwareCatalogItem[] = EXTRA_DEVICES_CATALOG.filter((d) => d.latestFirmware).map((d) => ({
  id: `fw_${d.id}`,
  title: `${d.brand} ${d.model} — ${d.latestFirmware}`,
  brand: d.brand,
  processor: d.chipset || d.category,
  version: d.latestFirmware || '',
  releaseDate: d.releaseDate || '2026-12',
  features: [
    d.changelog || 'تحسين الأداء العام والاستقرار.',
    d.secretMenuCode ? `كود القائمة السرية: ${d.secretMenuCode}` : 'يدعم تحديث القنوات عبر USB.',
  ],
  notes: d.updateInstructions || '',
}));

// ============================================================================
// Master Reference Channel Order (pin a file so every other file snaps to it)
// ============================================================================

export const LS_MASTER_REF_KEY = 'editsat_master_ref_order_v1';

export interface MasterRefOrder {
  fileName: string;
  savedAt: string;
  names: string[]; // normalized lowercase channel names in exact reference order
  count: number;
}

export function normalizeChannelOrderKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\b(fhd|uhd|4k|hd|sd|tv)\b/gi, '')
    .replace(/[^a-z0-9\u0621-\u064A]+/g, '')
    .trim();
}

export function saveMasterReference(channels: Channel[], fileName: string): MasterRefOrder {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const ch of channels) {
    const key = normalizeChannelOrderKey(ch.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(key);
  }
  const ref: MasterRefOrder = {
    fileName: fileName || 'ملف مرجعي',
    savedAt: new Date().toISOString(),
    names,
    count: names.length,
  };
  try {
    localStorage.setItem(LS_MASTER_REF_KEY, JSON.stringify(ref));
  } catch {
    // ignore storage quota errors
  }
  return ref;
}

export function loadMasterReference(): MasterRefOrder | null {
  try {
    const raw = localStorage.getItem(LS_MASTER_REF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MasterRefOrder;
    if (!Array.isArray(parsed.names) || parsed.names.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearMasterReference(): void {
  try {
    localStorage.removeItem(LS_MASTER_REF_KEY);
  } catch {
    // ignore
  }
}

/**
 * Sorts channels to match the pinned Master Reference Order per satellite (or globally).
 * Preserves each channel's exact original name/language; unmatched channels stay at the end in original order.
 */
export function applyMasterReferenceOrder(
  channels: Channel[],
  ref: MasterRefOrder,
  targetSatId: string
): Channel[] {
  const rankMap = new Map<string, number>();
  ref.names.forEach((n, idx) => rankMap.set(n, idx));

  const sortSlice = (list: Channel[]): Channel[] => {
    return list
      .map((ch, idx) => {
        const key = normalizeChannelOrderKey(ch.name);
        const origKey = ch.originalName ? normalizeChannelOrderKey(ch.originalName) : '';
        const rank = rankMap.get(key) ?? rankMap.get(origKey) ?? Number.MAX_SAFE_INTEGER;
        return { ch, idx, rank };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
      .map((item) => item.ch);
  };

  if (targetSatId === 'all') {
    // Group by satellite while preserving satellite order, sorting channels inside each satellite
    const satOrder: string[] = [];
    const bySat = new Map<string, Channel[]>();
    for (const ch of channels) {
      if (!bySat.has(ch.satelliteId)) {
        satOrder.push(ch.satelliteId);
        bySat.set(ch.satelliteId, []);
      }
      bySat.get(ch.satelliteId)!.push(ch);
    }
    const merged: Channel[] = [];
    for (const sid of satOrder) {
      merged.push(...sortSlice(bySat.get(sid)!));
    }
    return merged.map((c, i) => ({ ...c, order: i + 1 }));
  }

  const targetList = channels.filter((c) => c.satelliteId === targetSatId);
  const sortedTarget = sortSlice(targetList);
  let cursor = 0;
  return channels
    .map((c) => (c.satelliteId === targetSatId ? sortedTarget[cursor++] : c))
    .map((c, i) => ({ ...c, order: i + 1 }));
}
