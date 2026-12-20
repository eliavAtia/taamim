import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PracticeScreen } from './PracticeScreen';

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, deductHeart: jest.fn(), syncUserStats: jest.fn() }),
}));

jest.mock('../components/exercise/ExerciseLayout', () => ({
  ExerciseLayout: ({ children, buttonDisabled, buttonLabel, onAction, scrollable }: {
    children: React.ReactNode;
    buttonDisabled: boolean;
    buttonLabel: string;
    onAction: () => void;
    scrollable: boolean;
  }) => {
    const { Text, TouchableOpacity, View } = require('react-native');
    return (
      <View testID={scrollable ? 'scrolling-exercise' : 'fixed-exercise'}>
        {children}
        <TouchableOpacity accessibilityRole="button" disabled={buttonDisabled} onPress={onAction}>
          <Text>{buttonLabel}</Text>
        </TouchableOpacity>
      </View>
    );
  },
}));

jest.mock('../components/exercise/VoicePracticePanel', () => ({
  resolveFeedbackTier: (result: { isPassed?: boolean; accuracyScore?: number }) =>
    result?.isPassed ? ((result.accuracyScore ?? 85) >= 80 ? 'excellent' : 'good') : 'retry',
  VoicePracticePanel: ({ onAttemptStarted, onEvaluated, referenceBeforePracticeUrl }: {
    onAttemptStarted: () => void;
    onEvaluated: (result: { isPassed: boolean }) => void;
    referenceBeforePracticeUrl?: string;
  }) => {
    const { Text, TouchableOpacity } = require('react-native');
    return (
      <>
        {referenceBeforePracticeUrl && <Text>{`השמעת ייחוס ${referenceBeforePracticeUrl}`}</Text>}
        <TouchableOpacity onPress={onAttemptStarted}><Text>התחלת ניסיון</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => onEvaluated({ isPassed: false })}><Text>ניסיון לא עבר</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => onEvaluated({ isPassed: true })}><Text>ניסיון עבר</Text></TouchableOpacity>
      </>
    );
  },
}));

jest.mock('../components/exercise/AudioPlayerButton', () => ({
  AudioPlayerButton: () => {
    const { Text } = require('react-native');
    return <Text>נגן הקלטה</Text>;
  },
}));

it('requires a passing recording on the fixed intro screen and resets the gate on retry', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{
      nameHebrew: 'מאריך',
      taamSound: { id: 'maarich-reference', audioUrl: '/reference' },
      taamSamples: [{ id: 'maarich-sample', audioUrl: '/sample' }],
    }],
  });
  try {
    const screen = await render(<PracticeScreen
      title="מאריך בכמה מילים" unitId={1} lessonId={1} part={2} partCount={3}
      lessonKind="intro" onBack={jest.fn()} onFinished={jest.fn()}
    />);
    await waitFor(() => expect(screen.getByText('ניסיון לא עבר')).toBeTruthy());
    const next = () => screen.getByRole('button', { name: 'המשך לזיהוי' });
    expect(screen.getByTestId('fixed-exercise')).toBeTruthy();
    expect(screen.getByText('השמעת ייחוס /reference')).toBeTruthy();
    expect(screen.queryByText('נגן הקלטה')).toBeNull();
    expect(next()).toBeDisabled();
    await fireEvent.press(screen.getByText('ניסיון לא עבר'));
    expect(next()).toBeDisabled();
    await fireEvent.press(screen.getByText('ניסיון עבר'));
    expect(next()).toBeEnabled();
    await fireEvent.press(screen.getByText('התחלת ניסיון'));
    expect(next()).toBeDisabled();
    await fireEvent.press(screen.getByText('ניסיון עבר'));
    await fireEvent.press(next());
    expect(screen.getByTestId('scrolling-exercise')).toBeTruthy();
  } finally {
    global.fetch = originalFetch;
  }
});

it('shows only symbol choices in the listening exercise', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{
      nameHebrew: 'מאריך',
      taamSound: { id: 'maarich-reference', audioUrl: '/reference' },
    }],
  });
  try {
    const screen = await render(<PracticeScreen
      title="מאריך במוקד" unitId={1} lessonId={2} part={1} partCount={3}
      lessonKind="practice" onBack={jest.fn()} onFinished={jest.fn()}
    />);
    await waitFor(() => expect(screen.getByText('איזה סימן מתאים לטעם ששמעת?')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'סימן 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'סימן 2' })).toBeTruthy();
    expect(screen.queryByText('מאריך')).toBeNull();
    expect(screen.queryByText('טרחא')).toBeNull();
  } finally {
    global.fetch = originalFetch;
  }
});
