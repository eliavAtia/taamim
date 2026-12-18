import React from 'react';
import { processColor } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { useReducedMotion } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { TactileButton } from './TactileButton';
import { SegmentedProgressRing } from './SegmentedProgressRing';
import { AudioWaveBars } from './AudioWaveBars';
import { LiteConfetti } from './LiteConfetti';

describe('Motion & Visual Feedback UI Primitives', () => {
  const mockedUseReducedMotion = useReducedMotion as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseReducedMotion.mockReturnValue(false);
  });

  it('TactileButton fires onPress + hapticPressLight when enabled and blocks when disabled', async () => {
    const onPress = jest.fn();
    const screen = await render(
      <TactileButton label="המשך" onPress={onPress} />,
    );

    const btn = screen.getByRole('button', { name: 'המשך' });
    await fireEvent(btn, 'pressIn');
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

    await fireEvent.press(btn);
    expect(onPress).toHaveBeenCalledTimes(1);

    await screen.rerender(<TactileButton label="המשך" onPress={onPress} disabled />);
    const disabledBtn = screen.getByRole('button', { name: 'המשך' });
    expect(disabledBtn).toBeDisabled();
    await fireEvent(disabledBtn, 'pressIn');
    await fireEvent.press(disabledBtn);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('SegmentedProgressRing renders exact segment count and fills completedSegments cleanly', async () => {
    const screen = await render(
      <SegmentedProgressRing
        segments={3}
        completedSegments={2}
        state="active"
        activeColor="#0369A1"
      />,
    );

    const segments = screen.getAllByTestId(/^progress-ring-segment-/);
    expect(segments).toHaveLength(3);
    const getStrokeColor = (seg: any) =>
      typeof seg.props.stroke === 'object' && seg.props.stroke !== null
        ? seg.props.stroke.payload
        : seg.props.stroke;
    expect(getStrokeColor(segments[0])).toBe(processColor('#0369A1'));
    expect(getStrokeColor(segments[1])).toBe(processColor('#0369A1'));
    expect(getStrokeColor(segments[2])).toBe(processColor('transparent'));
    expect(screen.getByTestId('progress-ring-active-pulse')).toBeTruthy();
  });

  it('SegmentedProgressRing disables active pulse under Reduced Motion', async () => {
    mockedUseReducedMotion.mockReturnValue(true);
    const screen = await render(
      <SegmentedProgressRing segments={3} completedSegments={2} state="active" />,
    );
    expect(screen.queryByTestId('progress-ring-active-pulse')).toBeNull();
  });

  it('AudioWaveBars renders 4 symmetrical bars in both playing and recording modes', async () => {
    const screen = await render(
      <AudioWaveBars testID="wave-bars" active mode="playing" />,
    );
    const wave = screen.getByTestId('wave-bars');
    expect(wave.props.children).toHaveLength(4);

    await screen.rerender(
      <AudioWaveBars testID="wave-bars" active mode="recording" metering={0.75} />,
    );
    expect(screen.getByTestId('wave-bars').props.children).toHaveLength(4);
  });

  it('LiteConfetti renders particles when visible', async () => {
    const screen = await render(<LiteConfetti visible />);
    expect(screen.getByTestId('lite-confetti')).toBeTruthy();
  });

  it('LiteConfetti hides completely under Reduced Motion', async () => {
    mockedUseReducedMotion.mockReturnValue(true);
    const screen = await render(<LiteConfetti visible />);
    expect(screen.queryByTestId('lite-confetti')).toBeNull();
  });
});

