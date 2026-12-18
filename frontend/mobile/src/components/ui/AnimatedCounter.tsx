import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  TextInput,
  TextStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { CARD_SPRING, FEEDBACK_MS } from '../../constants/motion';

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

export interface AnimatedCounterProps {
  value: number;
  prefix?: string;
  suffix?: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = React.memo(({
  value,
  prefix = '',
  suffix = '',
  style,
  testID,
  accessibilityLabel,
}) => {
  const reducedMotion = useReducedMotion();
  const isNativeUiThread = Platform.OS !== 'web' && !process.env.JEST_WORKER_ID;
  const previousValueRef = useRef(value);
  const animatedValue = useSharedValue(value);
  const popScale = useSharedValue(1);
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    const previousValue = previousValueRef.current;
    previousValueRef.current = value;

    if (previousValue === value) {
      return;
    }

    if (!reducedMotion) {
      popScale.value = withSequence(
        withSpring(1.1, CARD_SPRING),
        withSpring(1, CARD_SPRING),
      );
    }

    if (isNativeUiThread) {
      animatedValue.value = reducedMotion
        ? value
        : withTiming(value, { duration: FEEDBACK_MS, easing: Easing.out(Easing.cubic) });
      return;
    }

    if (reducedMotion || process.env.JEST_WORKER_ID || typeof requestAnimationFrame !== 'function') {
      setDisplayValue(value);
      return;
    }

    const startTime = Date.now();
    let frameId = 0;
    const step = () => {
      const progress = Math.min(1, (Date.now() - startTime) / FEEDBACK_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(previousValue + (value - previousValue) * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [animatedValue, isNativeUiThread, popScale, reducedMotion, value]);

  const animatedTextProps = useAnimatedProps(() => ({
    text: `${prefix}${Math.round(animatedValue.value)}${suffix}`,
  }) as any);

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: popScale.value }],
  }));

  if (isNativeUiThread) {
    return (
      <AnimatedTextInput
        testID={testID}
        editable={false}
        underlineColorAndroid="transparent"
        defaultValue={`${prefix}${value}${suffix}`}
        animatedProps={animatedTextProps}
        accessibilityLabel={accessibilityLabel ?? `${prefix}${value}${suffix}`}
        style={[styles.nativeInput, style, scaleStyle]}
      />
    );
  }

  return (
    <Animated.Text
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={[style, scaleStyle]}
    >
      {`${prefix}${displayValue}${suffix}`}
    </Animated.Text>
  );
});

const styles = StyleSheet.create({
  nativeInput: {
    padding: 0,
    margin: 0,
    includeFontPadding: false,
  },
});
