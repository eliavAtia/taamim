import React from 'react';
import {
  AccessibilityRole,
  AccessibilityState,
  GestureResponderEvent,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  MICRO_MS,
  PRESS_SCALE_DEFAULT,
  PRESS_SPRING,
  clampPressScale,
} from '../../constants/motion';
import { theme } from '../../theme';
import { hapticPressLight } from '../../utils/haptics';

export type TactileButtonVariant = 'primary' | 'success' | 'danger' | 'secondary' | 'outline';

export interface TactileButtonProps {
  children?: React.ReactNode;
  label?: string;
  variant?: TactileButtonVariant;
  pressedScale?: number;
  disableHaptics?: boolean;
  disabled?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
}

const VARIANT_STYLES: Record<
  TactileButtonVariant,
  { container: ViewStyle; text: TextStyle }
> = {
  primary: {
    container: {
      backgroundColor: theme.colors.primary,
      borderBottomWidth: 4,
      borderBottomColor: theme.colors.primaryDark,
    },
    text: {
      color: theme.colors.textOnPrimary,
      fontWeight: '700',
    },
  },
  success: {
    container: {
      backgroundColor: theme.colors.success,
      borderBottomWidth: 4,
      borderBottomColor: theme.colors.successDark,
    },
    text: {
      color: theme.colors.textInverse,
      fontWeight: '700',
    },
  },
  danger: {
    container: {
      backgroundColor: theme.colors.error,
      borderBottomWidth: 4,
      borderBottomColor: theme.colors.errorDark,
    },
    text: {
      color: theme.colors.textInverse,
      fontWeight: '700',
    },
  },
  secondary: {
    container: {
      backgroundColor: theme.colors.backgroundSecondary,
      borderWidth: 1.5,
      borderBottomWidth: 4,
      borderColor: theme.colors.primarySoft,
      borderBottomColor: '#7DD3FC',
    },
    text: {
      color: theme.colors.primaryDark,
      fontWeight: '600',
    },
  },
  outline: {
    container: {
      backgroundColor: theme.colors.surface,
      borderWidth: 1.5,
      borderBottomWidth: 3,
      borderColor: theme.colors.borderSubtle,
      borderBottomColor: theme.colors.borderDark,
    },
    text: {
      color: theme.colors.textPrimary,
      fontWeight: '600',
    },
  },
};

export const TactileButton: React.FC<TactileButtonProps> = React.memo(({
  children,
  label,
  variant = 'primary',
  pressedScale = PRESS_SCALE_DEFAULT,
  disableHaptics = false,
  disabled = false,
  onPress,
  onPressIn,
  onPressOut,
  style,
  contentStyle,
  textStyle,
  testID,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = 'button',
  accessibilityState,
}) => {
  const reducedMotion = useReducedMotion();
  const pressProgress = useSharedValue(0);
  const clampedScale = clampPressScale(pressedScale);

  const animatedStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return {
        opacity: pressProgress.value > 0 ? 0.8 : 1,
      };
    }
    const scale = 1 - pressProgress.value * (1 - clampedScale);
    const translateY = pressProgress.value * 2;
    return {
      transform: [{ translateY }, { scale }],
    };
  });

  const handlePressIn = (event: GestureResponderEvent) => {
    if (disabled) return;
    if (!disableHaptics) {
      hapticPressLight();
    }
    pressProgress.value = reducedMotion
      ? withTiming(1, { duration: MICRO_MS })
      : withSpring(1, PRESS_SPRING);
    onPressIn?.(event);
  };

  const handlePressOut = (event: GestureResponderEvent) => {
    pressProgress.value = reducedMotion
      ? withTiming(0, { duration: MICRO_MS })
      : withSpring(0, PRESS_SPRING);
    onPressOut?.(event);
  };

  const variantStyle = VARIANT_STYLES[variant];

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, ...accessibilityState }}
      style={style}
    >
      <Animated.View
        style={[
          styles.base,
          variantStyle.container,
          disabled && styles.disabled,
          contentStyle,
          animatedStyle,
        ]}
      >
        {children ?? (
          <Text style={[styles.label, variantStyle.text, disabled && styles.disabledText, textStyle]}>
            {label}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    borderRadius: theme.borderRadius.md + 2,
    paddingStart: theme.spacing.lg,
    paddingEnd: theme.spacing.lg,
    paddingVertical: theme.spacing.sm + 4,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  disabled: {
    backgroundColor: theme.colors.locked,
    borderColor: theme.colors.locked,
    borderBottomColor: theme.colors.lockedDark,
    opacity: 0.72,
  },
  label: {
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.md,
    textAlign: 'center',
  },
  disabledText: {
    color: theme.colors.textSecondary,
  },
});
