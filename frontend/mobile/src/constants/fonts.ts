import { Platform } from 'react-native';

/**
 * Typography Constants for Biblical Hebrew and Cantillation Marks (טעמי המקרא)
 * Uses native built-in Hebrew/Cantillation fonts on iOS ('Arial Hebrew') and Android ('serif')
 * so it never crashes with 'Unrecognized font family' in Expo Go.
 */
export const FONTS = {
  // Cantillation-compatible font with proper mark positioning
  CANTILLATION: Platform.select({
    ios: 'Arial Hebrew',
    android: 'serif',
    default: '"SBL Hebrew", "Ezra SIL", "Times New Roman", serif',
  }) as string,
  // System Hebrew font fallbacks
  HEBREW_REGULAR: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default: 'System',
  }) as string,
  HEBREW_BOLD: Platform.select({
    ios: 'System',
    android: 'sans-serif-medium',
    default: 'System',
  }) as string,
};
