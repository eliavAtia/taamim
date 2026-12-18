import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { theme } from '../../theme';

export type AudioWaveMode = 'playing' | 'recording';

export interface AudioWaveBarsProps {
  active: boolean;
  mode?: AudioWaveMode;
  metering?: number; // Optional live amplitude in [0, 1]
  color?: string;
  height?: number;
  barWidth?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SYMMETRIC_RATIOS = [0.55, 1.0, 0.78, 0.6] as const;

interface WaveBarProps {
  ratio: number;
  delayMs: number;
  active: boolean;
  mode: AudioWaveMode;
  metering?: number;
  color: string;
  height: number;
  barWidth: number;
  reducedMotion: boolean;
}

const WaveBar: React.FC<WaveBarProps> = React.memo(({
  ratio,
  delayMs,
  active,
  mode,
  metering,
  color,
  height,
  barWidth,
  reducedMotion,
}) => {
  const scaleY = useSharedValue(0.28);

  useEffect(() => {
    cancelAnimation(scaleY);
    if (!active) {
      scaleY.value = withTiming(0.28, { duration: 140 });
      return;
    }

    if (reducedMotion) {
      scaleY.value = Math.max(0.35, ratio * 0.78);
      return;
    }

    if (mode === 'recording' && typeof metering === 'number' && Number.isFinite(metering)) {
      const clamped = Math.max(0, Math.min(1, metering));
      const target = Math.max(0.28, Math.min(1, (0.3 + clamped * 0.7) * ratio));
      scaleY.value = withTiming(target, { duration: 90 });
      return;
    }

    const cycleMs = mode === 'recording' ? 280 : 340;
    scaleY.value = withDelay(
      delayMs,
      withRepeat(
        withSequence(
          withTiming(ratio, { duration: cycleMs }),
          withTiming(0.3, { duration: cycleMs }),
        ),
        -1,
        false,
      ),
    );

    return () => {
      cancelAnimation(scaleY);
    };
  }, [active, delayMs, metering, mode, ratio, reducedMotion, scaleY]);

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: scaleY.value }],
  }));

  return (
    <Animated.View
      style={[
        styles.bar,
        {
          width: barWidth,
          height,
          borderRadius: barWidth / 2,
          backgroundColor: color,
        },
        barStyle,
      ]}
    />
  );
});

export const AudioWaveBars: React.FC<AudioWaveBarsProps> = React.memo(({
  active,
  mode = 'playing',
  metering,
  color = theme.colors.primaryDark,
  height = 18,
  barWidth = 3,
  style,
  testID,
}) => {
  const reducedMotion = useReducedMotion();

  return (
    <View
      testID={testID}
      accessible={false}
      style={[styles.container, { height }, style]}
    >
      {SYMMETRIC_RATIOS.map((ratio, index) => (
        <WaveBar
          key={index}
          ratio={ratio}
          delayMs={index * 70}
          active={active}
          mode={mode}
          metering={metering}
          color={color}
          height={height}
          barWidth={barWidth}
          reducedMotion={reducedMotion}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  bar: {
    alignSelf: 'center',
  },
});
