import { ImageSourcePropType } from 'react-native';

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
export const TROPE_ASSETS: Record<string, TropeAssetEntry> = {
  'atnach': {
    symbol: require('../../assets/tropes/atnach-symbol.png'),
    word: require('../../assets/tropes/atnach-word.png'),
  },
  'azla': {
    symbol: require('../../assets/tropes/azla-symbol.png'),
    word: require('../../assets/tropes/azla-word.png'),
  },
  'azla-gerish': {
    symbol: require('../../assets/tropes/azla-gerish-symbol.png'),
    word: require('../../assets/tropes/azla-gerish-word.png'),
  },
  'darga': {
    symbol: require('../../assets/tropes/darga-symbol.png'),
    word: require('../../assets/tropes/darga-word.png'),
  },
  'gerish': {
    symbol: require('../../assets/tropes/gerish-symbol.png'),
    word: require('../../assets/tropes/gerish-word.png'),
  },
  'kadma': {
    symbol: require('../../assets/tropes/kadma-symbol.png'),
    word: require('../../assets/tropes/kadma-word.png'),
  },
  'karnei-para': {
    symbol: require('../../assets/tropes/karnei-para-symbol.png'),
    word: require('../../assets/tropes/karnei-para-word.png'),
  },
  'maarich': {
    symbol: require('../../assets/tropes/maarich-symbol.png'),
    word: require('../../assets/tropes/maarich-word.png'),
  },
  'pasek': {
    symbol: require('../../assets/tropes/pasek-symbol.png'),
    word: require('../../assets/tropes/pasek-word.png'),
  },
  'pashta': {
    symbol: require('../../assets/tropes/pashta-symbol.png'),
    word: require('../../assets/tropes/pashta-word.png'),
  },
  'pazer-gadol': {
    symbol: require('../../assets/tropes/pazer-gadol-symbol.png'),
    word: require('../../assets/tropes/pazer-gadol-word.png'),
  },
  'revia': {
    symbol: require('../../assets/tropes/revia-symbol.png'),
    word: require('../../assets/tropes/revia-word.png'),
  },
  'segolta': {
    symbol: require('../../assets/tropes/segolta-symbol.png'),
    word: require('../../assets/tropes/segolta-word.png'),
  },
  'shalshelet': {
    symbol: require('../../assets/tropes/shalshelet-symbol.png'),
    word: require('../../assets/tropes/shalshelet-word.png'),
  },
  'shnei-gerishin': {
    symbol: require('../../assets/tropes/shnei-gerishin-symbol.png'),
    word: require('../../assets/tropes/shnei-gerishin-word.png'),
  },
  'shofar-holech': {
    symbol: require('../../assets/tropes/shofar-holech-symbol.png'),
    word: require('../../assets/tropes/shofar-holech-word.png'),
  },
  'shofar-mehupach': {
    symbol: require('../../assets/tropes/shofar-mehupach-symbol.png'),
    word: require('../../assets/tropes/shofar-mehupach-word.png'),
  },
  'sof-pasuk': {
    symbol: require('../../assets/tropes/sof-pasuk-symbol.png'),
    word: require('../../assets/tropes/sof-pasuk-word.png'),
  },
  'talsha': {
    symbol: require('../../assets/tropes/talsha-symbol.png'),
    word: require('../../assets/tropes/talsha-word.png'),
  },
  'tarha': {
    symbol: require('../../assets/tropes/tarha-symbol.png'),
    word: require('../../assets/tropes/tarha-word.png'),
  },
  'tevir': {
    symbol: require('../../assets/tropes/tevir-symbol.png'),
    word: require('../../assets/tropes/tevir-word.png'),
  },
  'trei-kadmin': {
    symbol: require('../../assets/tropes/trei-kadmin-symbol.png'),
    word: require('../../assets/tropes/trei-kadmin-word.png'),
  },
  'trei-taamei': {
    symbol: require('../../assets/tropes/trei-taamei-symbol.png'),
    word: require('../../assets/tropes/trei-taamei-word.png'),
  },
  'yerach-ben-yomo': {
    symbol: require('../../assets/tropes/yerach-ben-yomo-symbol.png'),
    word: require('../../assets/tropes/yerach-ben-yomo-word.png'),
  },
  'yetiv': {
    symbol: require('../../assets/tropes/yetiv-symbol.png'),
    word: require('../../assets/tropes/yetiv-word.png'),
  },
  'zakef-gadol': {
    symbol: require('../../assets/tropes/zakef-gadol-symbol.png'),
    word: require('../../assets/tropes/zakef-gadol-word.png'),
  },
  'zakef-katan': {
    symbol: require('../../assets/tropes/zakef-katan-symbol.png'),
    word: require('../../assets/tropes/zakef-katan-word.png'),
  },
  'zarqa': {
    symbol: require('../../assets/tropes/zarqa-symbol.png'),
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
const HEBREW_NAME_TO_SLUG: Record<string, string> = {
  'מאריך': 'maarich',
  'מארך': 'maarich',
  'תרחא': 'tarha',
  'טרחא': 'tarha',
  'אתנח': 'atnach',
  'אתנחתא': 'atnach',
  'סוף פסוק': 'sof-pasuk',
  'שופר מהפך': 'shofar-mehupach',
  'מהפך': 'shofar-mehupach',
  'פשטא': 'pashta',
  'זקף קטן': 'zakef-katan',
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
  'אזלא גריש': 'azla-gerish',
  'אזלא': 'azla',
  'קדמא ואזלא': 'azla',
  'גרש': 'gerish',
  'גריש': 'gerish',
  'שני גרשיים': 'shnei-gerishin',
  'גרשיים': 'shnei-gerishin',
  'תלשא': 'talsha',
  'תלישא': 'talsha',
  'תרי טעמי': 'trei-taamei',
  'זרקא': 'zarqa',
  'סגולתא': 'segolta',
  'סגול': 'segolta',
  'פזר גדול': 'pazer-gadol',
  'פזר': 'pazer-gadol',
  'פסיק': 'pasek',
  'שלשלת': 'shalshelet',
  'קרני פרה': 'karnei-para',
  'ירח בן יומו': 'yerach-ben-yomo',
};

/**
 * Helper to resolve trope asset entry from name, slug, or key
 */
export function getTropeAssets(nameOrSlug?: string): TropeAssetEntry | undefined {
  if (!nameOrSlug) return undefined;

  // Direct slug match
  if (TROPE_ASSETS[nameOrSlug]) {
    return TROPE_ASSETS[nameOrSlug];
  }

  // Lowercase & dashed match
  const normalizedSlug = nameOrSlug.toLowerCase().replace(/\s+/g, '-');
  if (TROPE_ASSETS[normalizedSlug]) {
    return TROPE_ASSETS[normalizedSlug];
  }

  // Clean Hebrew lookup
  const cleanName = cleanHebrew(nameOrSlug);
  const matchedSlug = HEBREW_NAME_TO_SLUG[cleanName] ?? HEBREW_NAME_TO_SLUG[nameOrSlug];
  if (matchedSlug && TROPE_ASSETS[matchedSlug]) {
    return TROPE_ASSETS[matchedSlug];
  }

  return undefined;
}

