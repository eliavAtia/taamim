import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

let recordingActive = false;

/**
 * Marks whether the microphone is actively recording so haptics never trigger mid-recording
 * (iOS suppresses the Taptic Engine during recording/dictation anyway).
 */
export function setHapticsRecordingActive(active: boolean): void {
  recordingActive = Boolean(active);
}

export function isHapticsRecordingActive(): boolean {
  return recordingActive;
}

function safeFire(action: () => Promise<unknown> | void): void {
  if (recordingActive) return;
  try {
    const maybePromise = action();
    if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
      void (maybePromise as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Ignore unsupported browser Vibration API / headless runtime errors
  }
}

export function hapticPressLight(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key);
    }
    return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  });
}

export function hapticSelect(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick);
    }
    return Haptics.selectionAsync();
  });
}

export function hapticSuccess(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm);
    }
    return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  });
}

export function hapticWarning(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click);
    }
    return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  });
}

export function hapticError(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject);
    }
    return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  });
}

export function hapticSoft(): void {
  safeFire(() => {
    if (Platform.OS === 'android' && typeof Haptics.performAndroidHapticsAsync === 'function') {
      return Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click);
    }
    return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
  });
}
