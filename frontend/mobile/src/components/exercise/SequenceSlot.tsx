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

export type SequenceSlotStatus = 'empty' | 'active' | 'filled' | 'correct' | 'wrong';

interface SequenceSlotProps {
  label?: string;
  sign?: string;
  symbolImage?: HybridImageSource;
  isPlaceholder?: boolean;
  status?: SequenceSlotStatus;
  disabled?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
}

export const SequenceSlot: React.FC<SequenceSlotProps> = React.memo(({
  label,
  sign,
  symbolImage,
  isPlaceholder = false,
  status = 'filled',
  disabled = false,
  onPress,
  style,
}) => {
  const isQuestion = isPlaceholder || !label;
  const displaySign = (!isQuestion && label ? (sign ?? getTropeSign(label)) : '').normalize('NFC');
  const resolvedAssets = label ? getTropeAssets(label) : undefined;
  const overrideSymbolImage = resolveHybridImageSource(symbolImage, API_BASE_URL);

  const [overrideSymbolFailed, setOverrideSymbolFailed] = useState(false);
  const [localSymbolFailed, setLocalSymbolFailed] = useState(false);

  useEffect(() => {
    setOverrideSymbolFailed(false);
    setLocalSymbolFailed(false);
  }, [label, symbolImage]);

  const activeSymbolImage =
    !overrideSymbolFailed && overrideSymbolImage
      ? overrideSymbolImage
      : !localSymbolFailed
      ? resolvedAssets?.symbol
      : undefined;

  const handleSymbolImageError = () => {
    if (!overrideSymbolFailed && overrideSymbolImage) {
      setOverrideSymbolFailed(true);
    } else {
      setLocalSymbolFailed(true);
    }
  };

  const containerStyle = () => {
    if (isQuestion) {
      return status === 'active' ? styles.placeholderActive : styles.placeholder;
    }
    switch (status) {
      case 'correct':
        return styles.correctSlot;
      case 'wrong':
        return styles.wrongSlot;
      case 'active':
        return styles.activeSlot;
      default:
        return styles.filledSlot;
    }
  };

  const textStyle = () => {
    if (isQuestion) {
      return styles.placeholderText;
    }
    switch (status) {
      case 'correct':
        return styles.correctText;
      case 'wrong':
        return styles.wrongText;
      case 'active':
        return styles.activeText;
      default:
        return styles.filledText;
    }
  };

  return (
    <TouchableOpacity
      style={[styles.baseSlot, containerStyle(), disabled && styles.disabled, style]}
      disabled={disabled || !onPress}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityLabel={isQuestion ? 'טעם חסר ברצף' : label}
    >
      {isQuestion ? (
        <Text style={[styles.baseText, textStyle()]}>[ ? ]</Text>
      ) : (
        <View style={styles.contentRow}>
          {activeSymbolImage ? (
            <Image
              testID="sequence-slot-symbol-image"
              source={activeSymbolImage}
              style={styles.slotSymbolImage}
              resizeMode="contain"
              onError={handleSymbolImageError}
            />
          ) : Boolean(displaySign) ? (
            <Text style={styles.signText}>{displaySign}</Text>
          ) : (
            <Text style={[styles.baseText, textStyle()]}>[{label}]</Text>
          )}
        </View>
      )}
    </TouchableOpacity>
  );
});

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  baseSlot: {
    minHeight: 56,
    minWidth: 104,
    borderRadius: theme.borderRadius.card,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: theme.spacing.xs,
  },
  placeholder: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: theme.colors.borderDark,
    backgroundColor: theme.colors.backgroundSecondary,
  },
  placeholderActive: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryLight,
  },
  filledSlot: {
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.border,
    borderBottomColor: theme.colors.borderDark,
    backgroundColor: theme.colors.surface,
  },
  activeSlot: {
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
    backgroundColor: theme.colors.primaryLight,
  },
  correctSlot: {
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.success,
    borderBottomColor: theme.colors.successDark,
    backgroundColor: theme.colors.successLight,
  },
  wrongSlot: {
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
    backgroundColor: theme.colors.errorLight,
  },
  disabled: {
    opacity: 0.85,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
  },
  slotSymbolImage: {
    width: 44,
    height: 34,
  },
  signText: {
    fontFamily: FONTS.CANTILLATION,
    fontSize: 22,
    color: theme.colors.primary,
  },
  baseText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
  },
  placeholderText: {
    color: theme.colors.textMuted,
    letterSpacing: 2,
  },
  filledText: {
    color: theme.colors.textPrimary,
  },
  activeText: {
    color: theme.colors.primary,
  },
  correctText: {
    color: theme.colors.successDark,
  },
  wrongText: {
    color: theme.colors.errorDark,
  },
});
