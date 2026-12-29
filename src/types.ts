export type ReceiverProfileId =
  | 'auto'
  | 'sunplus'
  | 'gx'
  | 'daki'
  | 'ali'
  | 'montage'
  | 'starsat'
  | 'enigma2'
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

export type AppTab =
  | 'channels'
  | 'satellites'
  | 'frequencies'
  | 'channellists'
  | 'import'
  | 'firmware'
  | 'biss'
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
  isDeveloperChannel?: boolean;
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
  channels: string;
  satellites: string;
  frequencies: string;
  channellists: string;
  import: string;
  firmware: string;
  biss: string;
  owner: string;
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
  enableArabize: boolean;
  enableExportAll: boolean;
  navLabels: NavLabels;
  customLinks: CustomLinkItem[];
}

export interface AccessCodeRecord {
  codeHash: string;
  mask: string;
  label: string;
  active: boolean;
  expiresAt: string | null;
  deviceId: string;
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
  lightPrimary: '#0B57D0',
  lightAccent: '#D9820B',
  lightDanger: '#C93B47',
  lightCanvas: '#F3F6FB',
  darkPrimary: '#60A5FA',
  darkAccent: '#F5B841',
  darkDanger: '#F07178',
  darkCanvas: '#0B1220',
  defaultTheme: 'light',
  defaultViewMode: 'cards',
  cardsDensity: 'comfortable',
  showSatellitesTab: true,
  showImportTab: true,
  showFirmwareTab: true,
  showBissTab: true,
  enableArabize: true,
  enableExportAll: true,
  navLabels: {
    channels: 'القنوات',
    satellites: 'الأقمار',
    frequencies: 'الترددات',
    channellists: 'ملفات القنوات',
    import: 'الاستيراد',
    firmware: 'سوفتات الأجهزة',
    biss: 'شفرات BISS',
    owner: 'لوحة المالك',
  },
  customLinks: [],
};

export const CHANNEL_CATEGORIES = [
  'دينية',
  'أخبار',
  'أطفال',
  'عام',
  'دراما',
  'أفلام',
  'رياضة',
  'وثائقيات',
  'طبخ وأسرة',
  'أغاني',
  'تعليمي',
  'راديو',
];
