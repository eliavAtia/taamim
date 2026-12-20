import React from 'react';
import { Platform } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import {
  VoicePracticePanel,
  resolveCoachingHintHebrew,
  resolveFeedbackTier,
} from './VoicePracticePanel';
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

  it('renders good tier sky-blue pass card with subtle refinementHintHebrew tip', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        attemptId: 'attempt-good',
        accuracyScore: 72,
        pitchAccuracy: 78,
        timingAccuracy: 88,
        isPassed: true,
        feedbackTier: 'good',
        primaryIssue: 'alignment',
        refinementHintHebrew: 'הקפד להשלים את סיום הטעם בקצב יציב.',
        feedbackHebrew: 'כל הכבוד, עברת בהצלחה!',
        xpEarned: 14,
      }),
    });

    const { getByLabelText, getByTestId, getByText } = await render(
      <VoicePracticePanel userId="user-david" referenceRecordingId="taam-sound-maarich" />,
    );

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(getByTestId('voice-result-tier').props.children).toBe('✓ עברת בהצלחה!');
      expect(getByText('72%')).toBeTruthy();
      expect(getByText('הקפד להשלים את סיום הטעם בקצב יציב.')).toBeTruthy();
    });
  });

  it('renders supportive retry card with localized fallback hint when primaryIssue is direction', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        attemptId: 'attempt-retry',
        accuracyScore: 51,
        pitchAccuracy: 60,
        timingAccuracy: 90,
        isPassed: false,
        feedbackTier: 'retry',
        primaryIssue: 'direction',
        feedbackHebrew: 'כיוון המנגינה הפוך מהטעם.',
        xpEarned: 5,
      }),
    });

    const { getByLabelText, getByTestId, getByText } = await render(
      <VoicePracticePanel userId="user-david" referenceRecordingId="taam-sound-maarich" />,
    );

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(getByTestId('voice-result-tier').props.children).toBe('💪 כמעט! ננסה שוב');
      expect(getByText('51%')).toBeTruthy();
      expect(getByText('התחל והמשך באותו כיוון עלייה וירידה כמו בחזן.')).toBeTruthy();
    });
  });

  it('derives tier and fallback coaching hints safely when feedbackTier is undefined', () => {
    expect(
      resolveFeedbackTier({
        attemptId: '1',
        accuracyScore: 86,
        pitchAccuracy: 88,
        timingAccuracy: 90,
        isPassed: true,
        feedbackHebrew: 'יפה מאוד!',
      }),
    ).toBe('excellent');

    const derivedGood = resolveFeedbackTier({
      attemptId: '2',
      accuracyScore: 70,
      pitchAccuracy: 74,
      timingAccuracy: 85,
      isPassed: true,
      feedbackHebrew: 'עברת!',
    });
    expect(derivedGood).toBe('good');

    const retryHint = resolveCoachingHintHebrew(
      {
        attemptId: '3',
        accuracyScore: 45,
        pitchAccuracy: 50,
        timingAccuracy: 70,
        isPassed: false,
        primaryIssue: 'too_short',
        feedbackHebrew: 'קצר מדי',
      },
      'retry',
    );
    expect(retryHint).toContain('לשיר את הטעם במלואו');
  });

  it('calls onAttemptStarted and unlocks example audio after evaluation while keeping 3-tier result card', async () => {
    const onAttemptStarted = jest.fn();
    const { getByLabelText, getByText, queryByLabelText, queryByText, getByTestId } = await render(
      <VoicePracticePanel
        userId="user-david"
        referenceRecordingId="maarich-verse-08"
        referenceBeforePracticeUrl="/audio/reference-recordings/taam-sound-maarich/file"
        exampleAfterEvaluationUrl="/audio/reference-recordings/maarich-verse-08/file"
        onAttemptStarted={onAttemptStarted}
      />,
    );

    expect(getByLabelText('השמע את הטעם')).toBeTruthy();
    expect(queryByLabelText('השמעת הדוגמה')).toBeNull();
    expect(queryByText(/לא הצלחנו|לא ניתן/)).toBeNull();

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));
    expect(onAttemptStarted).toHaveBeenCalledTimes(1);
    expect(queryByLabelText('השמעת הדוגמה')).toBeNull();

    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(getByTestId('voice-result-tier').props.children).toBe('👏 ביצוע מצוין!');
      expect(getByText('93%')).toBeTruthy();
      expect(getByLabelText('השמעת הדוגמה')).toBeTruthy();
    });
  });

  it('renders a calm neutral card without 0% badge when primaryIssue is too_short', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        attemptId: 'attempt-short',
        accuracyScore: 0,
        pitchAccuracy: 0,
        timingAccuracy: 0,
        isPassed: false,
        feedbackTier: 'retry',
        primaryIssue: 'too_short',
        refinementHintHebrew: 'נסה לשיר את הטעם במלואו ובקול ברור קרוב יותר למיקרופון.',
        feedbackHebrew: 'לא זוהה קול ברור או מספק. נסה לשיר את הטעם במלואו קרוב יותר למיקרופון.',
        xpEarned: 0,
      }),
    });

    const { getByLabelText, getByTestId, getByText, queryByText } = await render(
      <VoicePracticePanel userId="user-david" referenceRecordingId="taam-sound-atnah" />,
    );

    await fireEvent.press(getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(getByTestId('voice-result-tier').props.children).toBe('לא נקלט מספיק קול');
      expect(getByText('נסה לשיר את הטעם במלואו ובקול ברור קרוב יותר למיקרופון.')).toBeTruthy();
      expect(queryByText('0%')).toBeNull();
      expect(queryByText('💪 כמעט! ננסה שוב')).toBeNull();
      expect(queryByText(/דיוק צליל 0%/)).toBeNull();
    });
  });
});
