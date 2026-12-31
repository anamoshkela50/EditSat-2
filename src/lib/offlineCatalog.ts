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
  // Additional Popular Arab/Global Receivers, Chipsets, STBs, Smart TVs, SatFinders & Flash Dumps
  {
    id: 'dev_gx_6621_6628_3235',
    brand: 'GX / NationalChip',
    model: 'GX6621 / GX6622 / GX6628 / GX3235S',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'NationalChip GX6621 / GX6628 / GX3235S',
    system: 'Funcam / Nashare / GX Mini',
    supportedFormats: ['.bin', '.xml', '.sdx'],
    latestFirmware: 'GX Series 2026',
    releaseDate: '2026-12',
    changelog: 'دعم صوتيات متزامنة وملفات قنوات عربية حديثة بسرعة تنقل عالية.',
    secretMenuCode: 'Menu + 6666 | Info + 111 | F1 + 000',
    updateInstructions: 'اختر تحديث DB/User فقط عبر USB لتفادي ضياع السيرفر أو الريموت.',
  },
  {
    id: 'dev_sunplus_1507_2517',
    brand: 'Sunplus',
    model: 'SPHE1507G / 1507A / 2507D / 2517',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus SPHE1507 / 2507 / 2517',
    system: 'Vanilla / Forever / Apollo / Orca',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Sunplus 2026.12',
    releaseDate: '2026-12',
    changelog: 'دعم كامل للواي فاي الداخلي وH.265/HEVC وتحديثات القنوات الحديثة.',
    secretMenuCode: 'Menu + 6666 | Menu + 8888 | Menu + 1506',
    updateInstructions: 'تأكد من حجم الفلاشة (8MB/16MB) قبل تمرير السوفت عبر USB.',
  },
  {
    id: 'dev_montage_cs8001_8051',
    brand: 'Montage',
    model: 'M88CS8001 / CS8051 / CS6001 Mini HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Montage M88CS8001 / CS8051',
    system: 'Montage Mini HD / CCCam',
    supportedFormats: ['.bin', '.xml'],
    latestFirmware: 'Montage Stable 2026',
    releaseDate: '2026-11',
    changelog: 'خفة وسرعة في التنقل وتوافق مع ملفات نايل سات العربية.',
    secretMenuCode: 'Menu + 6666 | Menu + 7777 | 0000',
    updateInstructions: 'مرّر ملف القنوات فقط بصيغة .bin من فلاشة FAT32.',
  },
  {
    id: 'dev_ali_3510_3511_3606',
    brand: 'ALi',
    model: 'ALi 3510 / 3511 / 3516 / 3521 / 3606 HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'ALi M3510 / M3511 / M3516 / M3606',
    system: 'G-Share / Forever / CCCam',
    supportedFormats: ['.abs', '.bin', '.sdx'],
    latestFirmware: 'ALi HD 2026',
    releaseDate: '2026-11',
    changelog: 'استقرار قنوات HD وفتح BISS/Tandberg وملفات القنوات العربية.',
    secretMenuCode: 'F1 + 000 | F1 + 333 | 9339',
    updateInstructions: 'اختر UserDB فقط عند تمرير ملف القنوات لتفادي تغيير السوفت.',
  },
  {
    id: 'dev_salik_h_series',
    brand: 'Salik (سالك)',
    model: 'Salik H1 / H2 / H3 / H4 / H5 / H6 / H7 Mini',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'GX6605S / ALi 3511 / Sunplus',
    system: 'Forever / Funcam / Vanilla',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Salik H Series 2026',
    releaseDate: '2026-12',
    changelog: 'متوافق مع ملفات Qmax وSalik الحديثة ومرتب عربياً.',
    secretMenuCode: 'F1 + 000 | F1 + 111 | Menu + 6666',
    updateInstructions: 'طابق رقم الإصدار بدقة (H1..H7) قبل أي تحديث سوفت.',
  },
  {
    id: 'dev_astra_hd_mini',
    brand: 'Astra',
    model: 'Astra 9900 / 10300 / 10500 HD Mini / Super',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'GX6605S / Sunplus 1506 / ALi',
    system: 'Forever / Funcam / Nashare',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Astra HD 2026',
    releaseDate: '2026-11',
    changelog: 'دعم أحدث الترددات العربية وتحسين حساسية الإشارة.',
    secretMenuCode: 'Menu + 6666 | Menu + 8888 | F1 + 000',
    updateInstructions: 'استخدم فلاشة FAT32 واختر Database لتمرير القنوات فقط.',
  },
  {
    id: 'dev_truman_hd_premier',
    brand: 'Truman',
    model: 'Truman TopBox / Premier 1+ / TM 9090 / Mini HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'STi7111 / Sunplus / ALi HD',
    system: 'Spark / Enigma2 / Vanilla',
    supportedFormats: ['.bin', '.xml', '.sdx', 'lamedb'],
    latestFirmware: 'Truman HD Final',
    releaseDate: '2026-09',
    changelog: 'ثبات ممتاز على نايل سات وأوروبا ودعم BISS.',
    secretMenuCode: '9339 | Menu + 6666 | 1117',
    updateInstructions: 'موديلات TopBox/Premier تقبل ملفات القنوات على وضع Spark أو Enigma2.',
  },
  {
    id: 'dev_prifix_hd_8000',
    brand: 'Prifix',
    model: 'Prifix 8000 / 8400 / 9000 / H1 / Mini HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 1506 / GX6605S / ALi',
    system: 'Vanilla / Funcam / CCCam',
    supportedFormats: ['.bin', '.sdx'],
    latestFirmware: 'Prifix HD 2026',
    releaseDate: '2026-10',
    changelog: 'تحديث قوائم القنوات العربية وتحسين الصوت.',
    secretMenuCode: 'Menu + 6666 | Menu + 8888 | 9339',
    updateInstructions: 'احفظ نسخة احتياطية قبل التحديث عبر USB.',
  },
  {
    id: 'dev_humax_ir_series',
    brand: 'Humax',
    model: 'IR-Free / IR3000 / IR4000 / F1-Mini / VA-FOX',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Broadcom / STi / Conexant',
    system: 'Humax Official OS (Irdeto / FTA)',
    supportedFormats: ['.hdf', '.bin', '.xml'],
    latestFirmware: 'Humax Official',
    releaseDate: '2025-12',
    changelog: 'ثبات الإشارة ودعم الترددات الرسمية وIrdeto.',
    secretMenuCode: 'Menu → System → Info (أحمر + أخضر + أصفر + أزرق)',
    updateInstructions: 'الأجهزة الرسمية تقبل ملفات .hdf أو البحث الشبكي التلقائي.',
  },
  {
    id: 'dev_strong_srt_series',
    brand: 'Strong',
    model: 'SRT 4620 / 4922 / 4955 / 4960 / 4950 HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'ALi / STi / Sunplus',
    system: 'Strong Official / Patch / CCCam',
    supportedFormats: ['.bin', '.stb', '.sdx'],
    latestFirmware: 'Strong Archive / 2026',
    releaseDate: '2026-08',
    changelog: 'دعم BISS والباتش وملفات القنوات العربية القديمة والحديثة.',
    secretMenuCode: '8282 (فتح الشفرات) | 6969 (الباتش)',
    updateInstructions: 'ضع الملف على فلاشة FAT32 واختر Software/Channel Update.',
  },
  {
    id: 'dev_echolink_zen_open',
    brand: 'Echolink',
    model: 'Zen / Zen 4 / OpenVu / Atomo / Femto Pro',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'GX6605S / ALi / Hisilicon',
    system: 'Forever Pro / Apollo / Funcam',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Echolink 2026.12',
    releaseDate: '2026-12',
    changelog: 'تحسين سيرفر Forever ودعم Multistream وملفات القنوات الحديثة.',
    secretMenuCode: 'Menu + 6666 | F1 + 000 | F1 + 333',
    updateInstructions: 'التحديث يتم عبر USB أو التحديث الأونلاين من قائمة الشبكة.',
  },
  {
    id: 'dev_vision_clever_forever',
    brand: 'Vision',
    model: 'Vision Clever 4 / Forever Pro / Pocket / Edge',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'ALi / GX / Hisilicon',
    system: 'Forever / Funcam / Apollo',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Vision 2026',
    releaseDate: '2026-11',
    changelog: 'دعم صوتيات متزامنة وملفات قنوات عربية وأوروبية.',
    secretMenuCode: 'F1 + 000 | F1 + 111 | Menu + 6666',
    updateInstructions: 'طابق الموديل بدقة قبل التمرير عبر USB.',
  },
  {
    id: 'dev_istar_korea_series',
    brand: 'iStar',
    model: 'iStar X40000 / X50000 / A9900 / Zeus 4K',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon / ALi / Sunplus',
    system: 'Forever / Online IPTV',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'iStar 2026',
    releaseDate: '2026-11',
    changelog: 'تحسين IPTV وسرعة التنقل بين الأقمار.',
    secretMenuCode: 'F1 + 000 | Menu + 6666',
    updateInstructions: 'استخدم فلاشة FAT32 لتمرير التحديث أو ملف القنوات.',
  },
  {
    id: 'dev_royal_jak_drake_magic',
    brand: 'Royal / JAK / Drake / Magic',
    model: 'Royal 8000 / JAK NGR / Drake 7000 / Magic HD',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 1506 / 2507 / GX6605S / ALi',
    system: 'Vanilla / Forever / Funcam / Nashare',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'Match Chipset 2026',
    releaseDate: '2026-11',
    changelog: 'شائعة في السوق المصري — متوافقة مع ملفات Sunplus/GX المطابقة للمعالج.',
    secretMenuCode: 'Menu + 6666 | Menu + 8888 | Menu + 1506',
    updateInstructions: 'حدد نوع المعالج وحجم الفلاشة قبل اختيار ملف القنوات أو السوفت.',
  },
  {
    id: 'dev_panorama_matrix_hdbox',
    brand: 'Panorama / Matrix / HDBox',
    model: 'Panorama 999 / Matrix 999 / HDBox S1-S5',
    category: 'رسيفر ساتلايت',
    era: 'HD',
    chipset: 'Sunplus 1506TV / 1506G / GX6605S',
    system: 'Vanilla / Orca / CCCam',
    supportedFormats: ['.bin', '.sdx', '.xml'],
    latestFirmware: 'HD 2026',
    releaseDate: '2026-11',
    changelog: 'متوافق مع ملفات القنوات العربية المرتبة بالنايل سات والأقمار الأخرى.',
    secretMenuCode: 'Menu + 6666 | 1506 | 8888',
    updateInstructions: 'يفضّل أخذ نسخة احتياطية Dump من الفلاشة قبل التعديل.',
  },
  {
    id: 'dev_dreambox_one_two',
    brand: 'Dreambox',
    model: 'DM500 / DM800 / DM900 / DM920 / One / Two UHD',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Broadcom / Amlogic S922X',
    system: 'Enigma2 / DreamOS (OE2.5 / OE2.6)',
    supportedFormats: ['lamedb', '.tv', '.radio', '.xml'],
    latestFirmware: 'DreamOS / OpenATV 2026',
    releaseDate: '2026-12',
    changelog: 'دعم كامل لباقات Enigma2 وOSCam وMultistream.',
    secretMenuCode: 'Blue Panel → SoftCam / WebIF :8888',
    updateInstructions: 'ارفع lamedb والباقات عبر FTP إلى /etc/enigma2/.',
  },
  {
    id: 'dev_gigablue_amiko_mutant',
    brand: 'GigaBlue / Amiko / Mutant',
    model: 'GigaBlue UHD Trio / Amiko Viper / Mutant HD51',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'Hisilicon / Broadcom ARM',
    system: 'Enigma2 (OpenATV / OpenPLi / OpenHDF)',
    supportedFormats: ['lamedb', '.tv', '.radio', '.xml'],
    latestFirmware: 'OpenATV 7.5.1',
    releaseDate: '2026-12',
    changelog: 'دعم HDR وMultistream وسرعة تحديث أونلاين.',
    secretMenuCode: 'Plugins → SoftCam Panel',
    updateInstructions: 'استخدم FTP أو Online Flash مع حفظ الإعدادات.',
  },
  {
    id: 'dev_gtmedia_v8_uhd_nova',
    brand: 'GTMedia',
    model: 'V8 UHD / V8X / V8 Nova / V9 Prime / X8',
    category: 'رسيفر ساتلايت',
    era: '4K',
    chipset: 'ALi / Montage / Sunplus',
    system: 'GTMedia Mars / Official OS',
    supportedFormats: ['.bin', '.xml', '.sdx', '.chl'],
    latestFirmware: 'Mars / Official 2026',
    releaseDate: '2026-12',
    changelog: 'دعم PowerVU AutoRoll وBISS وملفات القنوات .bin/.xml.',
    secretMenuCode: 'Menu + 6666 (فتح قائمة التشفير والسيرفر)',
    updateInstructions: 'يمكن تصدير واستيراد قاعدة القنوات بصيغة .bin أو .sdx عبر USB.',
  },
  {
    id: 'dev_mecool_formuler_stb',
    brand: 'Mecool / Formuler',
    model: 'Mecool K5 / K6 / K7 / Formuler Z11 / S Turbo',
    category: 'سيت توب بوكس',
    era: '4K',
    chipset: 'Amlogic S905X3 / S905X4 / Hisilicon',
    system: 'Android TV + DVB-S2 / IPTV',
    supportedFormats: ['.xml', '.m3u', '.bin', '.sdx'],
    latestFirmware: 'Android TV 2026',
    releaseDate: '2026-12',
    changelog: 'يدعم تطبيقات IPTV وDVB-S2 معاً بدقة 4K.',
    secretMenuCode: 'DTV Settings → System Info / 0000',
    updateInstructions: 'استورد قوائم M3U أو ملفات القنوات XML عبر USB أو التطبيق المحلي.',
  },
  {
    id: 'dev_openbox_amiko_android',
    brand: 'Openbox / Amiko',
    model: 'Openbox AS4K / SX / S3 Mini / Amiko A5-A9',
    category: 'سيت توب بوكس',
    era: '4K',
    chipset: 'Hisilicon / Amlogic / ALi',
    system: 'Android TV / Spark / Enigma2',
    supportedFormats: ['.xml', '.bin', 'lamedb', '.m3u'],
    latestFirmware: '2026 Stable',
    releaseDate: '2026-10',
    changelog: 'مرونة كاملة في تشغيل الساتلايت وIPTV.',
    secretMenuCode: 'Menu + 9200 / SoftCam Manager',
    updateInstructions: 'التحديث متاح عبر USB أو OTA حسب الموديل.',
  },
  {
    id: 'dev_tv_tcl_hisense_sharp',
    brand: 'TCL / Hisense / Sharp / Toshiba',
    model: 'Smart TV Android / Google TV (رسيفر داخلي DVB-S2)',
    category: 'سمارت تي في',
    era: 'Smart',
    chipset: 'MediaTek / Realtek / Amlogic TV SoC',
    system: 'Android TV / Google TV / VIDAA',
    supportedFormats: ['.xml', '.sdx', '.db', '.bin'],
    latestFirmware: 'Google TV 2026',
    releaseDate: '2026-12',
    changelog: 'دعم ترتيب قنوات الستلايت الداخلي وتصدير/استيراد USB.',
    secretMenuCode: 'Settings → Channels → Satellite → Export/Import',
    updateInstructions: 'صدّر ملف القنوات لفلاشة FAT32 وعدّله على EditSat ثم أعد استيراده.',
  },
  {
    id: 'dev_tv_fresh_tornado_unionaire',
    brand: 'Fresh / Tornado / Unionaire / JAC TV',
    model: 'شاشات سمارت مصرية برسيفر داخلي HD / 4K',
    category: 'سمارت تي في',
    era: 'Smart',
    chipset: 'MStar / MediaTek / Realtek',
    system: 'Android TV / Linux Smart TV',
    supportedFormats: ['.bin', '.xml', '.sdx', '.chl'],
    latestFirmware: 'TV Built-in DVB 2026',
    releaseDate: '2026-11',
    changelog: 'يدعم ترتيب نايل سات العربي وتوحيد أرقام القنوات.',
    secretMenuCode: 'Menu → القنوات → تصدير قائمة القنوات إلى USB',
    updateInstructions: 'تأكد من حفظ ملف الشاشة الأصلي قبل إعادة الرفع.',
  },
  {
    id: 'dev_finder_satlink_ws',
    brand: 'SatLink',
    model: 'WS-6906 / WS-6916 / WS-6933 / WS-6960 / WS-6980',
    category: 'سات فيندر',
    era: 'HD',
    chipset: 'DVB-S / S2 Meter',
    system: 'SatLink Finder OS',
    supportedFormats: ['.bin', '.xml', '.sdx'],
    latestFirmware: 'SatLink DB 2026',
    releaseDate: '2026-10',
    changelog: 'تحديث قائمة الأقمار والترددات لسهولة توجيه الأطباق.',
    secretMenuCode: 'Menu → System → Upgrade',
    updateInstructions: 'ارفع ملف الأقمار والترددات بصيغة .bin/.xml عبر USB.',
  },
  {
    id: 'dev_finder_gtmedia_bt03_drhd',
    brand: 'GTMedia / Dr.HD / Deviser',
    model: 'V8 Finder BT03 / Dr.HD 1000S / Deviser S7000',
    category: 'سات فيندر',
    era: 'HD',
    chipset: 'DVB-S2X Spectrum Analyzer',
    system: 'Pro Meter OS',
    supportedFormats: ['.xml', '.bin'],
    latestFirmware: 'Pro Meter 2026',
    releaseDate: '2026-11',
    changelog: 'تحليل طيفي سريع وقياس BER/MER/SNR/dBuV.',
    secretMenuCode: 'Tools → System Update',
    updateInstructions: 'حدّث قائمة الترددات عبر USB أو تطبيق الهاتف (BT03).',
  },
  {
    id: 'dev_dump_winbond_gd_flash',
    brand: 'SPI Flash Dump',
    model: 'Winbond W25Q32 / W25Q64 / W25Q128 & GD25Q32/64',
    category: 'ملفات دامب وفلاش',
    era: 'HD',
    chipset: 'SPI Flash 2MB / 4MB / 8MB / 16MB',
    system: 'Full Raw Flash Backup',
    supportedFormats: ['.bin', '.abs'],
    latestFirmware: 'CH341A Recovery Reference',
    releaseDate: '2026-12',
    changelog: 'مرجع لإحياء الأجهزة الواقفة على لمبة حمراء أو ON أو Load.',
    secretMenuCode: 'مبرمجة CH341A أو لودر UART RS-232',
    updateInstructions: 'تأكد من سحب نسخة من الفلاشة القديمة أولاً ومطابقة رقم البوردة والمكثفات.',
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
