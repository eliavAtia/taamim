import { withSequence, withTiming } from 'react-native-reanimated';

/**
 * Central Motion Presets & Timing Tokens (Expo Go & Web compatible, 60fps UI-thread safe).
 * Spring configs intentionally specify physics ONLY (never mix stiffness/damping with duration).
 */
export const PRESS_SPRING = { stiffness: 600, damping: 32 } as const;
export const CARD_SPRING = { stiffness: 320, damping: 26 } as const;
export const RING_TIMING = { duration: 450 } as const;

export const PRESS_SCALE_MIN = 0.95;
export const PRESS_SCALE_MAX = 0.98;
export const PRESS_SCALE_DEFAULT = 0.96;

export const clampPressScale = (scale = PRESS_SCALE_DEFAULT): number =>
  Math.min(PRESS_SCALE_MAX, Math.max(PRESS_SCALE_MIN, scale));

export const MICRO_MS = 120;
export const TRANSITION_MS = 220;
export const FEEDBACK_MS = 260;
export const CELEBRATION_MS = 750;
export const EVAL_SPINNER_DELAY_MS = 200;

export const SHAKE_OFFSETS = [-6, 6, -4, 4, 0] as const;

/**
 * Builds a gentle 2-cycle horizontal shake (~240ms total), returning 0 when Reduce Motion is enabled.
 */
export function createGentleShakeSequence(reducedMotion: boolean): number {
  if (reducedMotion) {
    return 0;
  }

  return withSequence(
    withTiming(-6, { duration: 48 }),
    withTiming(6, { duration: 48 }),
    withTiming(-4, { duration: 48 }),
    withTiming(4, { duration: 48 }),
    withTiming(0, { duration: 48 }),
  );
}
