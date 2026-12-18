import React, { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { theme } from '../../theme';
import { FONTS } from '../../constants/fonts';
import { PRESS_SCALE_DEFAULT, PRESS_SPRING } from '../../constants/motion';
import { getTropeSign } from '../../utils/lessonBuilder';
import {
  getTropeAssets,
  HybridImageSource,
  resolveHybridImageSource,
} from '../../constants/tropeAssets';
import { API_BASE_URL } from '../../config/api';
import { hapticSelect } from '../../utils/haptics';

export type TropeCardStatus = 'default' | 'selected' | 'correct' | 'wrong';
export type TropeCardDisplayMode = 'full' | 'nameOnly' | 'symbolOnly' | 'wordOnly';

interface TropeCardProps {
  name: string;
  accessibilityLabel?: string;
  sign?: string;
  symbolImage?: HybridImageSource;
  wordImage?: HybridImageSource;
  wordImageUrl?: string;
  status?: TropeCardStatus;
  disabled?: boolean;
  onPress?: () => void;
  size?: 'sm' | 'md' | 'lg';
  displayMode?: TropeCardDisplayMode;
  isHighlighted?: boolean;
  style?: ViewStyle;
}

export const TropeCard: React.FC<TropeCardProps> = React.memo(({
  name,
  accessibilityLabel = name,
  sign,
  symbolImage,
  wordImage,
  wordImageUrl,
  status = 'default',
  disabled = false,
  onPress,
  size = 'md',
  displayMode = 'full',
  isHighlighted = false,
  style,
}) => {
  const reducedMotion = useReducedMotion();
  const pressScale = useSharedValue(1);
  const symbolHaloScale = useSharedValue(1);
  const displaySign = (sign ?? getTropeSign(name)).normalize('NFC');
  const resolvedAssets = getTropeAssets(name);
  const overrideSymbolImage = resolveHybridImageSource(symbolImage, API_BASE_URL);
  const overrideWordImage = resolveHybridImageSource(wordImage ?? wordImageUrl, API_BASE_URL);

  const [overrideSymbolFailed, setOverrideSymbolFailed] = useState(false);
  const [localSymbolFailed, setLocalSymbolFailed] = useState(false);
  const [overrideWordFailed, setOverrideWordFailed] = useState(false);
  const [localWordFailed, setLocalWordFailed] = useState(false);

  useEffect(() => {
    setOverrideSymbolFailed(false);
    setLocalSymbolFailed(false);
    setOverrideWordFailed(false);
    setLocalWordFailed(false);
  }, [name, symbolImage, wordImage, wordImageUrl]);

  useEffect(() => {
    cancelAnimation(symbolHaloScale);
    if (isHighlighted && !reducedMotion) {
      symbolHaloScale.value = withRepeat(
        withSequence(
          withTiming(1.03, { duration: 420 }),
          withTiming(1.0, { duration: 420 }),
        ),
        -1,
        false,
      );
    } else {
      symbolHaloScale.value = 1;
    }
    return () => cancelAnimation(symbolHaloScale);
  }, [isHighlighted, reducedMotion, symbolHaloScale]);

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const symbolAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: symbolHaloScale.value }],
  }));

  const activeSymbolImage =
    !overrideSymbolFailed && overrideSymbolImage
      ? overrideSymbolImage
      : !localSymbolFailed
      ? resolvedAssets?.symbol
      : undefined;
  const activeWordImage =
    !overrideWordFailed && overrideWordImage
      ? overrideWordImage
      : !localWordFailed
      ? resolvedAssets?.word
      : undefined;

  const handleWordImageError = () => {
    if (!overrideWordFailed && overrideWordImage) {
      setOverrideWordFailed(true);
    } else {
      setLocalWordFailed(true);
    }
  };

  const handleSymbolImageError = () => {
    if (!overrideSymbolFailed && overrideSymbolImage) {
      setOverrideSymbolFailed(true);
    } else {
      setLocalSymbolFailed(true);
    }
  };

  const cardStyle = () => {
    switch (status) {
      case 'selected':
        return styles.selectedCard;
      case 'correct':
        return styles.correctCard;
      case 'wrong':
        return styles.wrongCard;
      default:
        return styles.defaultCard;
    }
  };

  const nameTextStyle = () => {
    switch (status) {
      case 'selected':
        return styles.selectedText;
      case 'correct':
        return styles.correctText;
      case 'wrong':
        return styles.wrongText;
      default:
        return styles.defaultText;
    }
  };

  const sizeStyle = () => {
    switch (size) {
      case 'sm':
        return styles.sizeSm;
      case 'lg':
        return styles.sizeLg;
      default:
        return styles.sizeMd;
    }
  };

  // Show full word graphic in INTRO stage (large size) or explicit wordOnly mode
  const showIntroWordImage =
    (displayMode === 'wordOnly' || (size === 'lg' && displayMode === 'full')) &&
    Boolean(activeWordImage);

  return (
    <Pressable
      disabled={disabled || !onPress}
      onPressIn={() => {
        if (disabled || !onPress) return;
        hapticSelect();
        if (!reducedMotion) {
          pressScale.value = withSpring(PRESS_SCALE_DEFAULT, PRESS_SPRING);
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          pressScale.value = withSpring(1, PRESS_SPRING);
        }
      }}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { disabled, selected: status !== 'default' } : undefined}
      style={style}
    >
      <Animated.View
        style={[
          styles.baseCard,
          sizeStyle(),
          cardStyle(),
          disabled && styles.disabled,
          cardAnimatedStyle,
        ]}
      >
        {/* Intro Stage / Word Mode: Full Word Graphic */}
        {showIntroWordImage && (
          <View style={styles.wordImageContainer}>
            <Image
              testID="trope-word-image"
              source={activeWordImage!}
              style={styles.wordImage}
              resizeMode="contain"
              onError={handleWordImageError}
            />
          </View>
        )}

        {/* Symbol Graphics / Unicode Mark */}
        {displayMode !== 'nameOnly' && displayMode !== 'wordOnly' && (
          <Animated.View
            style={[
              styles.signWrapper,
              displayMode === 'symbolOnly' && styles.signWrapperCentered,
              isHighlighted && styles.signWrapperHighlighted,
              symbolAnimatedStyle,
            ]}
          >
            {activeSymbolImage ? (
              <Image
                testID="trope-symbol-image"
                source={activeSymbolImage}
                style={[
                  styles.symbolImage,
                  size === 'sm' && styles.symbolImageSm,
                  size === 'lg' && styles.symbolImageLg,
                ]}
                resizeMode="contain"
                onError={handleSymbolImageError}
              />
            ) : Boolean(displaySign) ? (
              <Text style={[styles.signText, size === 'sm' && styles.signTextSm, size === 'lg' && styles.signTextLg]}>
                {displaySign}
              </Text>
            ) : (
              <Text
                testID="trope-symbol-fallback"
                style={[styles.signText, size === 'sm' && styles.signTextSm, size === 'lg' && styles.signTextLg]}
              >
                {'\u25CC\u05A5'}
              </Text>
            )}
          </Animated.View>
        )}

        {/* Trope Name */}
        {displayMode !== 'symbolOnly' && displayMode !== 'wordOnly' && (
          <Text
            style={[
              styles.nameText,
              size === 'sm' && styles.nameTextSm,
              size === 'lg' && styles.nameTextLg,
              nameTextStyle(),
            ]}
          >
            {name}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  baseCard: {
    minHeight: 48,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.card,
    borderWidth: 2,
    borderBottomWidth: 5,
    borderColor: theme.colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    ...theme.shadows.sm,
  },
  sizeSm: {
    minWidth: 94,
    paddingVertical: theme.spacing.sm + 2,
    paddingHorizontal: theme.spacing.md,
  },
  sizeMd: {
    minWidth: 140,
    minHeight: 116,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
  },
  sizeLg: {
    width: 280,
    minHeight: 172,
    paddingVertical: theme.spacing.lg,
    paddingHorizontal: theme.spacing.lg,
  },
  defaultCard: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderBottomColor: theme.colors.borderDark,
  },
  selectedCard: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  correctCard: {
    backgroundColor: theme.colors.successLight,
    borderColor: theme.colors.success,
    borderBottomColor: theme.colors.successDark,
  },
  wrongCard: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
  },
  disabled: {
    opacity: 0.9,
  },
  signWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs + 2,
    minHeight: 52,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.backgroundSecondary,
  },
  signWrapperCentered: {
    marginBottom: 0,
  },
  signWrapperHighlighted: {
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
  },
  symbolImage: {
    width: 64,
    height: 48,
  },
  symbolImageSm: {
    width: 44,
    height: 32,
  },
  symbolImageLg: {
    width: 90,
    height: 64,
  },
  wordImageContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.sm,
    width: 220,
    height: 92,
  },
  wordImage: {
    width: 220,
    height: 92,
  },
  signText: {
    fontFamily: FONTS.CANTILLATION,
    fontSize: 32,
    color: theme.colors.primaryDark,
    textAlign: 'center',
  },
  signTextSm: {
    fontSize: 24,
  },
  signTextLg: {
    fontSize: 44,
  },
  nameText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    fontWeight: '600',
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  nameTextSm: {
    fontSize: theme.typography.sizes.sm,
  },
  nameTextLg: {
    fontSize: theme.typography.sizes.lg,
    fontWeight: '700',
  },
  defaultText: {
    color: theme.colors.textOnPrimary,
  },
  selectedText: {
    color: theme.colors.primaryDark,
  },
  correctText: {
    color: theme.colors.successDark,
  },
  wrongText: {
    color: theme.colors.errorDark,
  },
});
