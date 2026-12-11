import React from 'react';
import { Platform } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { VoicePracticePanel } from './VoicePracticePanel';
import { API_ENDPOINTS } from '../../config/api';

const mockPrepare = jest.fn().mockResolvedValue(undefined);
const mockRecord = jest.fn();
const mockStop = jest.fn().mockResolvedValue(undefined);

const mockRecorderInstance = {
  prepareToRecordAsync: mockPrepare,
  record: mockRecord,
  stop: mockStop,
  uri: 'file:///tmp/user-attempt.m4a',
};

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } },
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioRecorder: jest.fn(),
  useAudioPlayer: () => ({ play: jest.fn(), seekTo: jest.fn() }),
  useAudioPlayerStatus: () => ({ playing: false }),
}));

describe('VoicePracticePanel', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'ios';
    (useAudioRecorder as jest.Mock).mockReturnValue(mockRecorderInstance);
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        attemptId: 'attempt-42',
        accuracyScore: 93,
        pitchAccuracy: 95,
        timingAccuracy: 90,
        isPassed: true,
        feedbackHebrew: 'ביצוע מצוין!',
        xpEarned: 19,
        userContour: {
          points: [{ timestampMs: 0, semitoneRel: 0 }],
          tonicF0Hz: 140,
          durationMs: 1200,
        },
      }),
    }) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('records native audio, uploads to POST /audio/evaluate, and renders Hebrew DTW feedback', async () => {
    const onEvaluated = jest.fn();

    const { getByLabelText, getByText } = await render(
      <VoicePracticePanel
        userId="user-david"
        referenceRecordingId="taam-sound-maarich"
        referencePoints={[{ timestampMs: 0, semitoneRel: 0 }]}
        durationMs={1200}
        onEvaluated={onEvaluated}
      />,
    );

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));

    await waitFor(() => {
      expect(requestRecordingPermissionsAsync).toHaveBeenCalledTimes(1);
      expect(setAudioModeAsync).toHaveBeenCalledWith({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      expect(mockPrepare).toHaveBeenCalledTimes(1);
      expect(mockRecord).toHaveBeenCalledTimes(1);
    });

    await fireEvent.press(getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(mockStop).toHaveBeenCalledTimes(1);
      expect(setAudioModeAsync).toHaveBeenCalledWith({
        allowsRecording: false,
        playsInSilentMode: true,
      });
      expect(global.fetch).toHaveBeenCalledWith(
        API_ENDPOINTS.audio.evaluate,
        expect.objectContaining({
          method: 'POST',
          body: expect.any(FormData),
        }),
      );
      expect(getByText('93%')).toBeTruthy();
      expect(getByText('ביצוע מצוין!')).toBeTruthy();
      expect(onEvaluated).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 'attempt-42', xpEarned: 19 }),
      );
    });
  });

  it('shows Hebrew permission error when microphone access is denied', async () => {
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });

    const { getByLabelText, getByText } = await render(
      <VoicePracticePanel
        userId="user-david"
        referenceRecordingId="taam-sound-maarich"
      />,
    );

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));

    await waitFor(() => {
      expect(getByText('נדרשת הרשאת מיקרופון כדי להקליט ולבדוק את הנגינה')).toBeTruthy();
      expect(mockRecord).not.toHaveBeenCalled();
    });
  });
});
