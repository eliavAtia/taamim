import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import {
  hapticError,
  hapticPressLight,
  hapticSelect,
  hapticSoft,
  hapticSuccess,
  hapticWarning,
  isHapticsRecordingActive,
  setHapticsRecordingActive,
} from './haptics';

describe('safe haptics wrapper', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    setHapticsRecordingActive(false);
    (Platform as { OS: string }).OS = 'ios';
  });

  afterEach(() => {
    setHapticsRecordingActive(false);
    (Platform as { OS: string }).OS = originalOs;
  });

  it('swallows promise rejections safely (e.g. Web Vibration API unsupported/rejected)', async () => {
    (Haptics.impactAsync as jest.Mock).mockRejectedValueOnce(new Error('Vibration blocked'));
    (Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('Unsupported'));
    (Haptics.selectionAsync as jest.Mock).mockImplementationOnce(() => {
      throw new Error('Sync failure');
    });

    expect(() => hapticPressLight()).not.toThrow();
    expect(() => hapticSuccess()).not.toThrow();
    expect(() => hapticSelect()).not.toThrow();

    await Promise.resolve();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
  });

  it('suppresses all haptic calls while microphone recording is active', () => {
    setHapticsRecordingActive(true);
    expect(isHapticsRecordingActive()).toBe(true);

    hapticPressLight();
    hapticSelect();
    hapticSuccess();
    hapticWarning();
    hapticError();
    hapticSoft();

    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();

    setHapticsRecordingActive(false);
    expect(isHapticsRecordingActive()).toBe(false);
    hapticSuccess();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
  });

  it('uses performAndroidHapticsAsync on Android taps so no extra VIBRATE permission is required', () => {
    (Platform as { OS: string }).OS = 'android';
    hapticPressLight();
    expect(Haptics.performAndroidHapticsAsync).toHaveBeenCalledWith(Haptics.AndroidHaptics.Virtual_Key);
  });
});
