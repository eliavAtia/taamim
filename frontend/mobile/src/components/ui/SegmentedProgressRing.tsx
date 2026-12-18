import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { RING_TIMING } from '../../constants/motion';
import { theme } from '../../theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

export type ProgressRingState = 'active' | 'completed' | 'locked' | 'default';

export interface SegmentedProgressRingProps {
  size?: number;
  width?: number;
  height?: number;
  strokeWidth?: number;
  segments?: number;
  completedSegments?: number;
  state?: ProgressRingState;
  activeColor?: string;
  completedColor?: string;
  trackColor?: string;
  lockedColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function buildEllipseSegmentPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  index: number,
  totalSegments: number,
): { d: string; arcLength: number } {
  // Approximate total ellipse perimeter (Ramanujan)
  const h = Math.pow(rx - ry, 2) / Math.pow(rx + ry, 2);
  const perimeter = Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));

  if (totalSegments <= 1) {
    // Full ellipse as two 180-degree arcs starting from top
    const topY = (cy - ry).toFixed(2);
    const botY = (cy + ry).toFixed(2);
    const cxStr = cx.toFixed(2);
    const rxStr = rx.toFixed(2);
    const ryStr = ry.toFixed(2);
    return {
      d: `M ${cxStr} ${topY} A ${rxStr} ${ryStr} 0 1 1 ${cxStr} ${botY} A ${rxStr} ${ryStr} 0 1 1 ${cxStr} ${topY}`,
      arcLength: perimeter + 2,
    };
  }

  const gapDeg = 12;
  const segDeg = 360 / totalSegments - gapDeg;
  const startDeg = -90 + gapDeg / 2 + index * (360 / totalSegments);
  const endDeg = startDeg + segDeg;
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;

  const sx = (cx + rx * Math.cos(startRad)).toFixed(2);
  const sy = (cy + ry * Math.sin(startRad)).toFixed(2);
  const ex = (cx + rx * Math.cos(endRad)).toFixed(2);
  const ey = (cy + ry * Math.sin(endRad)).toFixed(2);
  const largeArc = segDeg > 180 ? 1 : 0;

  return {
    d: `M ${sx} ${sy} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 ${largeArc} 1 ${ex} ${ey}`,
    arcLength: perimeter * (segDeg / 360) + 4,
  };
}

interface EllipticalSegmentProps {
  index: number;
  d: string;
  arcLength: number;
  strokeWidth: number;
  isFilled: boolean;
  fillColor: string;
  emptyColor: string;
  reducedMotion: boolean;
}

const EllipticalSegment: React.FC<EllipticalSegmentProps> = React.memo(({
  index,
  d,
  arcLength,
  strokeWidth,
  isFilled,
  fillColor,
  emptyColor,
  reducedMotion,
}) => {
  const fillProgress = useSharedValue(isFilled ? 1 : 0);

  useEffect(() => {
    const target = isFilled ? 1 : 0;
    fillProgress.value = reducedMotion ? target : withTiming(target, RING_TIMING);
  }, [fillProgress, isFilled, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: arcLength * (1 - fillProgress.value),
  }));

  return (
    <>
      <Path
        d={d}
        fill="none"
        stroke={emptyColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <AnimatedPath
        testID={`progress-ring-segment-${index}`}
        d={d}
        fill="none"
        stroke={isFilled ? fillColor : 'transparent'}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={[arcLength, arcLength]}
        animatedProps={animatedProps}
      />
    </>
  );
});

interface RingSegmentProps {
  index: number;
  cx: number;
  cy: number;
  radius: number;
  strokeWidth: number;
  segmentArc: number;
  circumference: number;
  rotationDeg: number;
  isFilled: boolean;
  fillColor: string;
  emptyColor: string;
  reducedMotion: boolean;
}

const RingSegment: React.FC<RingSegmentProps> = React.memo(({
  index,
  cx,
  cy,
  radius,
  strokeWidth,
  segmentArc,
  circumference,
  rotationDeg,
  isFilled,
  fillColor,
  emptyColor,
  reducedMotion,
}) => {
  const fillProgress = useSharedValue(isFilled ? 1 : 0);

  useEffect(() => {
    const target = isFilled ? 1 : 0;
    fillProgress.value = reducedMotion ? target : withTiming(target, RING_TIMING);
  }, [fillProgress, isFilled, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: segmentArc * (1 - fillProgress.value),
  }));

  return (
    <>
      <Circle
        cx={cx}
        cy={cy}
        r={radius}
        rotation={rotationDeg}
        originX={cx}
        originY={cy}
        fill="none"
        stroke={emptyColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={[segmentArc, Math.max(0, circumference - segmentArc)]}
      />
      <AnimatedCircle
        testID={`progress-ring-segment-${index}`}
        cx={cx}
        cy={cy}
        r={radius}
        rotation={rotationDeg}
        originX={cx}
        originY={cy}
        fill="none"
        stroke={isFilled ? fillColor : 'transparent'}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={[segmentArc, circumference]}
        animatedProps={animatedProps}
      />
    </>
  );
});

export const SegmentedProgressRing: React.FC<SegmentedProgressRingProps> = React.memo(({
  size = 66,
  width,
  height,
  strokeWidth = 4,
  segments = 3,
  completedSegments = 0,
  state = 'default',
  activeColor = theme.colors.primaryDark,
  completedColor = theme.colors.successDark,
  trackColor = theme.colors.primarySoft,
  lockedColor = theme.colors.locked,
  style,
  testID,
}) => {
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0);

  const isElliptical = typeof width === 'number' && typeof height === 'number';
  const boxWidth = isElliptical ? width : size;
  const boxHeight = isElliptical ? height : size;
  const safeSegments = Math.max(1, segments);
  const center = size / 2;
  const radius = Math.max(4, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;
  const gapPx = safeSegments > 1 ? 7 : 0;
  const segmentArc = Math.max(2, circumference / safeSegments - gapPx);
  const gapAngleOffset = ((gapPx / 2) / Math.max(1, circumference)) * 360;

  useEffect(() => {
    if (state === 'active' && !reducedMotion) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 950 }),
          withTiming(0, { duration: 950 }),
        ),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => {
      cancelAnimation(pulse);
    };
  }, [pulse, reducedMotion, state]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.35 - pulse.value * 0.25,
    transform: [{ scale: 1 + pulse.value * 0.14 }],
  }));

  const fillColor = state === 'completed' ? completedColor : activeColor;
  const emptyColor = state === 'locked' ? lockedColor : trackColor;

  return (
    <View testID={testID} style={[styles.container, { width: boxWidth, height: boxHeight }, style]} pointerEvents="none">
      {state === 'active' && !reducedMotion && (
        <Animated.View
          testID="progress-ring-active-pulse"
          style={[
            styles.pulseHalo,
            {
              width: boxWidth,
              height: boxHeight,
              borderRadius: boxHeight / 2,
              borderColor: activeColor,
            },
            pulseStyle,
          ]}
        />
      )}
      <Svg width={boxWidth} height={boxHeight} viewBox={`0 0 ${boxWidth} ${boxHeight}`} accessible={false}>
        {isElliptical
          ? Array.from({ length: safeSegments }, (_, index) => {
              const cx = boxWidth / 2;
              const cy = boxHeight / 2 - 1;
              const rx = Math.max(8, boxWidth / 2 - 5);
              const ry = Math.max(8, boxHeight / 2 - 5);
              const { d, arcLength } = buildEllipseSegmentPath(cx, cy, rx, ry, index, safeSegments);
              return (
                <EllipticalSegment
                  key={index}
                  index={index}
                  d={d}
                  arcLength={arcLength}
                  strokeWidth={strokeWidth}
                  isFilled={index < completedSegments}
                  fillColor={fillColor}
                  emptyColor={emptyColor}
                  reducedMotion={reducedMotion}
                />
              );
            })
          : Array.from({ length: safeSegments }, (_, index) => (
              <RingSegment
                key={index}
                index={index}
                cx={center}
                cy={center}
                radius={radius}
                strokeWidth={strokeWidth}
                segmentArc={segmentArc}
                circumference={circumference}
                rotationDeg={-90 + (index * 360) / safeSegments + gapAngleOffset}
                isFilled={index < completedSegments}
                fillColor={fillColor}
                emptyColor={emptyColor}
                reducedMotion={reducedMotion}
              />
            ))}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseHalo: {
    position: 'absolute',
    borderWidth: 2,
  },
});
