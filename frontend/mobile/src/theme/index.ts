import { Platform } from 'react-native';
import { colors } from './colors';
import { typography } from './typography';
import { spacing, borderRadius, shadows } from './spacing';
import { presets } from './presets';

const layoutDirection = Platform.OS === 'web'
  ? { ltr: { writingDirection: 'ltr' }, rtl: { writingDirection: 'rtl' } } as const
  : { ltr: { direction: 'ltr' }, rtl: { direction: 'rtl' } } as const;

export const theme = {
  colors,
  typography,
  spacing,
  borderRadius,
  shadows,
  presets,
  layoutDirection,
} as const;

export type Theme = typeof theme;

export * from './colors';
export * from './typography';
export * from './spacing';
export * from './presets';
export default theme;
