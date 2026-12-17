import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import {
  requestRecordingPermissionsAsync,
  useAudioRecorder,
} from 'expo-audio';
import { FreeWordChallengeTrope } from '@taamim/shared-types';
import { FreeWordChallengeGame } from './FreeWordChallengeGame';
import { API_ENDPOINTS } from '../../config/api';

const mockPrepare = jest.fn().mockResolvedValue(undefined);
const mockRecord = jest.fn();
const mockStop = jest.fn().mockResolvedValue(undefined);

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } },
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioRecorder: jest.fn(),
  useAudioPlayer: () => ({ play: jest.fn(), seekTo: jest.fn() }),
  useAudioPlayerStatus: () => ({ playing: false }),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-david', totalXp: 120 },
    syncUserStats: jest.fn(),
  }),
}));

const SAMPLE_TROPES: FreeWordChallengeTrope[] = [
  {
    tropeId: 'seed-taam-zaqef-qaton',
    nameHebrew: 'זקף קטון',
    nameEnglish: 'Zaqef Qaton',
    symbolSlug: 'zakef-katan',
    referenceRecordingId: 'ref-zakef',
    reminderAudioUrl: '/audio/reference-recordings/ref-zakef/file',
    durationMs: 1100,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'טעם קצר: מומלץ לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.',
    hasMultiVariantReference: true,
    isShortTrope: true,
  },
  {
    tropeId: 'seed-taam-revia',
    nameHebrew: 'רביע',
    nameEnglish: 'Revia',
    symbolSlug: 'revia',
    referenceRecordingId: 'ref-revia',
    reminderAudioUrl: '/audio/reference-recordings/ref-revia/file',
    durationMs: 1500,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'בחר מילה בת 2–4 הברות וסיים את הסלסול על ההברה המרכזית.',
    hasMultiVariantReference: true,
    isShortTrope: false,
  },
];

describe('FreeWordChallengeGame', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'ios';
    (useAudioRecorder as jest.Mock).mockReturnValue({
      prepareToRecordAsync: mockPrepare,
      record: mockRecord,
      stop: mockStop,
      uri: 'file:///tmp/free-word-attempt.m4a',
    });
    (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('shows trope name and inline symbol in Active Recall mode without auto-rendering audio until reminder is requested', async () => {
    const screen = await render(
      <FreeWordChallengeGame onBack={jest.fn()} initialTropes={SAMPLE_TROPES} />,
    );

    expect(screen.getByText('אתגר המילה החופשית')).toBeTruthy();
    expect(screen.getByText('זקף קטון')).toBeTruthy();
    expect(screen.getByTestId('free-word-trope-symbol').props.source).toEqual({
      uri: expect.stringMatching(/^data:image\/png;base64,/),
    });

    expect(screen.queryByLabelText('נגן תזכורת')).toBeNull();
    expect(screen.getByTestId('free-word-reminder-toggle')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('free-word-reminder-toggle'));
    expect(screen.getByLabelText('נגן תזכורת')).toBeTruthy();
  });

  it('supports prompt chips and custom word display above the voice recorder', async () => {
    const screen = await render(
      <FreeWordChallengeGame onBack={jest.fn()} initialTropes={SAMPLE_TROPES} />,
    );

    expect(screen.getByText('קרא את שמך בטעם')).toBeTruthy();
    expect(screen.getByText('בחר מילה בת 2–4 הברות')).toBeTruthy();

    const input = screen.getByTestId('free-word-custom-input');
    await fireEvent.changeText(input, 'אליאב');

    expect(screen.getByTestId('free-word-preview-card')).toBeTruthy();
    expect(screen.getAllByText('אליאב').length).toBeGreaterThanOrEqual(1);

    await fireEvent.press(screen.getByText('בחר מילה בת 2–4 הברות'));
    await fireEvent.press(screen.getByText('בְּרֵאשִׁית'.normalize('NFC')));
    expect(screen.getByTestId('free-word-custom-input').props.value).toBe('בְּרֵאשִׁית'.normalize('NFC'));
  });

  it('sends challengeMode=free_word, updates streak/score on evaluation, and advances to next trope', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          attemptId: 'att-fw-1',
          accuracyScore: 86,
          pitchAccuracy: 89,
          timingAccuracy: 92,
          isPassed: true,
          feedbackTier: 'excellent',
          challengeMode: 'free_word',
          feedbackHebrew: 'מצוין!',
          xpEarned: 17,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          attemptId: 'att-fw-2',
          accuracyScore: 52,
          pitchAccuracy: 55,
          timingAccuracy: 80,
          isPassed: false,
          feedbackTier: 'retry',
          primaryIssue: 'alignment',
          challengeMode: 'free_word',
          refinementHintHebrew: 'בטעם קצר זה כדאי לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.',
          feedbackHebrew: 'ננסה שוב.',
          xpEarned: 5,
        }),
      }) as any;

    const screen = await render(
      <FreeWordChallengeGame onBack={jest.fn()} initialTropes={SAMPLE_TROPES} />,
    );

    await fireEvent.changeText(screen.getByTestId('free-word-custom-input'), 'אליאב');

    // Passing attempt
    await fireEvent.press(screen.getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        API_ENDPOINTS.audio.evaluate,
        expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
      );
      expect(screen.getByLabelText('רצף 1')).toBeTruthy();
      expect(screen.getByLabelText('1 הצלחות מתוך 1')).toBeTruthy();
    });

    const submittedFormData = (global.fetch as jest.Mock).mock.calls[0][1].body as FormData;
    const readFormField = (name: string) =>
      typeof (submittedFormData as any).get === 'function'
        ? (submittedFormData as any).get(name)
        : ((submittedFormData as any)._parts ?? []).find(([k]: [string]) => k === name)?.[1];
    expect(readFormField('challengeMode')).toBe('free_word');
    expect(readFormField('tropeId')).toBe('seed-taam-zaqef-qaton');
    expect(readFormField('customWordHebrew')).toBe('אליאב');

    // Failed attempt resets streak
    await fireEvent.press(screen.getByLabelText('התחלת הקלטת הטעם'));
    await waitFor(() => expect(mockRecord).toHaveBeenCalledTimes(2));
    await fireEvent.press(screen.getByLabelText('עצירת הקלטה ושליחה לבדיקה'));

    await waitFor(() => {
      expect(screen.getByLabelText('רצף 0')).toBeTruthy();
      expect(screen.getByLabelText('1 הצלחות מתוך 2')).toBeTruthy();
    });

    // Advance to next trope
    await fireEvent.press(screen.getByTestId('free-word-next-button'));
    expect(screen.getByText('רביע')).toBeTruthy();
    expect(screen.queryByLabelText('נגן תזכורת')).toBeNull();
  });
});
