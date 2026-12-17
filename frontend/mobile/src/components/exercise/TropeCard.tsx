import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
  Image,
} from 'react-native';
import { theme } from '../../theme';
import { FONTS } from '../../constants/fonts';
import { getTropeSign } from '../../utils/lessonBuilder';
import {
  getTropeAssets,
  HybridImageSource,
  resolveHybridImageSource,
} from '../../constants/tropeAssets';
import { API_BASE_URL } from '../../config/api';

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
  style,
}) => {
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
    <TouchableOpacity
      style={[styles.baseCard, sizeStyle(), cardStyle(), disabled && styles.disabled, style]}
      disabled={disabled || !onPress}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { disabled, selected: status !== 'default' } : undefined}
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
        <View
          style={[
            styles.signWrapper,
            displayMode === 'symbolOnly' && styles.signWrapperCentered,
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
        </View>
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
    </TouchableOpacity>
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
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
  },
  sizeSm: {
    minWidth: 90,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
  },
  sizeMd: {
    minWidth: 140,
    minHeight: 110,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
  },
  sizeLg: {
    width: 280,
    minHeight: 168,
    paddingVertical: theme.spacing.lg,
    paddingHorizontal: theme.spacing.lg,
  },
  defaultCard: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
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
    opacity: 0.85,
  },
  signWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs,
    minHeight: 48,
  },
  signWrapperCentered: {
    marginBottom: 0,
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
    color: theme.colors.primary,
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
    textAlign: 'center',
  },
  nameTextSm: {
    fontSize: theme.typography.sizes.sm,
  },
  nameTextLg: {
    fontSize: theme.typography.sizes.lg,
    fontWeight: 'bold',
  },
  defaultText: {
    color: theme.colors.textPrimary,
  },
  selectedText: {
    color: theme.colors.primary,
  },
  correctText: {
    color: theme.colors.successDark,
  },
  wrongText: {
    color: theme.colors.errorDark,
  },
});
