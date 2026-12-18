import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import { RING_TIMING } from '../../constants/motion';
import { hapticError, hapticSuccess } from '../../utils/haptics';
import { PathIcon } from '../PathIcon';
import { TactileButton } from '../ui/TactileButton';

export type ExerciseStatus = 'idle' | 'ready' | 'correct' | 'wrong';

interface ExerciseLayoutProps {
  onClose: () => void;
  progress: number; // 0 to 1
  hearts: number;
  title: string;
  subtitle: string;
  category: string;
  children: React.ReactNode;
  buttonLabel?: string;
  buttonDisabled?: boolean;
  status?: ExerciseStatus;
  feedbackText?: string;
  scrollable?: boolean;
  onAction: () => void;
}

export const ExerciseLayout: React.FC<ExerciseLayoutProps> = ({
  onClose,
  progress,
  hearts,
  title,
  subtitle,
  category,
  children,
  buttonLabel = 'בדוק',
  buttonDisabled = false,
  status = 'idle',
  feedbackText,
  scrollable = true,
  onAction,
}) => {
  const { heading, body } = useLessonTypography();
  const reducedMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const progressValue = useSharedValue(Math.min(Math.max(progress, 0.05), 1));
  const prevStatusRef = useRef<ExerciseStatus>(status);

  const isCorrect = status === 'correct';
  const isWrong = status === 'wrong';
  const hasFeedback = isCorrect || isWrong;

  const defaultFeedback = isCorrect ? '✓ נכון!' : '✕ נסה שוב';
  const displayedFeedback = feedbackText || defaultFeedback;

  const clampedProgress = Math.min(Math.max(progress, 0.05), 1);

  useEffect(() => {
    progressValue.value = reducedMotion
      ? clampedProgress
      : withTiming(clampedProgress, RING_TIMING);
  }, [clampedProgress, progressValue, reducedMotion]);

  useEffect(() => {
    if (prevStatusRef.current !== status) {
      if (status === 'correct') {
        hapticSuccess();
      } else if (status === 'wrong') {
        hapticError();
      }
      prevStatusRef.current = status;
    }
  }, [status]);

  const progressFillStyle = useAnimatedStyle(() => {
    if (trackWidth <= 0) {
      return { opacity: 0 };
    }
    return {
      opacity: 1,
      transform: [{ translateX: (1 - progressValue.value) * trackWidth }],
    };
  });

  const actionVariant = isCorrect ? 'success' : isWrong ? 'danger' : 'primary';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.heartsBadge} accessible accessibilityLabel={`${hearts} לבבות נותרו`}>
          <PathIcon name="heart" color={theme.colors.errorDark} size={16} />
          <Text style={[styles.heartText, heading]}>{hearts}</Text>
        </View>
        <View style={styles.heading}>
          <Text style={[styles.instructionText, heading]}>{title}</Text>
          <Text style={[styles.subtitle, body]}>{subtitle}</Text>
        </View>
        <TouchableOpacity
          onPress={onClose}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel="חזרה למסלול הלימוד"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          activeOpacity={0.7}
        >
          <PathIcon name="close" color={theme.colors.primaryDark} />
        </TouchableOpacity>

      </View>

      <View style={styles.progressRow}>
        <View
          style={styles.progressTrack}
          accessibilityRole="progressbar"
          accessibilityValue={{ now: Math.round(progress * 100) }}
          onLayout={({ nativeEvent }) => setTrackWidth(nativeEvent.layout.width)}
        >
          <Animated.View style={[styles.progressFill, progressFillStyle]} />
        </View>
        <Text style={[styles.category, body]}>{category}</Text>
      </View>

      {/* 3. Content Area */}
      {scrollable ? <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView> : (
        <View style={[styles.contentContainer, styles.fixedContent]}>
          {children}
        </View>
      )}

      {/* 4. Footer & Feedback Banner */}
      <View
        style={[
          styles.footer,
          hasFeedback && (isCorrect ? styles.footerCorrect : styles.footerWrong),
        ]}
      >
        {hasFeedback && (
          <View style={styles.feedbackBanner}>
            <Text style={[styles.feedbackText, body, isCorrect ? styles.feedbackTextCorrect : styles.feedbackTextWrong]}>
              {displayedFeedback}
            </Text>
          </View>
        )}

        <TactileButton
          variant={actionVariant}
          disabled={buttonDisabled}
          accessibilityLabel={buttonLabel}
          onPress={onAction}
          style={styles.actionButtonWrapper}
        >
          <Text
            style={[
              styles.baseButtonText,
              heading,
              buttonDisabled ? styles.buttonTextDisabled : styles.buttonText,
            ]}
          >
            {buttonLabel}
          </Text>
        </TactileButton>
      </View>
    </SafeAreaView>
  );
};

const font = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  heading: { flex: 1 },
  subtitle: {
    fontFamily: font,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textSecondary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  progressRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  category: {
    fontFamily: font,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    paddingHorizontal: theme.spacing.sm + 4,
    paddingVertical: theme.spacing.xs + 1,
    borderRadius: theme.borderRadius.pill,
    overflow: 'hidden',
  },
  closeButton: {
    width: 48,
    height: 48,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    ...theme.layoutDirection.rtl,
    flex: 1,
    height: 11,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    overflow: 'hidden',
  },
  progressFill: {
    width: '100%',
    height: '100%',
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primary,
  },
  heartsBadge: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.sm + 4,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    gap: theme.spacing.xs + 2,
  },
  heartText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.errorDark,
  },
  instructionText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.xl,
    color: theme.colors.textOnPrimary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  scrollView: {
    flex: 1,
  },
  fixedContent: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: theme.spacing.xs,
  },
  contentContainer: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md + 4,
    alignItems: 'center',
  },
  footer: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderTopWidth: 1.5,
    borderTopColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  footerCorrect: {
    backgroundColor: theme.colors.successLight,
    borderTopColor: theme.colors.success,
  },
  footerWrong: {
    backgroundColor: theme.colors.errorLight,
    borderTopColor: theme.colors.error,
  },
  feedbackBanner: {
    marginBottom: theme.spacing.md,
  },
  feedbackText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.md + 1,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  feedbackTextCorrect: {
    color: theme.colors.successDark,
  },
  feedbackTextWrong: {
    color: theme.colors.errorDark,
  },
  actionButtonWrapper: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  buttonPrimary: {
    backgroundColor: theme.colors.primary,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.primaryDark,
  },
  buttonCorrect: {
    backgroundColor: theme.colors.success,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.successDark,
    ...theme.shadows.successGlow,
  },
  buttonWrong: {
    backgroundColor: theme.colors.error,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.errorDark,
  },
  buttonDisabled: {
    backgroundColor: theme.colors.locked,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.lockedDark,
    elevation: 0,
    shadowOpacity: 0,
  },
  baseButtonText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.md,
  },
  buttonText: {
    color: theme.colors.textOnPrimary,
  },
  buttonTextDisabled: {
    color: theme.colors.textSecondary,
  },
});
