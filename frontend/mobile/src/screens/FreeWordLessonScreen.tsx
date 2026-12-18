import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { API_ENDPOINTS } from '../config/api';
import { TRANSITION_MS } from '../constants/motion';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import {
  fetchTaamimCatalogCached,
  getCachedTaamimCatalog,
  prefetchAudioUrls,
} from '../utils/audioPrefetcher';
import { hapticSelect, hapticSuccess } from '../utils/haptics';
import { FREE_WORD_LESSON_SEQUENCE } from '../utils/lessonBuilder';
import { PathIcon } from '../components/PathIcon';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { EvaluationResult, VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { FourPointStarIcon } from '../components/ui/LessonDiscIcons';
import { LiteConfetti } from '../components/ui/LiteConfetti';
import { TactileButton } from '../components/ui/TactileButton';

interface TaamCatalogEntry {
  id?: string;
  nameHebrew?: string;
  taamSound?: {
    id?: string;
    audioUrl?: string;
    durationMs?: number;
  } | null;
}

export interface FreeWordLessonScreenProps {
  unitId: number;
  lessonId: number;
  title?: string;
  onBack: () => void;
  onFinished: () => void;
}

const INSPIRATION_CHIPS = [
  { id: 'שם', label: 'שם', title: 'אפשר להתחיל בשם שלך' },
  { id: 'חיה', label: 'חיה', title: 'אפשר לבחור שם של חיה' },
  { id: 'מקום', label: 'מקום', title: 'אפשר לבחור מילה שמתארת מקום' },
  { id: 'חפץ', label: 'חפץ', title: 'אפשר לבחור שם של חפץ שנמצא לידך' },
] as const;

type InspirationChipId = (typeof INSPIRATION_CHIPS)[number]['id'];

export const FreeWordLessonScreen: React.FC<FreeWordLessonScreenProps> = ({
  title = 'המילה החופשית',
  onBack,
  onFinished,
}) => {
  const { user, syncUserStats } = useAuth();
  const { heading, body } = useLessonTypography();
  const reducedMotion = useReducedMotion();

  const [catalog, setCatalog] = useState<TaamCatalogEntry[]>(
    () => getCachedTaamimCatalog<TaamCatalogEntry[]>(API_ENDPOINTS.taamim.list) ?? [],
  );
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [completedSteps, setCompletedSteps] = useState(0);
  const [stepPassed, setStepPassed] = useState(false);
  const [lessonCompleted, setLessonCompleted] = useState(false);
  const [selectedChip, setSelectedChip] = useState<InspirationChipId | null>(null);

  const passedStepRef = useRef<number | null>(null);
  const completionFiredRef = useRef(false);

  const totalSteps = FREE_WORD_LESSON_SEQUENCE.length;
  const currentStep = FREE_WORD_LESSON_SEQUENCE[Math.min(currentStepIndex, totalSteps - 1)];

  useEffect(() => {
    let active = true;
    void fetchTaamimCatalogCached<TaamCatalogEntry[]>(API_ENDPOINTS.taamim.list)
      .then((entries) => {
        if (active && Array.isArray(entries)) {
          setCatalog(entries);
        }
      })
      .catch(() => {
        // Fallback reference IDs and reminder URLs remain ready for immediate recording.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  const resolvedStepMedia = useMemo(() => {
    const matched = catalog.find(
      (item) => item.nameHebrew?.normalize('NFC') === currentStep.tropeNameHebrew.normalize('NFC'),
    );
    const referenceRecordingId = matched?.taamSound?.id ?? currentStep.referenceRecordingId;
    const tropeId = matched?.id ?? currentStep.tropeId;
    const reminderAudioUrl =
      matched?.taamSound?.audioUrl ?? `/audio/reference-recordings/${referenceRecordingId}/file`;
    const durationMs = matched?.taamSound?.durationMs ?? 1200;
    return { referenceRecordingId, tropeId, reminderAudioUrl, durationMs };
  }, [catalog, currentStep]);

  useEffect(() => {
    if (process.env.JEST_WORKER_ID) return;
    const urls = FREE_WORD_LESSON_SEQUENCE.map((step) => {
      const matched = catalog.find(
        (item) => item.nameHebrew?.normalize('NFC') === step.tropeNameHebrew.normalize('NFC'),
      );
      return matched?.taamSound?.audioUrl ?? `/audio/reference-recordings/${step.referenceRecordingId}/file`;
    });
    prefetchAudioUrls(Array.from(new Set(urls)));
  }, [catalog]);

  useEffect(() => {
    if (lessonCompleted) {
      hapticSuccess();
    }
  }, [lessonCompleted]);

  const activeChipEntry = selectedChip
    ? INSPIRATION_CHIPS.find((chip) => chip.id === selectedChip)
    : undefined;
  const displayedInspirationTitle = activeChipEntry?.title ?? currentStep.inspirationTitle;

  const handleStepEvaluated = (result: EvaluationResult) => {
    if (!result.isPassed) {
      return;
    }
    if (passedStepRef.current === currentStepIndex) {
      return;
    }
    passedStepRef.current = currentStepIndex;
    setStepPassed(true);
    setCompletedSteps((prev) => Math.max(prev, currentStepIndex + 1));

    if (user && result.xpEarned) {
      syncUserStats({ totalXp: user.totalXp + result.xpEarned });
    }
  };

  const handleContinue = () => {
    if (!stepPassed) return;
    if (currentStepIndex + 1 < totalSteps) {
      const nextIndex = currentStepIndex + 1;
      passedStepRef.current = null;
      setCurrentStepIndex(nextIndex);
      setStepPassed(false);
      setSelectedChip(null);
      return;
    }

    if (!completionFiredRef.current) {
      completionFiredRef.current = true;
      onFinished();
    }
    setLessonCompleted(true);
  };

  if (lessonCompleted) {
    const victoryXp = totalSteps * 10;
    return (
      <SafeAreaView style={styles.victoryScreen} edges={['top', 'bottom', 'left', 'right']}>
        <LiteConfetti visible />
        <View style={styles.victoryContent}>
          <View style={styles.victoryMark}>
            <PathIcon name="check" color={theme.colors.successDark} size={30} />
          </View>
          <Text style={[styles.victoryTitle, heading]}>השיעור הושלם</Text>
          <Text style={[styles.victorySubtitle, body]}>
            {`${title} · 6 מתוך 6 תרגילים הושלמו`}
          </Text>
          <View style={styles.victoryXpBadge}>
            <PathIcon name="bolt" color={theme.colors.primaryDark} size={18} />
            <AnimatedCounter
              value={victoryXp}
              prefix="+"
              suffix=" XP"
              style={[styles.victoryXpText, heading]}
            />
          </View>
        </View>
        <TactileButton
          testID="free-word-lesson-victory-done"
          variant="primary"
          onPress={onBack}
          accessibilityLabel="המשך במסלול"
        >
          <Text style={[theme.presets.buttons.primary.text, heading]}>המשך במסלול</Text>
        </TactileButton>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity
          testID="free-word-lesson-close"
          onPress={onBack}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel="חזרה למסלול"
          activeOpacity={0.75}
        >
          <PathIcon name="close" color="#00689F" size={20} />
        </TouchableOpacity>
        <View style={styles.headerTitleBox}>
          <Text accessibilityRole="header" style={[styles.headerTitle, heading]}>
            {title}
          </Text>
        </View>
      </View>

      <View style={styles.progressSection}>
        <View style={styles.progressHeaderRow}>
          <Text testID="free-word-lesson-counter" style={[styles.counterText, body]}>
            {`תרגיל ${currentStepIndex + 1} מתוך ${totalSteps}`}
          </Text>
          <View
            testID="free-word-lesson-progress-bar"
            style={styles.segmentsRow}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`הושלמו ${completedSteps} מתוך ${totalSteps} תרגילים`}
            accessibilityValue={{ min: 0, max: totalSteps, now: completedSteps }}
          >
            {FREE_WORD_LESSON_SEQUENCE.map((step, idx) => {
              const isCompleted = idx < completedSteps;
              const isCurrent = idx === currentStepIndex;
              return (
                <View
                  key={step.stepNumber}
                  testID={`free-word-progress-segment-${idx}`}
                  style={[
                    styles.progressSegment,
                    (isCompleted || isCurrent) && styles.progressSegmentActive,
                    isCompleted && styles.progressSegmentCompleted,
                  ]}
                />
              );
            })}
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          key={`step-card-${currentStepIndex}`}
          entering={reducedMotion ? undefined : FadeIn.duration(TRANSITION_MS)}
          style={styles.stepStage}
        >
          <View testID="free-word-lesson-target-card" style={styles.targetCard}>
            <View style={styles.targetCardHeader}>
              <Text style={[styles.targetLabel, body]}>הטעם לתרגול</Text>
              <View style={styles.targetStarBadge}>
                <FourPointStarIcon size={22} color="#00689F" />
              </View>
            </View>
            <Text testID="free-word-lesson-trope-name" style={[styles.tropeName, heading]}>
              {currentStep.tropeNameHebrew}
            </Text>
            <Text style={[styles.instructionPrimary, body]}>
              {`קרא מילה לבחירתך בטעם ${currentStep.tropeNameHebrew}.`}
            </Text>
            <Text style={[styles.instructionSecondary, body]}>
              בחר מילה בת שתיים עד ארבע הברות.
            </Text>
          </View>

          <AudioPlayerButton
            variant="outline"
            audioUrl={resolvedStepMedia.reminderAudioUrl}
            label="השמע תזכורת לניגון"
          />

          <View style={styles.inspirationCard}>
            <Text testID="free-word-inspiration-title" style={[styles.inspirationTitle, heading]}>
              {displayedInspirationTitle}
            </Text>
            <Text style={[styles.inspirationSubtitle, body]}>
              אפשר גם לבחור כל מילה אחרת.
            </Text>
            <View style={styles.inspirationChipsRow}>
              {INSPIRATION_CHIPS.map((chip) => {
                const isSelected = selectedChip === chip.id;
                return (
                  <Pressable
                    key={chip.id}
                    testID={`free-word-inspiration-chip-${chip.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`רעיון למילה: ${chip.label}`}
                    onPress={() => {
                      hapticSelect();
                      setSelectedChip((prev) => (prev === chip.id ? null : chip.id));
                    }}
                    style={[styles.inspirationChip, isSelected && styles.inspirationChipSelected]}
                  >
                    <Text
                      style={[
                        styles.inspirationChipText,
                        body,
                        isSelected && styles.inspirationChipTextSelected,
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <VoicePracticePanel
            key={`fw-step-${currentStepIndex}-${resolvedStepMedia.tropeId}`}
            userId={user?.id}
            referenceRecordingId={resolvedStepMedia.referenceRecordingId}
            tropeId={resolvedStepMedia.tropeId}
            challengeMode="free_word"
            durationMs={resolvedStepMedia.durationMs}
            recordButtonVariant="wide"
            startLabel="התחל הקלטה"
            onEvaluated={handleStepEvaluated}
          />
        </Animated.View>
      </ScrollView>

      {stepPassed && (
        <View style={styles.footer}>
          <TactileButton
            testID="free-word-lesson-continue"
            variant="success"
            onPress={handleContinue}
            accessibilityLabel={currentStepIndex + 1 < totalSteps ? 'לתרגיל הבא' : 'סיום השיעור'}
            style={styles.continueButton}
          >
            <Text style={[styles.continueLabel, heading]}>
              {currentStepIndex + 1 < totalSteps ? 'לתרגיל הבא' : 'סיום השיעור'}
            </Text>
          </TactileButton>
        </View>
      )}
    </SafeAreaView>
  );
};

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F7F9FC',
  },
  header: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 12,
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#E5F6FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: fontRegular,
    fontSize: 20,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  progressSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  progressHeaderRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  counterText: {
    fontFamily: fontRegular,
    fontSize: 13,
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  segmentsRow: {
    ...theme.layoutDirection.ltr,
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  progressSegment: {
    flex: 1,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#DAEAF3',
  },
  progressSegmentActive: {
    backgroundColor: '#1CB0F6',
  },
  progressSegmentCompleted: {
    backgroundColor: '#148ECC',
  },
  scroll: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  stepStage: {
    width: '100%',
    gap: 12,
  },
  targetCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 8,
  },
  targetCardHeader: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  targetLabel: {
    fontFamily: fontRegular,
    fontSize: 14,
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  targetStarBadge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#E5F6FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tropeName: {
    fontFamily: fontRegular,
    fontSize: 40,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: 4,
  },
  instructionPrimary: {
    fontFamily: fontRegular,
    fontSize: 16,
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  instructionSecondary: {
    fontFamily: fontRegular,
    fontSize: 14,
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  inspirationCard: {
    width: '100%',
    backgroundColor: '#E5F6FE',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 6,
  },
  inspirationTitle: {
    fontFamily: fontRegular,
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  inspirationSubtitle: {
    fontFamily: fontRegular,
    fontSize: 14,
    color: '#475569',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  inspirationChipsRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  inspirationChip: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    justifyContent: 'center',
  },
  inspirationChipSelected: {
    backgroundColor: '#00689F',
    borderColor: '#00689F',
  },
  inspirationChipText: {
    fontFamily: fontRegular,
    fontSize: 13,
    color: '#00689F',
    fontWeight: '600',
  },
  inspirationChipTextSelected: {
    color: '#FFFFFF',
  },
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  continueButton: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  continueLabel: {
    fontFamily: fontRegular,
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  victoryScreen: {
    flex: 1,
    backgroundColor: '#F7F9FC',
    justifyContent: 'center',
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  victoryContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  victoryMark: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: theme.colors.successLight,
    borderWidth: 2,
    borderColor: theme.colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  victoryTitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xxl,
    color: theme.colors.textOnPrimary,
    textAlign: 'center',
  },
  victorySubtitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  victoryXpBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs,
    backgroundColor: '#E5F6FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: theme.borderRadius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
  },
  victoryXpText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: '#00689F',
  },
});
