import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { CELEBRATION_MS } from '../../constants/motion';

export interface LiteConfettiProps {
  visible: boolean;
  onComplete?: () => void;
  testID?: string;
}

const CONFETTI_COLORS = ['#0EA5E9', '#10B981', '#F59E0B', '#38BDF8', '#FFFFFF'] as const;

const PARTICLES = Array.from({ length: 24 }, (_, idx) => {
  const angle = -Math.PI + (idx / 23) * Math.PI;
  const radius = 70 + (idx % 4) * 32;
  return {
    id: idx,
    dx: Math.round(Math.cos(angle) * radius),
    dy: Math.round(Math.sin(angle) * radius - 36),
    rot: (idx % 2 === 0 ? 1 : -1) * (120 + (idx % 5) * 45),
    size: 7 + (idx % 3) * 2,
    delayMs: (idx % 4) * 35,
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
  };
});

const ConfettiParticle: React.FC<(typeof PARTICLES)[number]> = React.memo(({
  dx,
  dy,
  rot,
  size,
  delayMs,
  color,
}) => {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      delayMs,
      withTiming(1, { duration: CELEBRATION_MS - delayMs, easing: Easing.out(Easing.cubic) }),
    );
  }, [delayMs, progress]);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const opacity = p < 0.72 ? 1 : Math.max(0, 1 - (p - 0.72) / 0.28);
    return {
      opacity,
      transform: [
        { translateX: dx * p },
        { translateY: dy * p + 55 * p * p },
        { rotate: `${rot * p}deg` },
        { scale: 1 - p * 0.25 },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.particle,
        {
          width: size,
          height: size,
          borderRadius: size / 3,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
});

export const LiteConfetti: React.FC<LiteConfettiProps> = React.memo(({
  visible,
  onComplete,
  testID = 'lite-confetti',
}) => {
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!visible || reducedMotion || !onComplete) return;
    const timer = setTimeout(onComplete, CELEBRATION_MS);
    return () => clearTimeout(timer);
  }, [onComplete, reducedMotion, visible]);

  if (!visible || reducedMotion) {
    return null;
  }

  return (
    <View testID={testID} style={styles.overlay} pointerEvents="none" accessible={false}>
      {PARTICLES.map((particle) => (
        <ConfettiParticle key={particle.id} {...particle} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    zIndex: 20,
  },
  particle: {
    position: 'absolute',
  },
});
