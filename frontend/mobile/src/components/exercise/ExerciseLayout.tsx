import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import { PathIcon } from '../PathIcon';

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
  const isCorrect = status === 'correct';
  const isWrong = status === 'wrong';
  const hasFeedback = isCorrect || isWrong;

  const defaultFeedback = isCorrect ? '✓ נכון!' : '✕ נסה שוב';
  const displayedFeedback = feedbackText || defaultFeedback;

  const buttonStyle = () => {
    if (buttonDisabled) return styles.buttonDisabled;
    if (isCorrect) return styles.buttonCorrect;
    if (isWrong) return styles.buttonWrong;
    return styles.buttonPrimary;
  };

  const buttonTextStyle = () => {
    if (buttonDisabled) return styles.buttonTextDisabled;
    return styles.buttonText;
  };

  const clampedProgress = Math.min(Math.max(progress, 0.05), 1);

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
        <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ now: Math.round(progress * 100) }}>
          <View style={[styles.progressFill, { width: `${clampedProgress * 100}%` }]} />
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

        <TouchableOpacity
          style={[styles.actionButton, buttonStyle()]}
          disabled={buttonDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: buttonDisabled }}
          onPress={onAction}
          activeOpacity={0.85}
        >
          <Text style={[styles.baseButtonText, heading, buttonTextStyle()]}>{buttonLabel}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const font = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  header: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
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
  },
  progressRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
  },
  category: {
    fontFamily: font,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.backgroundSecondary,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    overflow: 'hidden',
  },
  closeButton: {
    width: 48,
    height: 48,
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    ...theme.layoutDirection.rtl,
    flex: 1,
    height: 8,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.locked,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primary,
  },
  heartsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.xs,
  },
  heartText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.heartRed,
  },
  instructionText: {
    fontFamily: font,
    fontSize: theme.typography.sizes.xl,
    color: theme.colors.textPrimary,
    textAlign: 'right',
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
    paddingVertical: theme.spacing.md,
    alignItems: 'center',
  },
  footer: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderTopWidth: 2,
    borderTopColor: theme.colors.border,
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
    fontSize: theme.typography.sizes.lg,
    textAlign: 'right',
  },
  feedbackTextCorrect: {
    color: theme.colors.successDark,
  },
  feedbackTextWrong: {
    color: theme.colors.errorDark,
  },
  actionButton: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    borderRadius: theme.borderRadius.md,
    paddingVertical: theme.spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderBottomWidth: 0,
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
    color: theme.colors.textMuted,
  },
});
