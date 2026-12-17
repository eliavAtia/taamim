import { ImageSourcePropType } from 'react-native';
import { TROPE_SYMBOL_DATA_URIS, TropeSlug } from './tropeSymbolDataUris';

export type HybridImageSource = ImageSourcePropType | string;

export interface TropeAssetEntry {
  symbol: ImageSourcePropType;
  word: ImageSourcePropType;
}

/**
 * Resolves either a local static `require(...)` asset or a remote/relative URL
 * served from the backend API into a valid React Native `ImageSourcePropType`.
 */
export function resolveHybridImageSource(
  source?: HybridImageSource | null,
  apiBaseUrl?: string,
): ImageSourcePropType | undefined {
  if (!source) return undefined;

  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return undefined;
    if (/^https?:\/\//i.test(trimmed)) {
      return { uri: trimmed };
    }
    if (apiBaseUrl) {
      return { uri: `${apiBaseUrl}${trimmed.startsWith('/') ? '' : '/'}${trimmed}` };
    }
    return { uri: trimmed };
  }

  return source;
}

/**
 * Local-First Registry of HD Trope Graphics (Moroccan Cantillation)
 * Standardized 28 trope categories with isolated symbols and full-word illustrations.
 */
export const TROPE_ASSETS: Record<TropeSlug, TropeAssetEntry> = {
  'atnach': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['atnach'] },
    word: require('../../assets/tropes/atnach-word.png'),
  },
  'azla': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['azla'] },
    word: require('../../assets/tropes/azla-word.png'),
  },
  'azla-gerish': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['azla-gerish'] },
    word: require('../../assets/tropes/azla-gerish-word.png'),
  },
  'darga': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['darga'] },
    word: require('../../assets/tropes/darga-word.png'),
  },
  'gerish': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['gerish'] },
    word: require('../../assets/tropes/gerish-word.png'),
  },
  'kadma': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['kadma'] },
    word: require('../../assets/tropes/kadma-word.png'),
  },
  'karnei-para': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['karnei-para'] },
    word: require('../../assets/tropes/karnei-para-word.png'),
  },
  'maarich': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['maarich'] },
    word: require('../../assets/tropes/maarich-word.png'),
  },
  'pasek': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['pasek'] },
    word: require('../../assets/tropes/pasek-word.png'),
  },
  'pashta': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['pashta'] },
    word: require('../../assets/tropes/pashta-word.png'),
  },
  'pazer-gadol': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['pazer-gadol'] },
    word: require('../../assets/tropes/pazer-gadol-word.png'),
  },
  'revia': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['revia'] },
    word: require('../../assets/tropes/revia-word.png'),
  },
  'segolta': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['segolta'] },
    word: require('../../assets/tropes/segolta-word.png'),
  },
  'shalshelet': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['shalshelet'] },
    word: require('../../assets/tropes/shalshelet-word.png'),
  },
  'shnei-gerishin': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['shnei-gerishin'] },
    word: require('../../assets/tropes/shnei-gerishin-word.png'),
  },
  'shofar-holech': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['shofar-holech'] },
    word: require('../../assets/tropes/shofar-holech-word.png'),
  },
  'shofar-mehupach': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['shofar-mehupach'] },
    word: require('../../assets/tropes/shofar-mehupach-word.png'),
  },
  'sof-pasuk': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['sof-pasuk'] },
    word: require('../../assets/tropes/sof-pasuk-word.png'),
  },
  'talsha': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['talsha'] },
    word: require('../../assets/tropes/talsha-word.png'),
  },
  'tarha': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['tarha'] },
    word: require('../../assets/tropes/tarha-word.png'),
  },
  'tevir': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['tevir'] },
    word: require('../../assets/tropes/tevir-word.png'),
  },
  'trei-kadmin': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['trei-kadmin'] },
    word: require('../../assets/tropes/trei-kadmin-word.png'),
  },
  'trei-taamei': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['trei-taamei'] },
    word: require('../../assets/tropes/trei-taamei-word.png'),
  },
  'yerach-ben-yomo': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['yerach-ben-yomo'] },
    word: require('../../assets/tropes/yerach-ben-yomo-word.png'),
  },
  'yetiv': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['yetiv'] },
    word: require('../../assets/tropes/yetiv-word.png'),
  },
  'zakef-gadol': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['zakef-gadol'] },
    word: require('../../assets/tropes/zakef-gadol-word.png'),
  },
  'zakef-katan': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['zakef-katan'] },
    word: require('../../assets/tropes/zakef-katan-word.png'),
  },
  'zarqa': {
    symbol: { uri: TROPE_SYMBOL_DATA_URIS['zarqa'] },
    word: require('../../assets/tropes/zarqa-word.png'),
  },
};

/**
 * Normalizes Hebrew string by stripping Niqqud and Cantillation marks
 */
function cleanHebrew(str: string): string {
  return str.normalize('NFC').replace(/[\u0591-\u05C7]/g, '').trim();
}

/**
 * Maps Hebrew trope names or aliases to asset slug
 */
const HEBREW_NAME_TO_SLUG: Record<string, TropeSlug> = {
  'מאריך': 'maarich',
  'מארך': 'maarich',
  'מירכא': 'maarich',
  'טרחא': 'tarha',
  'תרחא': 'tarha',
  'טפחא': 'tarha',
  'אתנח': 'atnach',
  'אתנחתא': 'atnach',
  'סוף פסוק': 'sof-pasuk',
  'שופר מהפך': 'shofar-mehupach',
  'שופר מהופך': 'shofar-mehupach',
  'מהפך': 'shofar-mehupach',
  'קדמא': 'kadma',
  'קדמא שופר מהופך': 'shofar-mehupach',
  'פשטא': 'pashta',
  'זקף קטן': 'zakef-katan',
  'זקף קטון': 'zakef-katan',
  'זקף גדול': 'zakef-gadol',
  'יתיב': 'yetiv',
  'תרי קדמין': 'trei-kadmin',
  'שופר הולך': 'shofar-holech',
  'מקף שופר הולך': 'shofar-holech',
  'מונח': 'shofar-holech',
  'רביע': 'revia',
  'רביעי': 'revia',
  'דרגא': 'darga',
  'תביר': 'tevir',
  'דרגא תביר': 'tevir',
  'אזלא גריש': 'azla-gerish',
  'אזלא': 'azla',
  'קדמא ואזלא': 'azla',
  'גרש': 'gerish',
  'גריש': 'gerish',
  'תרסא': 'gerish',
  'שני גרשיים': 'shnei-gerishin',
  'שני גרישין': 'shnei-gerishin',
  'גרישין': 'shnei-gerishin',
  'גרשיים': 'shnei-gerishin',
  'תלשא': 'talsha',
  'תלישא': 'talsha',
  'תלישא גדולה': 'talsha',
  'תלישא קטנה': 'talsha',
  'תרי טעמי': 'trei-taamei',
  'זרקא': 'zarqa',
  'סגולתא': 'segolta',
  'סגול': 'segolta',
  'פזר גדול': 'pazer-gadol',
  'פזר': 'pazer-gadol',
  'פסיק': 'pasek',
  'פסק': 'pasek',
  'שלשלת': 'shalshelet',
  'קרני פרה': 'karnei-para',
  'ירח בן יומו': 'yerach-ben-yomo',
  'מאריך טרחא אתנח': 'atnach',
  'מאריך תרחא אתנח': 'atnach',
  'מאריך טרחא סוף פסוק': 'sof-pasuk',
  'מאריך תרחא סוף פסוק': 'sof-pasuk',
};

/**
 * Helper to resolve trope asset entry from name, slug, or key
 */
export function getTropeAssets(nameOrSlug?: string): TropeAssetEntry | undefined {
  if (!nameOrSlug) return undefined;

  // Direct slug match
  if (nameOrSlug in TROPE_ASSETS) {
    return TROPE_ASSETS[nameOrSlug as TropeSlug];
  }

  // Lowercase & dashed match
  const normalizedSlug = nameOrSlug.toLowerCase().replace(/\s+/g, '-');
  if (normalizedSlug in TROPE_ASSETS) {
    return TROPE_ASSETS[normalizedSlug as TropeSlug];
  }

  // Clean Hebrew lookup
  const cleanName = cleanHebrew(nameOrSlug);
  const matchedSlug = HEBREW_NAME_TO_SLUG[cleanName] ?? HEBREW_NAME_TO_SLUG[nameOrSlug];
  if (matchedSlug && TROPE_ASSETS[matchedSlug]) {
    return TROPE_ASSETS[matchedSlug];
  }

  return undefined;
}

export function getAllSupportedTropeSlugs(): TropeSlug[] {
  return Object.keys(TROPE_ASSETS) as TropeSlug[];
}

