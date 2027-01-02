export type ReceiverProfileId =
  | 'auto'
  | 'sunplus'
  | 'gx'
  | 'daki'
  | 'ali'
  | 'montage'
  | 'starsat'
  | 'enigma2'
  | 'samsung_tv'
  | 'lg_tv'
  | 'sony_tv'
  | 'generic';

export type EncodingOption =
  | 'auto'
  | 'windows-1256'
  | 'iso-8859-6'
  | 'utf-8'
  | 'utf-16le'
  | 'utf-16be';

export type ChannelType = 'tv' | 'radio';
export type ChannelQuality = 'HD' | 'SD' | 'UHD' | '4K';
export type Polarization = 'H' | 'V' | 'L' | 'R';

export type ArabizeDialect = 'egyptian' | 'msa';

export type LinkStatus = 'verified_direct' | 'search_portal' | 'no_link';

export type AppTab =
  | 'editor'
  | 'satellites'
  | 'devices'
  | 'firmware'
  | 'arabize'
  | 'sorting'
  | 'merge'
  | 'converter'
  | 'transfer'
  | 'duplicates'
  | 'codes'
  | 'ai'
  | 'history'
  | 'owner';

export interface Satellite {
  id: string;
  name: string;
  position: string; // e.g. "7.0°W", "26.0°E"
  byteOffset?: number;
}

export interface Channel {
  id: string;
  order: number;
  name: string;
  originalName?: string;
  satelliteId: string;
  satelliteName: string;
  frequency: number;
  symbolRate: number;
  polar: Polarization;
  type: ChannelType;
  quality: ChannelQuality;
  category: string;
  provider: string; // Defaults to developer name ("Esmail Galhoum")
  favorite: boolean;
  locked: boolean;
  scrambled: boolean;
  sid?: string;
  vpid?: string;
  apid?: string;
  byteOffset?: number;
  recordLength?: number;
  rawNameMaxBytes?: number;
  sourceEncoding?: EncodingOption;
  sourceOrder?: number;
  rawRecordRef?: string;
  isDeveloperChannel?: boolean;
}

export interface RawJsonChannelArrayMeta {
  rootIdx: number;
  path: string[];
  key: string;
  nameKey: string;
  orderKey?: string;
  favKey?: string;
  lockKey?: string;
  scramKey?: string;
  satKey?: string;
  freqKey?: string;
  srKey?: string;
  polKey?: string;
  isRadio?: boolean;
}

export interface RawStructuredJsonMeta {
  roots: unknown[];
  prefixBytes?: Uint8Array;
  encoding: Exclude<EncodingOption, 'auto'>;
  hadBom: boolean;
  isNdjson: boolean;
  prettyPrint: boolean;
  chArrays: RawJsonChannelArrayMeta[];
  isStandaloneStream?: boolean;
}

export interface ParsedDataset {
  fileName: string;
  fileExtension: string;
  archiveSourceName?: string;
  profileUsed: ReceiverProfileId;
  detectedFormat: string;
  encodingUsed: EncodingOption;
  satellites: Satellite[];
  channels: Channel[];
  warnings: string[];
  rawBytes?: Uint8Array;
  originalText?: string;
  rawJsonMeta?: RawStructuredJsonMeta;
  binaryRecordStride?: number;
  binaryNameOffset?: number;
  binaryNameMaxLen?: number;
  encryptedOrUnreadable?: boolean;
}

export interface EncodingPreviewItem {
  encoding: EncodingOption;
  label: string;
  sampleNames: string[];
  arabicCount: number;
  totalFound: number;
  readabilityScore: number;
}

export interface CustomLinkItem {
  id: string;
  title: string;
  url: string;
  description?: string;
}

export interface NavLabels {
  editor: string;
  satellites: string;
  devices: string;
  firmware: string;
  arabize: string;
  sorting: string;
  merge: string;
  converter: string;
  transfer: string;
  duplicates: string;
  codes: string;
  ai: string;
  history: string;
  owner: string;
  // Backward compat optional keys
  channels?: string;
  frequencies?: string;
  channellists?: string;
  import?: string;
  biss?: string;
}

export interface AppConfig {
  appName: string;
  appSubtitle: string;
  developerName: string;
  developerChannelName: string;
  autoAddDevChannel: boolean;
  announcement: string;
  showAnnouncement: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  loginTitle: string;
  loginRequestText: string;
  contactFooterText: string;
  whatsappLink: string;
  telegramLink: string;
  lightPrimary: string;
  lightAccent: string;
  lightDanger: string;
  lightCanvas: string;
  darkPrimary: string;
  darkAccent: string;
  darkDanger: string;
  darkCanvas: string;
  defaultTheme: 'light' | 'dark';
  defaultViewMode: 'cards' | 'table';
  cardsDensity: 'comfortable' | 'compact';
  showSatellitesTab: boolean;
  showImportTab: boolean;
  showFirmwareTab: boolean;
  showBissTab: boolean;
  showAiChatBubble?: boolean;
  enableArabize: boolean;
  enableExportAll: boolean;
  navLabels: NavLabels;
  mobileNavOrder?: AppTab[];
  navOrder?: AppTab[];
  customLinks: CustomLinkItem[];
}

export interface AccessCodeRecord {
  codeHash: string;
  plainCode?: string;
  mask: string;
  label: string;
  active: boolean;
  expiresAt: string | null;
  deviceId: string;
  deviceFingerprint?: string;
  deviceLabel?: string;
  passkeyCredId?: string;
  passkeyLabel?: string;
  boundIp?: string;
  lastIp?: string;
  receiverType?: string;
  durationDays?: number | null;
  renewCount?: number;
  lastRenewedAt?: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  createdBy: string;
}

export type SearchSourceType = 'forum' | 'telegram' | 'facebook' | 'web';

export interface FrequencyItem {
  id: string;
  channelName: string;
  satellite: string;
  frequency: string;
  polar: string;
  symbolRate: string;
  fec?: string;
  quality?: string;
  type?: ChannelType;
  encryption?: string;
  updatedAt?: string;
  sourceName?: string;
  sourceUrl?: string;
  linkStatus?: LinkStatus;
  notes?: string;
  isDirectAi?: boolean;
}

export interface ChannelListItem {
  id: string;
  title: string;
  receiverType: string;
  processor: string;
  listType: string;
  satellites: string[];
  channelCount?: string;
  releaseDate: string;
  features: string[];
  sourceName: string;
  sourceUrl: string;
  linkStatus?: LinkStatus;
  sourceType?: SearchSourceType;
  notes: string;
  isDirectAi?: boolean;
}

export interface FirmwareItem {
  id: string;
  title: string;
  receiverType: string;
  processor: string;
  version: string;
  releaseDate: string;
  features: string[];
  sourceName: string;
  sourceUrl: string;
  linkStatus?: LinkStatus;
  sourceType?: SearchSourceType;
  notes: string;
  pinned?: boolean;
  pinnedScope?: 'global' | 'local';
  isDirectAi?: boolean;
}

export interface BissKeyItem {
  id: string;
  channelName: string;
  satellite: string;
  frequency: string;
  polar: string;
  symbolRate: string;
  sid: string;
  key: string;
  date: string;
  sourceName: string;
  sourceUrl: string;
  linkStatus?: LinkStatus;
  sourceType?: SearchSourceType;
  notes: string;
  pinned?: boolean;
  pinnedScope?: 'global' | 'local';
  isDirectAi?: boolean;
}

export interface AuthSession {
  mode: 'owner' | 'code';
  label: string;
  codeHash?: string;
  mask?: string;
  expiresAt?: string | null;
  durationDays?: number | null;
  receiverType?: string;
  deviceLabel?: string;
  passkeyEnabled?: boolean;
  ownerEmail?: string;
  ownerUid?: string;
}

export const RECEIVER_PROFILES: {
  id: ReceiverProfileId;
  label: string;
  hint: string;
}[] = [
  { id: 'auto', label: 'كشف تلقائي ذكي', hint: 'يحدد الصيغة والترميز تلقائياً' },
  { id: 'sunplus', label: 'صن بلاس (Sunplus)', hint: '1506 / 2507 / فانيلا / نوفا' },
  { id: 'gx', label: 'جي إكس (GX)', hint: 'GX6605S / ملفات XML و BIN' },
  { id: 'daki', label: 'داكي (Daki)', hint: 'صن بلاس داكي متحرك وثابت' },
  { id: 'ali', label: 'معالج علي (ALi)', hint: 'ملفات .abs و .udf و .bin' },
  { id: 'montage', label: 'مونتاج (Montage)', hint: 'ملفات .bin و .db' },
  { id: 'starsat', label: 'ستارسات / تايجر / نوڤا', hint: 'قواعد .sdx و .bin و .xml' },
  { id: 'enigma2', label: 'إنيجما 2 (Enigma2)', hint: 'lamedb وباقات .tv / .radio' },
  { id: 'samsung_tv', label: 'شاشة سامسونج (Samsung)', hint: 'ملفات .scm و XML للقنوات الداخلية' },
  { id: 'lg_tv', label: 'شاشة إل جي (LG)', hint: 'ملفات .tll / XML / JSON' },
  { id: 'sony_tv', label: 'شاشة سوني (Sony)', hint: 'ملفات sdb.xml للقنوات' },
  { id: 'generic', label: 'أي ملف عامة', hint: 'CSV / TXT / M3U / JSON / ثنائي' },
];

export const ENCODING_OPTIONS: { id: EncodingOption; label: string }[] = [
  { id: 'auto', label: 'تلقائي (ذكي)' },
  { id: 'windows-1256', label: 'Windows-1256 (عربي)' },
  { id: 'iso-8859-6', label: 'ISO-8859-6 (عربي)' },
  { id: 'utf-8', label: 'UTF-8 (عالمي)' },
  { id: 'utf-16le', label: 'UTF-16 LE' },
  { id: 'utf-16be', label: 'UTF-16 BE' },
];

export const DEFAULT_APP_CONFIG: AppConfig = {
  appName: 'EditSat',
  appSubtitle: 'محرر قنوات وأقمار الريسيفر الاحترافي',
  developerName: 'Esmail Galhoum',
  developerChannelName: 'Esmail Galhoum',
  autoAddDevChannel: true,
  announcement: '',
  showAnnouncement: false,
  maintenanceMode: false,
  maintenanceMessage: 'التطبيق في وضع الصيانة المؤقتة. يرجى المحاولة لاحقاً.',
  loginTitle: 'تسجيل الدخول إلى EditSat',
  loginRequestText: 'لطلب كود الدخول',
  contactFooterText: 'للاستفسار والتواصل معنا',
  whatsappLink: '',
  telegramLink: '',
  lightPrimary: '#124EB8',
  lightAccent: '#C97808',
  lightDanger: '#C5303F',
  lightCanvas: '#F2F5FA',
  darkPrimary: '#5EA2FF',
  darkAccent: '#F5B841',
  darkDanger: '#F2747B',
  darkCanvas: '#09101E',
  defaultTheme: 'light',
  defaultViewMode: 'cards',
  cardsDensity: 'comfortable',
  showSatellitesTab: true,
  showImportTab: true,
  showFirmwareTab: true,
  showBissTab: true,
  showAiChatBubble: false,
  enableArabize: true,
  enableExportAll: true,
  navLabels: {
    editor: 'محرر القنوات',
    satellites: 'الأقمار والترددات',
    devices: 'قاعدة الأجهزة',
    firmware: 'السوفتات وملفات القنوات',
    arabize: 'التعريب الذكي',
    sorting: 'الترتيب الموحد',
    merge: 'دمج الملفات',
    converter: 'تحويل الصيغ',
    transfer: 'نقل الأقمار',
    duplicates: 'القنوات المكررة',
    codes: 'الأكواد والتشفير',
    ai: 'مساعد EditSat AI',
    history: 'سجل التعديلات',
    owner: 'لوحة المالك',
  },
  mobileNavOrder: ['editor', 'satellites', 'devices', 'ai'],
  navOrder: [
    'editor',
    'arabize',
    'sorting',
    'duplicates',
    'merge',
    'converter',
    'transfer',
    'satellites',
    'devices',
    'firmware',
    'codes',
    'ai',
    'history',
  ],
  customLinks: [],
};

export const CHANNEL_CATEGORIES = [
  'قرآن',
  'دينية',
  'أخبار',
  'أطفال',
  'عام',
  'دراما',
  'أفلام',
  'أفلام عربية',
  'أفلام أجنبية',
  'رياضة',
  'وثائقيات',
  'طبخ وأسرة',
  'أغاني',
  'تعليمي',
  'راديو',
];

export const RECEIVER_CODE_GROUPS = [
  'الكل',
  'Sunplus',
  'GX',
  'ALi',
  'Daki',
  'Starsat / Tiger',
  'Enigma2',
  'Smart TV',
] as const;

export type ReceiverCodeGroup = (typeof RECEIVER_CODE_GROUPS)[number];

export type UnifiedCategoryKey =
  | 'religion'
  | 'news'
  | 'kids'
  | 'general'
  | 'drama'
  | 'movies_ar'
  | 'movies_en'
  | 'sports'
  | 'docs'
  | 'cooking'
  | 'music'
  | 'radio'
  | 'other';

export interface SortingCategoryMeta {
  key: UnifiedCategoryKey;
  label: string;
  rangeHint: string;
}

export const UNIFIED_CATEGORIES: SortingCategoryMeta[] = [
  { key: 'religion', label: 'دينية وقرآن', rangeHint: '1 – 15' },
  { key: 'news', label: 'إخبارية', rangeHint: '16 – 30' },
  { key: 'kids', label: 'أطفال وكرتون', rangeHint: '31 – 45' },
  { key: 'general', label: 'عامة ومنوعات', rangeHint: '46 – 70' },
  { key: 'drama', label: 'مسلسلات ودراما', rangeHint: '71 – 100' },
  { key: 'movies_ar', label: 'أفلام عربية', rangeHint: '101 – 115' },
  { key: 'movies_en', label: 'أفلام أجنبية', rangeHint: '116 – 130' },
  { key: 'sports', label: 'رياضية', rangeHint: '131 – 150' },
  { key: 'docs', label: 'وثائقية وعلمية', rangeHint: '151 – 165' },
  { key: 'cooking', label: 'طبخ وأسرة', rangeHint: '166 – 175' },
  { key: 'music', label: 'أغاني وموسيقى', rangeHint: '176+' },
  { key: 'radio', label: 'راديو', rangeHint: 'بعد التلفزيون' },
  { key: 'other', label: 'أخرى (تُحفظ دون حذف)', rangeHint: 'النهاية' },
];

export interface SortingTemplate {
  id: string;
  name: string;
  description: string;
  targetPlatform: 'all' | 'receiver' | 'samsung_tv' | 'lg_tv' | 'sony_tv';
  categoriesOrder: UnifiedCategoryKey[];
  updatedDate: string;
  isGlobal?: boolean;
}

export interface EncyclopediaTransponder {
  frequency: string;
  polar: 'H' | 'V' | 'L' | 'R';
  symbolRate: string;
  fec: string;
  category: string;
  status: 'نشط' | 'قديم' | 'تغيير قريب';
  channels: string[];
}

export interface SatelliteEncyclopediaEntry {
  id: string;
  name: string;
  arabicName?: string;
  orbitalPosition: string;
  coverage: string;
  transponders: EncyclopediaTransponder[];
  updatedDate: string;
  isGlobal?: boolean;
}

export type DeviceCategory =
  | 'رسيفر ساتلايت'
  | 'سيت توب بوكس'
  | 'سمارت تي في'
  | 'سات فيندر'
  | 'ملفات دامب وفلاش';

export interface DeviceEncyclopediaEntry {
  id: string;
  brand: string;
  model: string;
  normalizedModel?: string;
  category: DeviceCategory;
  era: 'SD' | 'HD' | '4K' | 'Smart';
  chipset: string;
  system: string;
  supportedFormats: string[];
  latestFirmware?: string;
  releaseDate?: string;
  changelog?: string;
  updateInstructions?: string;
  secretMenuCode?: string;
  sourceUrl?: string;
  notes: string;
  isGlobal?: boolean;
}

export interface EncryptionGuideEntry {
  id: string;
  title: string;
  system: string;
  receiverBrand: string;
  remoteCombo: string;
  steps: string;
  notes?: string;
  updatedDate: string;
  isGlobal?: boolean;
}

export interface DuplicateGroup {
  id: string;
  reason: 'exact_name' | 'same_tp_sid' | 'fuzzy_name';
  reasonLabel: string;
  keyLabel: string;
  channels: Channel[];
  suggestedKeepId: string;
}

export interface WorkspaceSnapshot {
  id: string;
  label: string;
  timestamp: string;
  satellites: Satellite[];
  channels: Channel[];
}

export interface HistoryLogEntry {
  id: string;
  timestamp: string;
  action: string;
  details: string;
  fileName?: string;
  channelCount: number;
  satelliteCount: number;
  canRestore?: boolean;
}

export type ConvertibleFormat =
  | 'original'
  | 'xml'
  | 'csv'
  | 'txt'
  | 'm3u'
  | 'json'
  | 'enigma2_tv'
  | 'enigma2_lamedb'
  | 'samsung_xml'
  | 'lg_xml'
  | 'lg_json'
  | 'sony_sdb_xml';

export interface ConversionReport {
  sourceFormat: string;
  targetFormat: string;
  exportedCount: number;
  satellitesCount: number;
  convertedFields: string[];
  unconvertedWarnings: string[];
  binaryPatched: boolean;
}

export interface FileDiagnostics {
  detectedFormat: string;
  channelCount: number;
  tvCount: number;
  radioCount: number;
  satelliteCount: number;
  uniqueTpCount: number;
  missingTpCount: number;
  duplicateNameCount: number;
  emptyNameCount: number;
  mojibakeCount: number;
  issues: string[];
}

export interface AppUpdateNotice {
  enabled: boolean;
  latestVersion: string;
  title: string;
  changelog: string;
  downloadUrl: string;
  required: boolean;
  publishedAt: string;
  updatedBy?: string;
}
