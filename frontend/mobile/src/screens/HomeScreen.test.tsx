import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { fireEvent, render, within } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { writeCourseProgress } from '../utils/courseProgress';
import { HomeScreen } from './HomeScreen';

const mockFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  Paths: { document: 'document' },
  File: class {
    name: string;
    constructor(_directory: string, fileName: string) { this.name = fileName; }
    get exists() { return mockFiles.has(this.name); }
    create() { mockFiles.set(this.name, ''); }
    textSync() { return mockFiles.get(this.name); }
    writeSync(value: string) { mockFiles.set(this.name, value); }
  },
}));

jest.mock('./PracticeScreen', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return {
    PracticeScreen: ({ part, onFinished, onBack }: { part: number; onFinished: () => void; onBack: () => void }) => (
      <>
        <Text>{`חלק פתוח ${part}`}</Text>
        <TouchableOpacity onPress={onFinished}><Text>סיום חלק בבדיקה</Text></TouchableOpacity>
        <TouchableOpacity onPress={onBack}><Text>חזרה בבדיקה</Text></TouchableOpacity>
      </>
    ),
  };
});

jest.mock('../components/exercise/FreeWordChallengeGame', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return {
    FreeWordChallengeGame: ({ onBack }: { onBack: () => void }) => (
      <>
        <Text>אתגר המילה החופשית פתוח</Text>
        <TouchableOpacity onPress={onBack}><Text>חזרה מהאתגר בבדיקה</Text></TouchableOpacity>
      </>
    ),
  };
});

const demoId = 'seed-user-david-001';

const Demo = () => {
  const { user, loginAsDemo } = useAuth();
  return user ? <HomeScreen /> : <TouchableOpacity onPress={loginAsDemo}><Text>דמו לבדיקה</Text></TouchableOpacity>;
};

const openDemo = async () => {
  const screen = await render(<AuthProvider><Demo /></AuthProvider>);
  await fireEvent.press(screen.getByText('דמו לבדיקה'));
  return screen;
};

beforeEach(() => mockFiles.clear());

it('updates the same lesson after each part and restores part 3 after reopening', async () => {
  const first = await openDemo();
  for (const part of [1, 2]) {
    const name = `מאריך וטרחא, היכרות, ${part - 1} מתוך 3 חלקים הושלמו`;
    expect(first.getAllByLabelText(name)).toHaveLength(1);
    await fireEvent.press(first.getByLabelText(name));
    await fireEvent.press(first.getByRole('button', { name: part === 1 ? 'התחלת שיעור' : 'המשך לשיעור' }));
    expect(first.getByText(`חלק פתוח ${part}`)).toBeTruthy();
    await fireEvent.press(first.getByText('סיום חלק בבדיקה'));
    await fireEvent.press(first.getByText('חזרה בבדיקה'));
  }
  await first.unmount();

  const reopened = await openDemo();
  const lesson = reopened.getByLabelText('מאריך וטרחא, היכרות, 2 מתוך 3 חלקים הושלמו');
  await fireEvent.press(lesson);
  expect(reopened.getByText('2/3')).toBeTruthy();
  await fireEvent.press(reopened.getByRole('button', { name: 'המשך לשיעור' }));
  expect(reopened.getByText('חלק פתוח 3')).toBeTruthy();
});

it('opens part 2 of a two-part lesson from its single map node and keeps completed lessons accessible', async () => {
  writeCourseProgress(demoId, {
    parts: { '1-11': 1 },
    lessons: Array.from({ length: 10 }, (_, index) => `1-${index + 1}`),
  });
  const screen = await openDemo();
  expect(screen.getByLabelText('מאריך וטרחא, היכרות, 3 מתוך 3 חלקים הושלמו, השיעור הושלם')).toBeTruthy();
  const name = 'רצפים בפסוק, תרגול, 1 מתוך 2 חלקים הושלמו';
  expect(screen.getAllByLabelText(name)).toHaveLength(1);
  await fireEvent.press(screen.getByLabelText(name));
  expect(screen.getByText('1/2')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'המשך לשיעור' }));
  expect(screen.getByText('חלק פתוח 2')).toBeTruthy();
});

it('changes the pinned unit in both scroll directions and shows lesson details only after selection', async () => {
  const screen = await openDemo();
  const path = screen.getByTestId('learning-path');
  const banner = within(screen.getByTestId('visible-unit'));
  expect(banner.getByText('טעמי סוף פסוק')).toBeTruthy();
  expect(within(path).getByLabelText('תחילת יחידה 2, שופר מהפך ופשטא')).toBeTruthy();
  expect(screen.getByLabelText('120 נקודות ניסיון')).toBeTruthy();
  expect(screen.getByLabelText('3 ימי רצף')).toBeTruthy();
  expect(screen.getByLabelText('5 לבבות נותרו')).toBeTruthy();
  expect(screen.queryByText('מאריך וטרחא')).toBeNull();
  await fireEvent.scroll(path, { nativeEvent: { contentOffset: { x: 0, y: 1200 } } });
  expect(banner.queryByText('טעמי סוף פסוק')).toBeNull();
  expect(banner.getByText('שופר מהפך ופשטא')).toBeTruthy();
  await fireEvent.scroll(path, { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(banner.getByText('טעמי סוף פסוק')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('מאריך וטרחא, היכרות, 0 מתוך 3 חלקים הושלמו'));
  expect(screen.getByText('מאריך וטרחא')).toBeTruthy();
  expect(screen.getByText('0/3')).toBeTruthy();
  expect(screen.queryByText('חלק פתוח 1')).toBeNull();
  await fireEvent.press(screen.getByLabelText('מאריך במוקד, תרגול, 0 מתוך 3 חלקים הושלמו, נעול'));
  expect(screen.getByText('השלימו את השיעורים הקודמים כדי לפתוח את השיעור הזה.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'התחלת שיעור' })).toBeNull();
  await fireEvent.press(screen.getByLabelText('סגירת פרטי השיעור'));
  expect(screen.queryByText('0/3')).toBeNull();
});
