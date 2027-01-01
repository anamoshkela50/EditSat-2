import type { ArabizeDialect, Channel } from '../types';

/**
 * Fast offline dictionary for popular Nilesat/Badr/Hotbird/Arabic satellite channels.
 * Supports both Egyptian Arabic (العامية المصرية) and Modern Standard Arabic (العربية الفصحى).
 */
const CHANNEL_MAP: Array<[RegExp, string, string]> = [
  // Quran & Religious
  [/^al\s*majd\s*quran$/i, 'المجد قرآن', 'المجد للقرآن الكريم'],
  [/^saudi\s*quran/i, 'السعودية قرآن', 'السعودية للقرآن الكريم'],
  [/^saudi\s*sunnah/i, 'السعودية سنة', 'السعودية للسنة النبوية'],
  [/^misr\s*quran/i, 'مصر قرآن', 'مصر للقرآن الكريم'],
  [/^masr\s*quran/i, 'مصر قرآن', 'مصر للقرآن الكريم'],
  [/^el\s*fath\s*quran/i, 'الفتح قرآن', 'الفتح للقرآن الكريم'],
  [/^al\s*fath/i, 'الفتح', 'الفتح'],
  [/^iqraa/i, 'اقرأ', 'اقرأ'],
  [/^al\s*resalah/i, 'الرسالة', 'الرسالة'],
  [/^al\s*nas$/i, 'الناس', 'الناس'],
  [/^el\s*nas$/i, 'الناس', 'الناس'],
  [/^al\s*rahma/i, 'الرحمة', 'الرحمة'],
  [/^al\s*nada/i, 'الندى', 'الندى'],
  [/^mekkah|makkah\s*tv/i, 'مكة', 'مكة المكرمة'],
  [/^quran\s*tv/i, 'قرآن تي في', 'قناة القرآن الكريم'],
  [/^el\s*majd/i, 'المجد', 'المجد'],
  [/^al\s*majd/i, 'المجد', 'المجد'],

  // Kids
  [/^spacetoon/i, 'سبيستون', 'سبيستون'],
  [/^toyor\s*al\s*janah|toyor\s*aljanah/i, 'طيور الجنة', 'طيور الجنة'],
  [/^toyor\s*baby/i, 'طيور بيبي', 'طيور الجنة بيبي'],
  [/^karameesh/i, 'كراميش', 'كراميش'],
  [/^mbc\s*3$/i, 'ام بي سي 3', 'إم بي سي 3'],
  [/^cn\s*arabia$/i, 'سي ان عربية', 'سي ان العربية'],
  [/^cn\s*arabic$/i, 'سي ان عربي', 'سي ان العربية'],
  [/^cn$/i, 'سي ان', 'سي ان'],
  [/^cartoon\s*network/i, 'كرتون نتورك', 'كرتون نتورك بالعربية'],
  [/^koky\s*kids/i, 'كوكي كيدز', 'كوكي للأطفال'],
  [/^mody\s*kids/i, 'مودي كيدز', 'مودي للأطفال'],
  [/^batoot/i, 'بطوط', 'بطوط'],
  [/^mickey/i, 'ميكي', 'ميكي'],
  [/^tom\s*and\s*jerry/i, 'توم وجيري', 'توم وجيري'],
  [/^baraem/i, 'براعم', 'براعم'],
  [/^jeem/i, 'جيم', 'جيم للأطفال'],
  [/^majid\s*kids/i, 'ماجد أطفال', 'ماجد للأطفال'],
  [/^wanasah\s*baby/i, 'وناسة بيبي', 'وناسة بيبي'],
  [/^disney/i, 'ديزني', 'ديزني'],
  [/^nick(elodeon)?/i, 'نيكلوديون', 'نيكلوديون'],

  // Egyptian & Arab General / Drama / Movies
  [/^dmc\s*drama/i, 'دي ام سي دراما', 'دي إم سي دراما'],
  [/^dmc$/i, 'دي ام سي', 'دي إم سي'],
  [/^cbc\s*drama/i, 'سي بي سي دراما', 'سي بي سي دراما'],
  [/^cbc\s*sofra/i, 'سي بي سي سفرة', 'سي بي سي سفرة'],
  [/^cbc\s*extra/i, 'سي بي سي إكسترا', 'سي بي سي إكسترا'],
  [/^cbc$/i, 'سي بي سي', 'سي بي سي'],
  [/^on\s*drama/i, 'أون دراما', 'أون دراما'],
  [/^on\s*sport\s*(\d*)/i, 'أون سبورت $1', 'أون تايم سبورتس $1'],
  [/^on\s*time\s*sport(s?)\s*(\d*)/i, 'أون تايم سبورت $2', 'أون تايم سبورتس $2'],
  [/^on\s*e$/i, 'أون إي', 'أون إي'],
  [/^on\s*tv/i, 'أون تي في', 'أون تي في'],
  [/^al\s*hayat\s*drama|hayat\s*drama/i, 'الحياة دراما', 'الحياة دراما'],
  [/^al\s*hayat\s*musalsalat|hayat\s*musalsalat/i, 'الحياة مسلسلات', 'الحياة مسلسلات'],
  [/^al\s*hayat|^el\s*hayat/i, 'الحياة', 'الحياة'],
  [/^al\s*nahar\s*drama|nahar\s*drama/i, 'النهار دراما', 'النهار دراما'],
  [/^al\s*nahar\s*sport|nahar\s*sport/i, 'النهار رياضة', 'النهار الرياضية'],
  [/^al\s*nahar|^el\s*nahar/i, 'النهار', 'النهار'],
  [/^sada\s*el\s*balad\s*drama/i, 'صدى البلد دراما', 'صدى البلد دراما'],
  [/^sada\s*el\s*balad/i, 'صدى البلد', 'صدى البلد'],
  [/^el\s*mehwar|al\s*mehwar|mehwar/i, 'المحور', 'المحور'],
  [/^ten\s*tv|^ten$/i, 'تن', 'تن'],
  [/^nile\s*drama/i, 'نايل دراما', 'النيل للدراما'],
  [/^nile\s*cinema/i, 'نايل سينما', 'النيل للسينما'],
  [/^nile\s*comedy/i, 'نايل كوميدي', 'النيل للكوميديا'],
  [/^nile\s*sport/i, 'نايل سبورت', 'النيل للرياضة'],
  [/^nile\s*news/i, 'نايل نيوز', 'النيل للأخبار'],
  [/^nile\s*life/i, 'نايل لايف', 'النيل لايف'],
  [/^nile\s*culture/i, 'نايل ثقافية', 'النيل الثقافية'],
  [/^nile\s*family/i, 'نايل عائلة', 'النيل للأسرة'],
  [/^maspero\s*zaman/i, 'ماسبيرو زمان', 'ماسبيرو زمان'],
  [/^rotana\s*cinema/i, 'روتانا سينما', 'روتانا سينما'],
  [/^rotana\s*drama/i, 'روتانا دراما', 'روتانا دراما'],
  [/^rotana\s*classic/i, 'روتانا كلاسيك', 'روتانا كلاسيك'],
  [/^rotana\s*comedy/i, 'روتانا كوميدي', 'روتانا كوميدي'],
  [/^rotana\s*clip/i, 'روتانا كليب', 'روتانا كليب'],
  [/^rotana\s*music/i, 'روتانا موسيقى', 'روتانا للموسيقى'],
  [/^rotana\s*khalijia/i, 'روتانا خليجية', 'روتانا خليجية'],
  [/^mbc\s*masr\s*2/i, 'ام بي سي مصر 2', 'إم بي سي مصر 2'],
  [/^mbc\s*masr/i, 'ام بي سي مصر', 'إم بي سي مصر'],
  [/^mbc\s*drama/i, 'ام بي سي دراما', 'إم بي سي دراما'],
  [/^mbc\s*action/i, 'ام بي سي أكشن', 'إم بي سي أكشن'],
  [/^mbc\s*max/i, 'ام بي سي ماكس', 'إم بي سي ماكس'],
  [/^mbc\s*bollywood/i, 'ام بي سي بوليوود', 'إم بي سي بوليوود'],
  [/^mbc\s*iraq/i, 'ام بي سي العراق', 'إم بي سي العراق'],
  [/^mbc\s*persia/i, 'ام بي سي بيرشيا', 'إم بي سي فارسية'],
  [/^mbc\s*1$/i, 'ام بي سي 1', 'إم بي سي 1'],
  [/^mbc\s*2$/i, 'ام بي سي 2', 'إم بي سي 2'],
  [/^mbc\s*4$/i, 'ام بي سي 4', 'إم بي سي 4'],
  [/^mbc\s*5$/i, 'ام بي سي 5', 'إم بي سي 5'],
  [/^dubai\s*one/i, 'دبي ون', 'دبي ون'],
  [/^dubai\s*drama/i, 'دبي دراما', 'دبي دراما'],
  [/^dubai\s*sport(s?)\s*(\d*)/i, 'دبي سبورت $2', 'دبي الرياضية $2'],
  [/^dubai\s*tv/i, 'دبي', 'تلفزيون دبي'],
  [/^abu\s*dhabi\s*drama/i, 'أبوظبي دراما', 'أبوظبي دراما'],
  [/^abu\s*dhabi\s*sport(s?)\s*(\d*)/i, 'أبوظبي سبورت $2', 'أبوظبي الرياضية $2'],
  [/^abu\s*dhabi\s*tv/i, 'أبوظبي', 'تلفزيون أبوظبي'],
  [/^zee\s*aflam/i, 'زي أفلام', 'زي أفلام'],
  [/^zee\s*alwan/i, 'زي ألوان', 'زي ألوان'],
  [/^b4u\s*aflam/i, 'بي فور يو أفلام', 'بي فور يو أفلام'],
  [/^b4u\s*plus/i, 'بي فور يو بلس', 'بي فور يو بلس'],
  [/^mix\s*one/i, 'مكس ون', 'مكس ون'],
  [/^mix\s*hollywood/i, 'مكس هوليوود', 'مكس هوليوود'],
  [/^mix\s*bel\s*arabi/i, 'مكس بالعربي', 'مكس بالعربي'],
  [/^mix\s*movies/i, 'مكس أفلام', 'مكس للأفلام'],
  [/^mix\s*drama/i, 'مكس دراما', 'مكس للدراما'],
  [/^star\s*cinema/i, 'ستار سينما', 'ستار سينما'],
  [/^cima\s*ali\s*baba/i, 'سيما علي بابا', 'سيما علي بابا'],
  [/^cima\s*metro/i, 'سيما مترو', 'سيما مترو'],
  [/^cima\s*tv/i, 'سيما', 'سيما'],
  [/^melody\s*aflam/i, 'ميلودي أفلام', 'ميلودي للأفلام'],
  [/^melody\s*classic/i, 'ميلودي كلاسيك', 'ميلودي كلاسيك'],
  [/^melody\s*drama/i, 'ميلودي دراما', 'ميلودي للدراما'],
  [/^melody\s*hits/i, 'ميلودي هيتس', 'ميلودي هيتس'],
  [/^el\s*kahera\s*wal\s*nas/i, 'القاهرة والناس', 'القاهرة والناس'],
  [/^al\s*kahera\s*wal\s*nas/i, 'القاهرة والناس', 'القاهرة والناس'],
  [/^al\s*qahera\s*news/i, 'القاهرة الإخبارية', 'القاهرة الإخبارية'],

  // Sports
  [/^bein\s*sport(s?)\s*news/i, 'بي إن سبورت أخبار', 'بي إن سبورتس الإخبارية'],
  [/^bein\s*sport(s?)\s*extra\s*(\d*)/i, 'بي إن سبورت إكسترا $2', 'بي إن سبورتس إكسترا $2'],
  [/^bein\s*sport(s?)\s*max\s*(\d*)/i, 'بي إن سبورت ماكس $2', 'بي إن سبورتس ماكس $2'],
  [/^bein\s*sport(s?)\s*(\d+)/i, 'بي إن سبورت $2', 'بي إن سبورتس $2'],
  [/^bein\s*sport(s?)$/i, 'بي إن سبورت', 'بي إن سبورتس'],
  [/^ssc\s*sport(s?)\s*(\d*)/i, 'اس اس سي سبورت $2', 'اس اس سي الرياضية $2'],
  [/^ssc\s*(\d*)/i, 'اس اس سي $1', 'اس اس سي $1'],
  [/^alkass\s*(\d*)/i, 'الكاس $1', 'الكأس الرياضية $1'],
  [/^al\s*kass\s*(\d*)/i, 'الكاس $1', 'الكأس الرياضية $1'],
  [/^al\s*ahly\s*tv|ahly\s*tv/i, 'الأهلي', 'قناة النادي الأهلي'],
  [/^zamalek\s*tv/i, 'الزمالك', 'قناة نادي الزمالك'],
  [/^kwt\s*sport/i, 'الكويت الرياضية', 'الكويت الرياضية'],
  [/^kuwait\s*sport/i, 'الكويت الرياضية', 'الكويت الرياضية'],
  [/^saudi\s*sport/i, 'السعودية الرياضية', 'السعودية الرياضية'],
  [/^riyadiyah/i, 'الرياضية', 'الرياضية'],
  [/^bahrain\s*sport/i, 'البحرين الرياضية', 'البحرين الرياضية'],
  [/^oman\s*sport/i, 'عمان الرياضية', 'عمان الرياضية'],
  [/^iraqia\s*sport/i, 'العراقية الرياضية', 'العراقية الرياضية'],
  [/^sharjah\s*sport/i, 'الشارقة الرياضية', 'الشارقة الرياضية'],
  [/^yas\s*tv/i, 'ياس الرياضية', 'ياس الرياضية'],
  [/^eurosport/i, 'يورو سبورت', 'يورو سبورت'],
  [/^fox\s*sports/i, 'فوكس سبورت', 'فوكس سبورتس'],
  [/^sky\s*sports/i, 'سكاي سبورت', 'سكاي سبورتس'],

  // News
  [/^al\s*jazeera\s*doc/i, 'الجزيرة الوثائقية', 'الجزيرة الوثائقية'],
  [/^al\s*jazeera\s*mubasher/i, 'الجزيرة مباشر', 'الجزيرة مباشر'],
  [/^al\s*jazeera\s*eng/i, 'الجزيرة إنجليزي', 'الجزيرة الإنجليزية'],
  [/^al\s*jazeera/i, 'الجزيرة', 'الجزيرة'],
  [/^al\s*arabiya\s*hadath|al\s*hadath/i, 'الحدث', 'الحدث'],
  [/^al\s*arabiya/i, 'العربية', 'العربية'],
  [/^sky\s*news\s*arabia/i, 'سكاي نيوز عربية', 'سكاي نيوز عربية'],
  [/^bbc\s*arabic/i, 'بي بي سي عربي', 'بي بي سي العربية'],
  [/^france\s*24\s*arabic/i, 'فرانس 24 عربي', 'فرانس 24 العربية'],
  [/^rt\s*arabic/i, 'ار تي عربي', 'ار تي العربية'],
  [/^extra\s*news/i, 'إكسترا نيوز', 'إكسترا نيوز'],
  [/^extra\s*live/i, 'إكسترا لايف', 'إكسترا لايف'],
  [/^cnbc\s*arabia/i, 'سي ان بي سي عربية', 'سي ان بي سي العربية'],
  [/^asharq\s*news/i, 'الشرق للأخبار', 'الشرق للأخبار'],
  [/^al\s*ghad/i, 'الغد', 'الغد'],
  [/^al\s*araby/i, 'العربي', 'العربي'],
  [/^trt\s*arab/i, 'تي ار تي عربي', 'تي ار تي العربية'],

  // Documentaries
  [/^nat\s*geo\s*abu\s*dhabi|national\s*geographic\s*abu\s*dhabi/i, 'ناشونال جيوغرافيك أبوظبي', 'ناشونال جيوغرافيك أبوظبي'],
  [/^nat\s*geo\s*wild/i, 'ناشونال جيوغرافيك وايلد', 'ناشونال جيوغرافيك وايلد'],
  [/^nat\s*geo/i, 'ناشونال جيوغرافيك', 'ناشونال جيوغرافيك'],
  [/^discovery/i, 'ديسكفري', 'ديسكفري'],
  [/^history/i, 'هيستوري', 'التاريخية'],
  [/^dw\s*arab/i, 'دي دبليو عربي', 'دي دبليو العربية'],

  // Cooking & Family
  [/^pnc\s*food/i, 'بي إن سي فوود', 'بي إن سي للطبخ'],
  [/^fatafeat/i, 'فتافيت', 'فتافيت'],
  [/^samira\s*tv/i, 'سميرة للطبخ', 'سميرة للطبخ'],
  [/^sat\s*7/i, 'سات 7', 'سات 7'],
  [/^hiwar/i, 'الحوار', 'الحوار'],

  // Music
  [/^wanasah$/i, 'وناسة', 'وناسة'],
  [/^mazzika/i, 'مزيكا', 'مزيكا'],
  [/^shabi(at|yat)/i, 'شعبيات', 'شعبيات'],
  [/^al\s*mold|elmold/i, 'المولد', 'المولد'],
  [/^aghani/i, 'أغاني', 'أغاني'],
  [/^mtv\s*lebanon|^mtv$/i, 'ام تي في', 'إم تي في'],
  [/^arabica/i, 'أرابيكا', 'أرابيكا'],
];

const WORD_REPLACEMENTS_EGY: Array<[RegExp, string]> = [
  [/\bquran\b/gi, 'قرآن'],
  [/\bdrama\b/gi, 'دراما'],
  [/\bmovies?\b/gi, 'أفلام'],
  [/\bcinema\b/gi, 'سينما'],
  [/\bcima\b/gi, 'سيما'],
  [/\baction\b/gi, 'أكشن'],
  [/\bcomedy\b/gi, 'كوميدي'],
  [/\bkids?\b/gi, 'أطفال'],
  [/\bbaby\b/gi, 'بيبي'],
  [/\bsports?\b/gi, 'رياضة'],
  [/\bnews\b/gi, 'أخبار'],
  [/\blive\b/gi, 'لايف'],
  [/\bfood\b/gi, 'طبخ'],
  [/\bkitchen\b/gi, 'مطبخ'],
  [/\bmusic\b/gi, 'أغاني'],
  [/\bclassic\b/gi, 'كلاسيك'],
  [/\bzaman\b/gi, 'زمان'],
  [/\bmasr\b|\bmisr\b|\begypt\b/gi, 'مصر'],
  [/\barab(ic|ia)?\b/gi, 'عربي'],
  [/\bplus\b/gi, 'بلس'],
  [/\bextra\b/gi, 'إكسترا'],
  [/\bdocumentary\b|\bdoc\b/gi, 'وثائقي'],
  [/\bfamily\b/gi, 'الأسرة'],
  [/\bsunnah\b/gi, 'سنة'],
  [/\bhistory\b/gi, 'تاريخ'],
  [/\btoday\b/gi, 'اليوم'],
  [/\bal\s+/gi, 'ال'],
  [/\bel\s+/gi, 'ال'],
];

const WORD_REPLACEMENTS_MSA: Array<[RegExp, string]> = [
  [/\bquran\b/gi, 'القرآن الكريم'],
  [/\bdrama\b/gi, 'دراما'],
  [/\bmovies?\b/gi, 'الأفلام'],
  [/\bcinema\b/gi, 'سينما'],
  [/\bcima\b/gi, 'سينما'],
  [/\baction\b/gi, 'حركة وإثارة'],
  [/\bcomedy\b/gi, 'كوميديا'],
  [/\bkids?\b/gi, 'للأطفال'],
  [/\bbaby\b/gi, 'أطفال صغار'],
  [/\bsports?\b/gi, 'الرياضية'],
  [/\bnews\b/gi, 'الإخبارية'],
  [/\blive\b/gi, 'مباشر'],
  [/\bfood\b/gi, 'للطهي'],
  [/\bkitchen\b/gi, 'المطبخ'],
  [/\bmusic\b/gi, 'للموسيقى'],
  [/\bclassic\b/gi, 'كلاسيك'],
  [/\bzaman\b/gi, 'زمان'],
  [/\bmasr\b|\bmisr\b|\begypt\b/gi, 'مصر'],
  [/\barab(ic|ia)?\b/gi, 'العربية'],
  [/\bplus\b/gi, 'بلس'],
  [/\bextra\b/gi, 'إكسترا'],
  [/\bdocumentary\b|\bdoc\b/gi, 'الوثائقية'],
  [/\bfamily\b/gi, 'الأسرة'],
  [/\bsunnah\b/gi, 'السنة النبوية'],
  [/\bhistory\b/gi, 'التاريخية'],
  [/\btoday\b/gi, 'اليوم'],
];

const LETTER_TO_ARABIC: Record<string, string> = {
  A: 'اي',
  B: 'بي',
  C: 'سي',
  D: 'دي',
  E: 'اي',
  F: 'اف',
  G: 'جي',
  H: 'اتش',
  I: 'اي',
  J: 'جي',
  K: 'كي',
  L: 'ال',
  M: 'ام',
  N: 'ان',
  O: 'او',
  P: 'بي',
  Q: 'كيو',
  R: 'ار',
  S: 'اس',
  T: 'تي',
  U: 'يو',
  V: 'في',
  W: 'دبليو',
  X: 'اكس',
  Y: 'واي',
  Z: 'زد',
};

const KNOWN_ACRONYMS = new Set([
  'CN', 'CNN', 'BBC', 'MBC', 'DMC', 'CBC', 'LBC', 'MTV', 'OTV', 'NTV',
  'OSN', 'SSC', 'TRT', 'RT', 'DW', 'CNBC', 'PNC', 'NBN', 'KTV', 'GTV',
  'ATV', 'CTV', 'BTV', 'FTV', 'PTV', 'STV', 'VTV', 'WTV', 'XTV', 'ZTV',
  'ETV', 'ITV', 'ABC', 'NBC', 'CBS', 'HBO', 'TNT', 'AMC', 'AXN', 'PBS',
  'TBS', 'SBS', 'KBS', 'NHK', 'ZDF', 'ARD', 'SRF', 'ART', 'ABN', 'ATN',
  'BET', 'CMT', 'ESC', 'ITN', 'RMC', 'SBN', 'TMC', 'TVI', 'TVN', 'VOA',
  'UAE', 'KSA', 'EGY', 'USA', 'UK', 'KWT', 'BHT', 'HRT', 'RTV', 'ORT',
  'NTB', 'BTN', 'JBC', 'MNC', 'TV',
]);

const SKIP_ACRONYM_WORDS = new Set([
  'ON', 'NO', 'GO', 'IN', 'TO', 'BY', 'OF', 'MY', 'WE', 'UP', 'OK', 'OR',
  'IF', 'AS', 'IS', 'AT', 'IT', 'SO', 'DO', 'ME', 'HE', 'BE', 'AL', 'EL',
  'LA', 'LE', 'DA', 'UN', 'AN', 'AM', 'HD', 'SD', 'FHD', 'UHD', '4K', '3D',
  'FOX', 'SKY', 'MIX', 'TOP', 'ONE', 'TWO', 'MAX', 'PRO', 'VIP', 'NOW',
  'BOX', 'HIT', 'POP', 'KID', 'DOC', 'SUN', 'FUN', 'RED', 'HOT', 'BIG',
  'NEW', 'OLD', 'WIN', 'YES', 'ZEE', 'TEN', 'SAT', 'RAI', 'FIT', 'ART',
  'NEWS', 'LIVE', 'LIFE', 'FOOD', 'KIDS', 'BABY', 'GOLD', 'STAR', 'PLUS',
  'FILM', 'CIMA', 'PLAY', 'GAME', 'SHOW', 'CLUB', 'TIME', 'ZONE', 'CITY',
  'HOME', 'LOVE', 'WILD', 'FREE', 'BEST', 'GOOD', 'FAST', 'COOL', 'HERO',
  'KING', 'LION', 'WOLF', 'ZERO', 'EURO', 'ASIA', 'AFRO', 'NILE', 'BADR',
  'MISR', 'MASR', 'ARAB', 'MINI', 'MEGA', 'TRUE', 'PURE', 'INFO', 'WEST',
  'EAST', 'AUTO', 'MOTO', 'OMAN', 'IRAQ', 'IRAN', 'LIBYA', 'SYRIA', 'DUBAI',
]);

const WORD_SINGLE_EGY: Record<string, string> = {
  quran: 'قرآن',
  drama: 'دراما',
  movie: 'أفلام',
  movies: 'أفلام',
  cinema: 'سينما',
  cima: 'سيما',
  action: 'أكشن',
  comedy: 'كوميدي',
  kid: 'أطفال',
  kids: 'أطفال',
  baby: 'بيبي',
  sport: 'رياضة',
  sports: 'رياضة',
  news: 'أخبار',
  live: 'لايف',
  food: 'طبخ',
  kitchen: 'مطبخ',
  music: 'أغاني',
  classic: 'كلاسيك',
  zaman: 'زمان',
  masr: 'مصر',
  misr: 'مصر',
  egypt: 'مصر',
  arab: 'عربي',
  arabic: 'عربي',
  arabia: 'عربية',
  plus: 'بلس',
  extra: 'إكسترا',
  documentary: 'وثائقي',
  doc: 'وثائقي',
  family: 'الأسرة',
  sunnah: 'سنة',
  history: 'تاريخ',
  today: 'اليوم',
  world: 'العالم',
  channel: 'قناة',
  gold: 'جولد',
  star: 'ستار',
  max: 'ماكس',
  one: 'ون',
  two: 'تو',
  mix: 'مكس',
  fox: 'فوكس',
  sky: 'سكاي',
  on: 'أون',
};

const WORD_SINGLE_MSA: Record<string, string> = {
  ...WORD_SINGLE_EGY,
  quran: 'القرآن الكريم',
  movies: 'الأفلام',
  movie: 'الأفلام',
  cima: 'سينما',
  action: 'حركة وإثارة',
  comedy: 'كوميديا',
  kid: 'للأطفال',
  kids: 'للأطفال',
  baby: 'أطفال صغار',
  sport: 'الرياضية',
  sports: 'الرياضية',
  news: 'الإخبارية',
  live: 'مباشر',
  food: 'للطهي',
  music: 'للموسيقى',
  arab: 'العربية',
  arabic: 'العربية',
  arabia: 'العربية',
  documentary: 'الوثائقية',
  doc: 'الوثائقية',
  sunnah: 'السنة النبوية',
  history: 'التاريخية',
};

function isAcronymToken(token: string): boolean {
  if (!/^[A-Za-z]+$/.test(token)) return false;
  const upper = token.toUpperCase();
  if (upper.length < 2 || upper.length > 5) return false;
  if (KNOWN_ACRONYMS.has(upper)) return true;
  if (SKIP_ACRONYM_WORDS.has(upper)) return false;
  if (/^(SKY|BOY|TOY|JOY|DAY|MAY|WAY|PAY|SAY|KEY|HEY|BUY|FLY|TRY|DRY|CRY|SPY|SHY|GYM|WHY|GUY|MY|BY|LY|FY)$/.test(upper)) {
    return false;
  }
  // Pure consonant abbreviations (including Y) like CN, RT, DW, BBC, CNN, DMC, CBC, LBC, NTV, XYZ
  if (!/[AEIOU]/.test(upper)) return true;
  return false;
}

export function transliterateLetters(token: string): string {
  return token
    .toUpperCase()
    .split('')
    .map((ch) => LETTER_TO_ARABIC[ch] || ch)
    .join(' ');
}

function transliterateToken(token: string, dialect: ArabizeDialect): { value: string; translated: boolean } {
  // Keep quality tags and numbers intact
  if (/^(FHD|UHD|4K|HD|SD|3D|HEVC)$/i.test(token)) {
    return { value: token.toUpperCase(), translated: false };
  }
  if (/^[+-]?\d+$/.test(token)) {
    return { value: token, translated: false };
  }
  // Mixed short letter+digit like M6, L1, B2
  if (/^[A-Za-z]\d+$/.test(token)) {
    const letter = LETTER_TO_ARABIC[token[0].toUpperCase()];
    if (letter) return { value: `${letter} ${token.slice(1)}`, translated: true };
  }
  // Single standalone letter (e.g. "E" in "ON E" -> "اي", "X" -> "اكس")
  if (/^[A-Za-z]$/.test(token)) {
    const letter = LETTER_TO_ARABIC[token.toUpperCase()];
    if (letter) return { value: letter, translated: true };
  }

  const lower = token.toLowerCase();
  const dict = dialect === 'egyptian' ? WORD_SINGLE_EGY : WORD_SINGLE_MSA;
  if (dict[lower]) {
    // Allow known acronyms like "ART" to transliterate letter-by-letter while common words use dictionary
    if (!KNOWN_ACRONYMS.has(token.toUpperCase()) || lower === 'art') {
      return { value: dict[lower], translated: true };
    }
  }

  if (isAcronymToken(token)) {
    return { value: transliterateLetters(token), translated: true };
  }

  return { value: token, translated: false };
}

function stripDecorativeWrappers(raw: string): string {
  return raw
    // Remove Arabic tatweel / kashida presentation variants
    .replace(/[\u0640\uFE70-\uFE73]+/g, '')
    // Remove decorative brackets, quotes, ornaments (keep inner text intact)
    .replace(/[«»﴿﴾۩۞★☆◆◇●♥►◄♪♫•\[\]{}]/g, ' ')
    // Strip repeated outer parentheses like "(( اسم القناة ))"
    .replace(/^\s*\(+\s*/, '')
    .replace(/\s*\)+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips trailing HD/FHD/UHD/SD/4K/TV suffixes, translates the base name using
 * dictionary matches plus letter-by-letter Arabic transliteration for acronyms
 * (e.g. CN -> سي ان, BBC -> بي بي سي, NTV -> ان تي في), then keeps quality tag cleanly.
 */
export function arabizeWithDictionary(
  rawName: string,
  dialect: ArabizeDialect = 'egyptian'
): string | null {
  const original = stripDecorativeWrappers(rawName.trim());
  if (!original) return null;
  // Already primarily Arabic -> skip
  const arabicChars = (original.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (original.match(/[A-Za-z]/g) || []).length;
  if (arabicChars >= 2 && arabicChars >= latinChars) return null;

  let suffix = '';
  let base = original.replace(/\s+/g, ' ').trim();
  const suffixMatch = base.match(/\s+(FHD|UHD|4K|HD|SD|TV)$/i);
  if (suffixMatch) {
    const tag = suffixMatch[1].toUpperCase();
    if (tag !== 'TV') suffix = ` ${tag}`;
    base = base.slice(0, suffixMatch.index).trim();
  }

  // 1. Exact channel map match
  for (const [pattern, egy, msa] of CHANNEL_MAP) {
    const match = base.match(pattern);
    if (match) {
      let target = dialect === 'egyptian' ? egy : msa;
      target = target.replace(/\$(\d+)/g, (_, gIdx) => (match[Number(gIdx)] || '').trim());
      return (target.replace(/\s+/g, ' ').trim() + suffix).trim();
    }
  }

  // 2. Token-by-token dictionary + letter-by-letter acronym transliteration (handles e.g. "CN Drama", "NTV HD", "XYZ")
  if (!/^(al|el)\s+/i.test(base)) {
    const tokens = base.split(/\s+/).filter(Boolean);
    let tokenHits = 0;
    let untranslatedLatin = 0;
    const translatedTokens = tokens.map((tok) => {
      const res = transliterateToken(tok, dialect);
      if (res.translated) tokenHits++;
      else if (/[A-Za-z]{2,}/.test(tok) && !/^(FHD|UHD|4K|HD|SD|3D|HEVC)$/i.test(tok)) {
        untranslatedLatin++;
      }
      return res.value;
    });

    if (tokenHits > 0 && untranslatedLatin <= 1) {
      const joined = translatedTokens.join(' ').replace(/\s+/g, ' ').trim();
      if (/[\u0600-\u06FF]/.test(joined)) {
        return (joined + suffix).trim();
      }
    }
  }

  // 3. Fallback phrase replacement (for "al ..." / "el ..." prefixed names)
  const replacements = dialect === 'egyptian' ? WORD_REPLACEMENTS_EGY : WORD_REPLACEMENTS_MSA;
  let candidate = base;
  let hits = 0;
  for (const [re, ar] of replacements) {
    if (re.test(candidate)) {
      hits++;
      candidate = candidate.replace(re, ar);
    }
  }
  if (hits > 0 && /[\u0600-\u06FF]/.test(candidate)) {
    const remainingLatin = (candidate.match(/[A-Za-z]{2,}/g) || []).length;
    if (remainingLatin <= 1) {
      return (candidate.replace(/\s+/g, ' ').trim() + suffix).trim();
    }
  }

  return null;
}

export function getSmartSortRank(
  name: string,
  type: 'tv' | 'radio' = 'tv',
  category?: string
): { rank: number; category: string } {
  if (type === 'radio' || category === 'راديو') {
    return { rank: 120, category: 'راديو' };
  }

  const n = stripDecorativeWrappers(name).toLowerCase().trim();

  // Check specific sub-genres BEFORE broad network keywords (e.g., "الجزيرة الوثائقية", "ON دراما", "CBC سفرة", "beIN Sports الإخبارية")
  // 8. الوثائقية والعلمية (151-165)
  if (/وثائق|documentary|\bdoc\b|جيوغرافيك|nat\s*geo|national\s*geographic|ديسكفري|discovery|هيستوري|history|علمية|nature|animal|عالم\s*البحار|دي\s*دبليو\s*وثائق/.test(n)) {
    return { rank: 80, category: 'وثائقيات' };
  }

  // 9. الطبخ والأسرة (166-175)
  if (/طبخ|سفرة|سفره|sofra|فوود|فود|food|فتافيت|fatafeat|سميرة|samira|المطبخ|kitchen|شيف|chef|ست\s*البيت|أسرة|اسرة|family|موضة|fashion|جمال/.test(n)) {
    return { rank: 90, category: 'طبخ وأسرة' };
  }

  // 10. الأغاني والموسيقى (176+) — keep وناسة بيبي in kids!
  if (!/وناسة\s*بيبي|وناسه\s*بيبي|baby/.test(n) && /أغاني|اغاني|أغانى|موسيقى|موسيقي|music|مزيكا|mazzika|وناسة|وناسه|wanasah|روتانا\s*موسيقى|روتانا\s*كليب|rotana\s*music|rotana\s*clip|كليب|clip|شعبيات|شعبي|مولد|hits|طرب|tarab|ميوزك|أرابيكا|arabica|فري\s*تي\s*في|free\s*tv|ميلودي\s*هيتس|melody\s*hits|غنوة|غناء|نغم/.test(n)) {
    return { rank: 100, category: 'أغاني' };
  }

  // 7. الرياضية (131-150)
  if (/رياضة|رياضية|رياضيه|سبورت|سبورتس|كورة|كوره|sport|sports|bein|بي\s*إن|بي\s*ان|\bssc\b|اس\s*اس\s*سي|أون\s*تايم|اون\s*تايم|on\s*time|أون\s*سبورت|اون\s*سبورت|on\s*sport|أبوظبي\s*الرياضية|ابوظبي\s*الرياضية|ad\s*sport|الكاس|الكأس|alkass|دبي\s*الرياضية|dubai\s*sport|الأهلي|الاهلي|ahly|الزمالك|zamalek|النيل\s*للرياضة|nile\s*sport|\byas\b|ياس|eurosport|يوروسبورت|\bnba\b|\bwwe\b|مصارعة/.test(n)) {
    return { rank: 70, category: 'رياضة' };
  }

  // 3. الأطفال والكرتون (31-45)
  if (/سبيستون|spacetoon|mbc\s*3|mbc\s*الثالث|الثالثة|الثالثه|ام\s*بي\s*سي\s*3|إم\s*بي\s*سي\s*3|ام\s*بي\s*سي\s*الثالث|إم\s*بي\s*سي\s*الثالث|طيور|toyor|كراميش|karameesh|سي\s*ان\s*(?!ان)|cn\s*بالعرب|كرتون|كارتون|cartoon|\bcn\b(?!\s*news)|أطفال|اطفال|يمن\s*أطفال|يمن\s*اطفال|kids|baby|بيبي|وناسة\s*بيبي|وناسه\s*بيبي|ماجد|majid|ميكي|mickey|بطوط|توم|ديزني|disney|براعم|baraem|جيم|jeem|نيكلوديون|nick|بوب|pop|أجيال|ajyal|هدهد|hodhod|سمسم|semsem|كوكيز|كوكي|طها|taha|كيدز|فور\s*كيدز|5\s*كيدز/.test(n)) {
    return { rank: 30, category: 'أطفال' };
  }

  // 5. المسلسلات والدراما (71-100)
  if (/دراما|drama|مسلسلات|musalsalat|زي\s*ألوان|زي\s*الوان|zee\s*alwan|بانوراما\s*دراما|panorama\s*drama|حكايات|hekayat|ألفا\s*مسلسلات|مسلسل|series|تركية|هندية|توقيت\s*دراما|سي\s*بي\s*سي\s*دراما|cbc\s*drama|mbc\s*drama|dmc\s*drama|on\s*drama|أون\s*دراما|النهار\s*دراما|الحياة\s*دراما|صدى\s*البلد\s*دراما|القاهرة\s*والناس\s*\+2/.test(n)) {
    return { rank: 50, category: 'دراما' };
  }

  // 6. الأفلام (101-130): عربية أولاً (60) ثم أجنبية (61)
  if (/روتانا\s*سينما|rotana\s*cinema|روتانا\s*كلاسيك|rotana\s*classic|نايل\s*سينما|nile\s*cinema|ميلودي\s*أفلام|melody\s*aflam|بانوراما\s*فيلم|panorama\s*film|أرت\s*أفلام|art\s*aflam|سيما|cima|زي\s*أفلام|zee\s*aflam|أفلام\s*عربي|افلام\s*عربي|ماجستيك|كلاسيك|توك\s*توك|شاهد\s*أفلام|أفلام|افلام|aflam|سينما|cinema/.test(n)) {
    // Distinguish foreign brands that also say "cinema/movies"
    if (/fox|فوكس|mbc\s*2|mbc\s*max|mbc\s*action|ام\s*بي\s*سي\s*2|ماكس|أكشن|اكشن|hbo|اتش\s*بي\s*او|osn|star\s*movies|hollywood|هوليوود|bollywood|بوليود|mix|مكس|top\s*movies|توب\s*موفيز|dubai\s*one|دبي\s*ون/.test(n)) {
      return { rank: 61, category: 'أفلام' };
    }
    return { rank: 60, category: 'أفلام' };
  }
  if (/mbc\s*2|ام\s*بي\s*سي\s*2|إم\s*بي\s*سي\s*2|mbc\s*max|ام\s*بي\s*سي\s*ماكس|mbc\s*action|ام\s*بي\s*سي\s*أكشن|ام\s*بي\s*سي\s*اكشن|mbc\s*bollywood|fox\s*movies|فوكس\s*موفيز|dubai\s*one|دبي\s*ون|\bmix\b|مكس|movies?|film|films|action|أكشن|اكشن|\bhbo\b|اتش\s*بي\s*او|osn\s*movies|star\s*movies|cinemax|horror|رعب|scary|top\s*movies|توب\s*موفيز|b4u|hollywood|هوليوود|أفلام\s*أجنبي|افلام\s*اجنبي/.test(n)) {
    return { rank: 61, category: 'أفلام' };
  }

  // 1. القنوات الدينية (1-15) — تمييز قنوات القرآن الكريم
  if (/قرآن|قران|quran|العفاسي|afasy/.test(n)) {
    return { rank: 9, category: 'قرآن' };
  }
  if (/سنة\s*نبوية|سنه\s*نبويه|سنة|سنه|النبو|المجد|majd|اقرأ|اقرا|iqraa|الناس|alnas|الرسالة|resalah|الرحمة|rahma|الندى|nada|الفتح|fath|مكة|makkah|المدينة|مدينه|madina|إسلام|اسلام|islam|الهدى|huda|ديني|الصفا|safa|وصال|wesal|عثيمين|الإرث|الارث/.test(n)) {
    return { rank: 10, category: 'دينية' };
  }

  // 2. القنوات الإخبارية (16-30)
  if (/القاهرة\s*الإخبارية|القاهرة\s*الاخبارية|qahera\s*news|العربية|arabiya|الجزيرة|jazeera|الحدث|hadath|أخبار|اخبار|الإخبارية|الاخبارية|news|سكاي\s*نيوز|sky\s*news|\bsky\b|إكسترا|اكسترا|extra|\bbbc\b|بي\s*بي\s*سي|سي\s*ان\s*ان|\bcnn\b|france\s*24|فرانس|\brt\b|ار\s*تي|روسيا\s*اليوم|الغد|ghad|تي\s*ار\s*تي|\btrt\b|الحرة|hurra|الشرق|asharq|المملكة|بلومبرغ|bloomberg|cnbc|سي\s*ان\s*بي\s*سي|اورونيوز|euronews|النيل\s*للأخبار|nile\s*news|\bdw\b|دي\s*دبليو/.test(n)) {
    return { rank: 20, category: 'أخبار' };
  }

  // تعليمي
  if (/تعليم|مدرستنا|edu/.test(n)) {
    return { rank: 85, category: 'تعليمي' };
  }

  // 4. القنوات العامة والمنوعات (46-70)
  if (/الأولى|الاولى|الثانية|الثانيه|الفضائية\s*المصرية|mbc\s*1|ام\s*بي\s*سي\s*1|إم\s*بي\s*سي\s*1|mbc\s*4|mbc\s*5|mbc\s*masr|ام\s*بي\s*سي\s*مصر|إم\s*بي\s*سي\s*مصر|mbc\s*iraq|ام\s*بي\s*سي\s*عراق|\bon\b|أون|اون|\bdmc\b|دي\s*ام\s*سي|\bcbc\b|سي\s*بي\s*سي|الحياة|حياة|alhayat|النهار|nahar|المحور|mehwar|صدى\s*البلد|sada\s*el\s*balad|\bten\b|تن|القاهرة\s*والناس|الشمس|shams|النيل\s*لايف|nile\s*life|ماسبيرو|maspero|دبي|dubai|أبوظبي|ابوظبي|abu\s*dhabi|الشارقة|sharjah|روتانا\s*خليجية|روتانا|\blbc\b|ال\s*بي\s*سي|\bmtv\b|ام\s*تي\s*في|\botv\b|او\s*تي\s*في|الجديد|المنار|سوريا|الأردن|عمان|الكويت|البحرين|الوطن|نسمة|الحوار|الشرقية|المغربية|الجزائرية|تونس|منوعات|variety/.test(n)) {
    return { rank: 40, category: 'عام' };
  }

  // Fallback to existing category if already assigned manually
  if (category) {
    if (category === 'قرآن') return { rank: 9, category: 'قرآن' };
    if (category === 'دينية') return { rank: 10, category: 'دينية' };
    if (category === 'أخبار') return { rank: 20, category: 'أخبار' };
    if (category === 'أطفال') return { rank: 30, category: 'أطفال' };
    if (category === 'دراما') return { rank: 50, category: 'دراما' };
    if (category === 'أفلام' || category === 'أفلام عربية' || category === 'أفلام أجنبية') {
      return { rank: /[\u0600-\u06FF]/.test(name) ? 60 : 61, category };
    }
    if (category === 'رياضة') return { rank: 70, category: 'رياضة' };
    if (category === 'وثائقيات') return { rank: 80, category: 'وثائقيات' };
    if (category === 'تعليمي') return { rank: 85, category: 'تعليمي' };
    if (category === 'طبخ وأسرة') return { rank: 90, category: 'طبخ وأسرة' };
    if (category === 'أغاني') return { rank: 100, category: 'أغاني' };
  }

  return { rank: 110, category: category || 'عام' };
}

export function guessCategory(name: string): string {
  return getSmartSortRank(name, 'tv').category;
}

/**
 * Sorts channels according to the standard 10-group family receiver order:
 * 1. دينية  2. أخبار  3. أطفال  4. عامة ومنوعات  5. مسلسلات ودراما
 * 6. أفلام (عربية أولاً ثم أجنبية)  7. رياضية  8. وثائقية  9. طبخ وأسرة  10. أغاني
 * Preserves satellite grouping and keeps developer channel pinned last via caller.
 */
export function smartSortChannels(channels: Channel[], targetSatId: string): Channel[] {
  const bySat = new Map<string, Channel[]>();
  const satOrder: string[] = [];

  for (const ch of channels) {
    if (!bySat.has(ch.satelliteId)) {
      bySat.set(ch.satelliteId, []);
      satOrder.push(ch.satelliteId);
    }
    bySat.get(ch.satelliteId)!.push(ch);
  }

  const out: Channel[] = [];
  for (const satId of satOrder) {
    const list = bySat.get(satId)!;
    if (targetSatId !== 'all' && satId !== targetSatId) {
      out.push(...list);
      continue;
    }

    const devChannels = list.filter((c) => c.isDeveloperChannel);
    const regular = list
      .filter((c) => !c.isDeveloperChannel)
      .map((ch, idx) => {
        const info = getSmartSortRank(ch.name, ch.type, ch.category);
        return { ch: { ...ch, category: info.category }, rank: info.rank, idx };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
      .map((entry) => entry.ch);

    out.push(...regular, ...devChannels);
  }

  return out;
}
