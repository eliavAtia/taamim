import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import {
  requestRecordingPermissionsAsync,
  useAudioPlayerStatus,
  useAudioRecorder,
} from 'expo-audio';
import { FreeWordLessonScreen } from './FreeWordLessonScreen';
import { API_ENDPOINTS } from '../config/api';
import {
  CURRICULUM_UNITS,
  FREE_WORD_LESSON_SEQUENCE,
  UNIT_1_FREE_WORD_LESSON_ID,
} from '../utils/lessonBuilder';

const mockPrepare = jest.fn().mockResolvedValue(undefined);
const mockRecord = jest.fn();
const mockStop = jest.fn().mockResolvedValue(undefined);
const mockAudioPlay = jest.fn();

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } },
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioRecorder: jest.fn(),
  useAudioPlayer: () => ({ play: mockAudioPlay, pause: jest.fn(), seekTo: jest.fn(), replace: jest.fn() }),
  useAudioPlayerStatus: jest.fn(() => ({ playing: false })),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'seed-user-david-001', totalXp: 120 },
    syncUserStats: jest.fn(),
  }),
}));

const readFormField = (formData: FormData, name: string) =>
  typeof (formData as any).get === 'function'
    ? (formData as any).get(name)
    : ((formData as any)._parts ?? []).find(([k]: [string]) => k === name)?.[1];

describe('FreeWordLessonScreen (Unit 1, Lesson 5)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'ios';
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, error: 'preload error' });
    (useAudioRecorder as jest.Mock).mockReturnValue({
      prepareToRecordAsync: mockPrepare,
      record: mockRecord,
      stop: mockStop,
      uri: 'file:///tmp/free-word-lesson.m4a',
    });
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('defines exact 6-exercise sequence in Unit 1 at position 5 with stable ID', () => {
    expect(FREE_WORD_LESSON_SEQUENCE.map((step) => step.tropeNameHebrew)).toEqual([
      'מאריך',
      'טרחא',
      'מאריך',
      'טרחא',
      'טרחא',
      'מאריך',
    ]);
    const unit1 = CURRICULUM_UNITS[0];
    expect(unit1.lessons[4]).toMatchObject({
      id: UNIT_1_FREE_WORD_LESSON_ID,
      title: 'המילה החופשית',
      kind: 'free_word',
      parts: 1,
    });
    expect(unit1.lessons[5]).toMatchObject({
      id: 5,
      title: 'אתנח וסוף פסוק',
    });
  });

  it('walks all 6 exercises sequentially, tracks completed exercises, omits customWordHebrew when empty, and completes once', async () => {
    const fetchMock = jest.fn(async (url: string) => {
      if (url === API_ENDPOINTS.taamim.list) {
        return {
          ok: true,
          json: async () => [
            {
              id: 'seed-taam-maarich',
              nameHebrew: 'מאריך',
              taamSound: { id: 'taam-sound-maarich', audioUrl: '/audio/reference-recordings/taam-sound-maarich/file', durationMs: 950 },
            },
            {
              id: 'seed-taam-tarha',
              nameHebrew: 'טרחא',
              taamSound: { id: 'taam-sound-tarha', audioUrl: '/audio/reference-recordings/taam-sound-tarha/file', durationMs: 1100 },
            },
          ],
        };
      }
      if (url === API_ENDPOINTS.audio.evaluate) {
        return {
          ok: true,
          json: async () => ({
            attemptId: 'att-fw-lesson',
            accuracyScore: 88,
            pitchAccuracy: 90,
            timingAccuracy: 91,
            isPassed: true,
            feedbackTier: 'excellent',
            challengeMode: 'free_word',
            feedbackHebrew: 'כל הכבוד! ניגון יפה ומדויק.',
            xpEarned: 15,
          }),
        };
      }
      return { ok: false, json: async () => null };
    });
    global.fetch = fetchMock as any;

    const onBack = jest.fn();
    const onFinished = jest.fn();

    const screen = await render(
      <FreeWordLessonScreen
        unitId={1}
        lessonId={UNIT_1_FREE_WORD_LESSON_ID}
        onBack={onBack}
        onFinished={onFinished}
      />,
    );

    // No auto-play on mount, no text input required, and no pre-tap playback/recording error banner
    expect(mockAudioPlay).not.toHaveBeenCalled();
    expect(screen.queryByTestId('free-word-custom-input')).toBeNull();
    expect(screen.getByLabelText('השמע תזכורת לניגון')).toBeTruthy();
    expect(screen.queryByText(/לא הצלחנו|לא ניתן/)).toBeNull();

    // Optional inspiration chips switch hint copy only
    expect(screen.getByTestId('free-word-inspiration-title').props.children).toBe('אפשר להתחיל בשם שלך');
    await fireEvent.press(screen.getByTestId('free-word-inspiration-chip-חיה'));
    expect(screen.getByTestId('free-word-inspiration-title').props.children).toBe('אפשר לבחור שם של חיה');

    const expectedTropes = ['מאריך', 'טרחא', 'מאריך', 'טרחא', 'טרחא', 'מאריך'];

    for (let i = 0; i < expectedTropes.length; i += 1) {
      expect(screen.getByTestId('free-word-lesson-counter').props.children).toBe(`תרגיל ${i + 1} מתוך 6`);
      expect(screen.getByTestId('free-word-lesson-trope-name').props.children).toBe(expectedTropes[i]);
      expect(screen.getByTestId('free-word-lesson-progress-bar').props.accessibilityValue.now).toBe(i);

      await fireEvent.press(screen.getByLabelText('התחלת הקלטת הטעם'));
      await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(i + 1));
      await fireEvent.press(screen.getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

      await waitFor(() => {
        expect(screen.getByTestId('voice-result-tier')).toBeTruthy();
        expect(screen.getByTestId('free-word-lesson-continue')).toBeTruthy();
      });

      // Double-evaluation/click check: progress increments only once per completed step
      expect(screen.getByTestId('free-word-lesson-progress-bar').props.accessibilityValue.now).toBe(i + 1);

      await fireEvent.press(screen.getByTestId('free-word-lesson-continue'));
    }

    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(screen.getByText('השיעור הושלם')).toBeTruthy();

    // Verify all 6 evaluation requests sent challengeMode=free_word and omitted customWordHebrew
    const evalCalls = fetchMock.mock.calls.filter(([url]) => url === API_ENDPOINTS.audio.evaluate);
    expect(evalCalls).toHaveLength(6);
    for (const [, init] of evalCalls) {
      const formData = (init as any).body as FormData;
      expect(readFormField(formData, 'challengeMode')).toBe('free_word');
      expect(readFormField(formData, 'customWordHebrew')).toBeNull();
    }
  });

  it('keeps user on the same exercise on retry or network failure, and does not complete on early back', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          attemptId: 'att-retry',
          accuracyScore: 48,
          pitchAccuracy: 52,
          timingAccuracy: 78,
          isPassed: false,
          feedbackTier: 'retry',
          primaryIssue: 'pitch',
          feedbackHebrew: 'ננסה שוב בקצב רגוע.',
        }),
      })
      .mockRejectedValueOnce(new Error('Network down'));
    global.fetch = fetchMock as any;

    const onBack = jest.fn();
    const onFinished = jest.fn();
    const screen = await render(
      <FreeWordLessonScreen
        unitId={1}
        lessonId={UNIT_1_FREE_WORD_LESSON_ID}
        onBack={onBack}
        onFinished={onFinished}
      />,
    );

    // Retry response keeps exercise 1 and 0 completed exercises
    await fireEvent.press(screen.getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(screen.getByTestId('voice-result-tier').props.children).toBe('💪 כמעט! ננסה שוב');
    });
    expect(screen.getByTestId('free-word-lesson-counter').props.children).toBe('תרגיל 1 מתוך 6');
    expect(screen.getByTestId('free-word-lesson-progress-bar').props.accessibilityValue.now).toBe(0);
    expect(screen.queryByTestId('free-word-lesson-continue')).toBeNull();

    // Network failure also keeps exercise 1 and shows error
    await fireEvent.press(screen.getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(screen.getByText('לא ניתן היה לשלוח את ההקלטה לשרת. בדוק את החיבור ונסה שוב.')).toBeTruthy();
    });
    expect(screen.getByTestId('free-word-lesson-counter').props.children).toBe('תרגיל 1 מתוך 6');

    // Early close never calls onFinished
    await fireEvent.press(screen.getByTestId('free-word-lesson-close'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onFinished).not.toHaveBeenCalled();
  });
});
