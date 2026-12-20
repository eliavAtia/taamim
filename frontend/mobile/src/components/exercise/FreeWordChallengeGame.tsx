import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AntiFrustrationAction,
  FreeWordChallengePrompt,
  FreeWordChallengeTrope,
} from '@taamim/shared-types';
import { API_ENDPOINTS } from '../../config/api';
import {
  MICRO_MS,
  PRESS_SCALE_DEFAULT,
  PRESS_SPRING,
} from '../../constants/motion';
import { getTropeAssets } from '../../constants/tropeAssets';
import { useAuth } from '../../context/AuthContext';
import { useAdaptiveLearning } from '../../hooks/useAdaptiveLearning';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import { fetchTaamimCatalogCached } from '../../utils/audioPrefetcher';
import { hapticSelect } from '../../utils/haptics';
import {
  canonicalizeTropeName,
  getLearnedTropeNames,
  getTropeSign,
} from '../../utils/lessonBuilder';
import { PathIcon } from '../PathIcon';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { FourPointStarIcon } from '../ui/LessonDiscIcons';
import { LiteConfetti } from '../ui/LiteConfetti';
import { TactileButton } from '../ui/TactileButton';
import { AudioPlayerButton } from './AudioPlayerButton';
import { EvaluationResult, VoicePracticePanel, resolveFeedbackTier } from './VoicePracticePanel';

interface FreeWordChallengeGameProps {
  onBack: () => void;
  initialTropes?: FreeWordChallengeTrope[];
  learnedTropes?: string[];
  startInPractice?: boolean;
}

const PROMPT_CHIPS: FreeWordChallengePrompt[] = [
  {
    id: 'name',
    labelHebrew: 'קרא את שמך בטעם',
    placeholderHebrew: 'הקלד את שמך (למשל: אליאב)',
    suggestedWords: ['אליאב', 'דָּוִד', 'נוֹעָה'],
  },
  {
    id: 'word',
    labelHebrew: 'בחר מילה בת 2–4 הברות',
    placeholderHebrew: 'הקלד מילה בת 2–4 הברות',
    suggestedWords: ['שָׁלוֹם', 'בְּרֵאשִׁית', 'יְרוּשָׁלַיִם'],
  },
];

const FALLBACK_CHALLENGE_TROPES: FreeWordChallengeTrope[] = [
  {
    tropeId: 'seed-taam-maarich',
    nameHebrew: 'מאריך',
    nameEnglish: 'Maarich',
    symbolSlug: 'maarich',
    referenceRecordingId: 'taam-sound-maarich',
    reminderAudioUrl: '/audio/reference-recordings/taam-sound-maarich/file',
    durationMs: 950,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'טעם קצר: מומלץ לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.',
    hasMultiVariantReference: false,
    isShortTrope: true,
  },
  {
    tropeId: 'seed-taam-tarha',
    nameHebrew: 'טרחא',
    nameEnglish: 'Tarha',
    symbolSlug: 'tarha',
    referenceRecordingId: 'taam-sound-tarha',
    reminderAudioUrl: '/audio/reference-recordings/taam-sound-tarha/file',
    durationMs: 1100,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'טעם קצר: מומלץ לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.',
    hasMultiVariantReference: false,
    isShortTrope: true,
  },
  {
    tropeId: 'seed-taam-atnah',
    nameHebrew: 'אתנח',
    nameEnglish: 'Atnah',
    symbolSlug: 'atnach',
    referenceRecordingId: 'taam-sound-atnah',
    reminderAudioUrl: '/audio/reference-recordings/taam-sound-atnah/file',
    durationMs: 1600,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'בחר מילה בת 2–4 הברות (כמו שמך הפרטי) וסיים את הסלסול על ההברה המרכזית.',
    hasMultiVariantReference: false,
    isShortTrope: false,
  },
  {
    tropeId: 'seed-taam-sof-pasuk',
    nameHebrew: 'סוף פסוק',
    nameEnglish: 'Sof Pasuk',
    symbolSlug: 'sof-pasuk',
    referenceRecordingId: 'taam-sound-sof-pasuk',
    reminderAudioUrl: '/audio/reference-recordings/taam-sound-sof-pasuk/file',
    durationMs: 1800,
    recommendedSyllables: '2–4 הברות',
    syllableHintHebrew: 'בחר מילה בת 2–4 הברות (כמו שמך הפרטי) וסיים את הסלסול על ההברה המרכזית.',
    hasMultiVariantReference: false,
    isShortTrope: false,
  },
];

function mapCatalogToChallengeTropes(catalog: any[]): FreeWordChallengeTrope[] {
  return catalog
    .filter((item) => Boolean(item?.taamSound?.id))
    .map((item) => {
      const nameHebrew = String(item.nameHebrew || '').normalize('NFC').trim();
      const isShort = nameHebrew === 'מאריך' || nameHebrew === 'טרחא' || nameHebrew === 'זקף קטון';
      return {
        tropeId: item.id || nameHebrew,
        nameHebrew,
        nameEnglish: item.nameEnglish || item.id || nameHebrew,
        symbolSlug: null,
        referenceRecordingId: item.taamSound?.id ?? null,
        reminderAudioUrl: item.taamSound?.audioUrl ?? null,
        durationMs: item.taamSound?.durationMs ?? 1500,
        recommendedSyllables: '2–4 הברות',
        syllableHintHebrew: isShort
          ? 'טעם קצר: מומלץ לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.'
          : 'בחר מילה בת 2–4 הברות (כמו שמך הפרטי) וסיים את הסלסול על ההברה המרכזית.',
        hasMultiVariantReference: (item.taamSamples?.length ?? 0) > 1,
        isShortTrope: isShort,
      };
    });
}

interface TactilePromptChipProps {
  label: string;
  isSelected: boolean;
  onPress: () => void;
  textStyle?: any;
}

const TactilePromptChip: React.FC<TactilePromptChipProps> = React.memo(({
  label,
  isSelected,
  onPress,
  textStyle,
}) => {
  const reducedMotion = useReducedMotion();
  const pressScale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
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
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
    >
      <Animated.View style={[styles.promptChip, isSelected && styles.promptChipSelected, animatedStyle]}>
        <Text
          style={[
            styles.promptChipText,
            textStyle,
            isSelected && styles.promptChipTextSelected,
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
});

export const FreeWordChallengeGame: React.FC<FreeWordChallengeGameProps> = ({
  onBack,
  initialTropes,
  learnedTropes,
  startInPractice = false,
}) => {
  const { user, syncUserStats, completedLessonKeys = [], completedParts = {} } = useAuth();
  const { recordAttempt, getRetryGuidance } = useAdaptiveLearning();
  const { heading, body } = useLessonTypography();
  const reducedMotion = useReducedMotion();

  const [tropes, setTropes] = useState<FreeWordChallengeTrope[]>(() =>
    initialTropes?.length ? initialTropes : [],
  );
  const [loading, setLoading] = useState(() => !(initialTropes && initialTropes.length > 0));
  const [screenMode, setScreenMode] = useState<'picker' | 'practice'>(
    startInPractice ? 'practice' : 'picker',
  );
  const [selectedTropeCanonical, setSelectedTropeCanonical] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [roundIndex, setRoundIndex] = useState(0);
  const [activePromptId, setActivePromptId] = useState<string>('name');
  const [customWord, setCustomWord] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [showReminder, setShowReminder] = useState(false);
  const [streak, setStreak] = useState(0);
  const [excellentStreak, setExcellentStreak] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);
  const [passedCount, setPassedCount] = useState(0);
  const [attemptsCount, setAttemptsCount] = useState(0);
  const [retryAction, setRetryAction] = useState<AntiFrustrationAction | null>(null);

  useEffect(() => {
    if (initialTropes && initialTropes.length > 0) {
      setTropes(initialTropes);
      setLoading(false);
      return;
    }

    let isActive = true;
    const loadChallengeTropes = async () => {
      try {
        const response = await fetch(API_ENDPOINTS.taamim.freeWordChallenge);
        if (response.ok) {
          const data: FreeWordChallengeTrope[] = await response.json();
          if (isActive && Array.isArray(data) && data.length > 0) {
            setTropes(data);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to catalog/default fallback
      }

      try {
        const catalog = await fetchTaamimCatalogCached<any[]>(API_ENDPOINTS.taamim.list);
        const mapped = Array.isArray(catalog) ? mapCatalogToChallengeTropes(catalog) : [];
        if (isActive) {
          setTropes(mapped.length > 0 ? mapped : FALLBACK_CHALLENGE_TROPES);
          setLoading(false);
        }
      } catch {
        if (isActive) {
          setTropes(FALLBACK_CHALLENGE_TROPES);
          setLoading(false);
        }
      }
    };

    void loadChallengeTropes();
    return () => {
      isActive = false;
    };
  }, [initialTropes]);

  const learnedCanonicalList = React.useMemo(() => {
    const rawList =
      learnedTropes !== undefined
        ? learnedTropes
        : getLearnedTropeNames(completedLessonKeys ?? [], completedParts ?? {});
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of rawList) {
      const canonical = canonicalizeTropeName(name);
      if (!canonical || seen.has(canonical)) continue;
      seen.add(canonical);
      list.push(canonical);
    }
    return list;
  }, [completedLessonKeys, completedParts, learnedTropes]);

  const pool = React.useMemo(() => {
    if (learnedCanonicalList.length === 0) return [];
    const combined = [...tropes, ...FALLBACK_CHALLENGE_TROPES];
    const filtered: FreeWordChallengeTrope[] = [];
    for (const canonical of learnedCanonicalList) {
      const match = combined.find(
        (candidate) => canonicalizeTropeName(candidate.nameHebrew) === canonical,
      );
      if (match) {
        filtered.push(match);
      }
    }
    return filtered;
  }, [learnedCanonicalList, tropes]);

  const safeCurrentIndex = pool.length > 0 ? currentIndex % pool.length : 0;
  const current = pool[safeCurrentIndex];
  const selectedPickerIndex = React.useMemo(() => {
    if (pool.length === 0) return 0;
    if (!selectedTropeCanonical) return 0;
    const found = pool.findIndex(
      (item) => canonicalizeTropeName(item.nameHebrew) === selectedTropeCanonical,
    );
    return found >= 0 ? found : 0;
  }, [pool, selectedTropeCanonical]);
  const activePrompt = PROMPT_CHIPS.find((p) => p.id === activePromptId) ?? PROMPT_CHIPS[0];
  const symbolAsset = current ? getTropeAssets(current.nameHebrew)?.symbol : undefined;
  const fallbackSign = current ? getTropeSign(current.nameHebrew) || '\u25CC\u05A5' : '\u25CC\u05A5';
  const normalizedWord = customWord.normalize('NFC').trim();

  const handleEvaluated = (result: EvaluationResult) => {
    setAttemptsCount((count) => count + 1);
    const tier = resolveFeedbackTier(result);
    if (current) {
      const updated = recordAttempt({
        tropeId: current.nameHebrew,
        gameType: 'free_word',
        isCorrect: result.isPassed,
        feedbackTier: tier,
        primaryIssue: result.primaryIssue,
        responseTimeMs: result.responseTimeMs,
        accuracyScore: result.accuracyScore,
      });
      setRetryAction(
        result.isPassed
          ? null
          : getRetryGuidance(current.nameHebrew, result.primaryIssue, false, updated),
      );
    }

    if (result.isPassed) {
      setPassedCount((count) => count + 1);
      setStreak((prev) => prev + 1);
      if (tier === 'excellent') {
        const nextExcellent = excellentStreak + 1;
        setExcellentStreak(nextExcellent);
        if (nextExcellent === 3 || nextExcellent === 5) {
          setShowConfetti(true);
        }
      } else {
        setExcellentStreak(0);
      }
      if (user && result.xpEarned) {
        syncUserStats({ totalXp: user.totalXp + result.xpEarned });
      }
    } else {
      setStreak(0);
      setExcellentStreak(0);
    }
  };

  const handleNextTrope = () => {
    setShowReminder(false);
    setRetryAction(null);
    setRoundIndex((r) => r + 1);
    setCurrentIndex((idx) => (idx + 1) % Math.max(1, pool.length));
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <LiteConfetti visible={showConfetti} onComplete={() => setShowConfetti(false)} />
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel="חזרה למסלול"
          activeOpacity={0.75}
        >
          <PathIcon name="close" color={theme.colors.primaryDark} />
        </TouchableOpacity>
        <View style={styles.headerTitleBox}>
          <Text accessibilityRole="header" style={[styles.headerTitle, heading]}>
            אתגר המילה החופשית
          </Text>
          <Text style={[styles.headerSubtitle, body]}>שליפה פעילה ללא שמיעה מראש</Text>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.statPill} accessible accessibilityLabel={`רצף ${streak}`}>
            <PathIcon name="flame" color={theme.colors.streakOrange} size={16} />
            <AnimatedCounter value={streak} style={[styles.statText, heading]} />
          </View>
          <View
            style={styles.statPill}
            accessible
            accessibilityLabel={`${passedCount} הצלחות מתוך ${attemptsCount}`}
          >
            <PathIcon name="check" color={theme.colors.successDark} size={16} />
            <Text style={[styles.statText, heading]}>{`${passedCount}/${attemptsCount}`}</Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={theme.colors.primary} accessibilityLabel="טוען טעמים לאתגר" />
            <Text style={[styles.helperText, body]}>טוען את טעמי האתגר…</Text>
          </View>
        ) : pool.length === 0 || !current ? (
          <View testID="free-word-empty-state" style={styles.emptyCard}>
            <View style={styles.emptyIconBadge}>
              <FourPointStarIcon color="#64748B" size={24} />
            </View>
            <Text style={[styles.pickerTitle, heading]}>עדיין אין טעמים פתוחים לתרגול חופשי</Text>
            <Text style={[styles.pickerSubtitle, body]}>
              השלימו את השיעורים הראשונים במסלול כדי לפתוח טעמים לתרגול.
            </Text>
            <TactileButton
              variant="primary"
              onPress={onBack}
              accessibilityLabel="חזרה למסלול"
              style={styles.pickerStartButton}
            >
              <Text style={[styles.pickerStartText, heading]}>חזרה למסלול</Text>
            </TactileButton>
          </View>
        ) : screenMode === 'picker' ? (
          <View testID="free-word-taam-picker" style={styles.pickerCard}>
            <View style={styles.pickerIntro}>
              <Text accessibilityRole="header" style={[styles.pickerTitle, heading]}>
                תרגול חופשי
              </Text>
              <Text style={[styles.pickerSubtitle, body]}>
                בחרו טעם שכבר למדתם וקראו מילה לבחירתכם.
              </Text>
            </View>

            <View style={styles.pickerList} accessibilityRole="radiogroup" accessibilityLabel="הטעמים שלמדתם">
              <Text style={[styles.pickerListLabel, heading]}>הטעמים שלמדתם</Text>
              {pool.map((trope, idx) => {
                const canonical = canonicalizeTropeName(trope.nameHebrew);
                const isSelected = idx === selectedPickerIndex;
                return (
                  <Pressable
                    key={trope.tropeId || trope.nameHebrew}
                    testID={`free-word-picker-option-${trope.nameHebrew}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={trope.nameHebrew}
                    onPress={() => {
                      hapticSelect();
                      setSelectedTropeCanonical(canonical);
                    }}
                    style={[styles.pickerOption, isSelected && styles.pickerOptionSelected]}
                  >
                    <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                      {isSelected && <View style={styles.radioDot} />}
                    </View>
                    <Text style={[styles.pickerOptionText, heading]}>{trope.nameHebrew}</Text>
                  </Pressable>
                );
              })}
            </View>

            <TactileButton
              testID="free-word-picker-start"
              variant="primary"
              accessibilityLabel="התחילו תרגול"
              onPress={() => {
                setShowReminder(false);
                setCurrentIndex(selectedPickerIndex);
                setRoundIndex((r) => r + 1);
                setScreenMode('practice');
              }}
              style={styles.pickerStartButton}
              contentStyle={styles.pickerStartFace}
            >
              <Text style={[styles.pickerStartText, heading]}>התחילו תרגול</Text>
            </TactileButton>
          </View>
        ) : (
          <>
            <View style={styles.practiceHeaderRow}>
              <TouchableOpacity
                testID="free-word-change-taam"
                onPress={() => {
                  hapticSelect();
                  setShowReminder(false);
                  setSelectedTropeCanonical(canonicalizeTropeName(current.nameHebrew));
                  setScreenMode('picker');
                }}
                style={styles.changeTaamChip}
                accessibilityRole="button"
                accessibilityLabel="החלפת טעם לתרגול"
              >
                <Text style={[styles.changeTaamText, body]}>בחירת טעם אחר</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.tropeCard}>
              <Text style={[styles.cardBadge, body]}>הטעם לביצוע</Text>
              <View style={styles.symbolBox}>
                {symbolAsset ? (
                  <Image
                    testID="free-word-trope-symbol"
                    source={symbolAsset}
                    style={styles.symbolImage}
                    resizeMode="contain"
                  />
                ) : (
                  <Text testID="free-word-trope-symbol-fallback" style={styles.symbolFallbackText}>
                    {fallbackSign}
                  </Text>
                )}
              </View>
              <Text style={[styles.tropeName, heading]}>{current.nameHebrew}</Text>
              <View style={styles.syllableBadge}>
                <Text style={[styles.syllableBadgeText, body]}>{current.recommendedSyllables}</Text>
              </View>
              <Text style={[styles.syllableHint, body]}>{current.syllableHintHebrew}</Text>
            </View>

            <View style={styles.promptSection}>
              <Text style={[styles.sectionLabel, heading]}>בחרו מילה שתרצו לשיר:</Text>
              <View style={styles.chipsRow}>
                {PROMPT_CHIPS.map((chip) => (
                  <TactilePromptChip
                    key={chip.id}
                    label={chip.labelHebrew}
                    isSelected={chip.id === activePrompt.id}
                    onPress={() => setActivePromptId(chip.id)}
                    textStyle={body}
                  />
                ))}
              </View>

              <TextInput
                testID="free-word-custom-input"
                value={customWord}
                onChangeText={setCustomWord}
                onFocus={() => setInputFocused(true)}
                onBlur={() => setInputFocused(false)}
                placeholder={activePrompt.placeholderHebrew}
                placeholderTextColor={theme.colors.placeholderText}
                style={[
                  styles.wordInput,
                  body,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined,
                  inputFocused && styles.wordInputFocused,
                ]}
                textAlign="right"
                accessibilityLabel="הזנת מילה חופשית"
                returnKeyType="done"
              />

              {activePrompt.suggestedWords && (
                <View style={styles.suggestionsRow}>
                  {activePrompt.suggestedWords.map((word) => {
                    const cleanSuggestion = word.normalize('NFC');
                    const isPicked = normalizedWord === cleanSuggestion;
                    return (
                      <TouchableOpacity
                        key={cleanSuggestion}
                        onPress={() => setCustomWord(cleanSuggestion)}
                        style={[styles.suggestionChip, isPicked && styles.suggestionChipSelected]}
                        accessibilityRole="button"
                        accessibilityLabel={`בחר במילה ${cleanSuggestion}`}
                      >
                        <Text style={[styles.suggestionText, body]}>{cleanSuggestion}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {normalizedWord.length > 0 && (
                <View testID="free-word-preview-card" style={styles.previewCard}>
                  <Text style={[styles.previewLabel, body]}>המילה שלך לביצוע:</Text>
                  <Text style={[styles.previewWord, heading]}>{normalizedWord}</Text>
                </View>
              )}
            </View>

            <VoicePracticePanel
              key={`${current.tropeId}-${roundIndex}`}
              userId={user?.id}
              referenceRecordingId={current.referenceRecordingId ?? undefined}
              tropeId={current.tropeId}
              challengeMode="free_word"
              customWordHebrew={normalizedWord || undefined}
              durationMs={current.durationMs ?? 2000}
              retryAction={retryAction}
              onSkipAfterRetries={pool.length > 1 ? handleNextTrope : undefined}
              onEvaluated={handleEvaluated}
            />

            {current.reminderAudioUrl && (
              <View style={styles.reminderBox}>
                {!showReminder ? (
                  <TouchableOpacity
                    testID="free-word-reminder-toggle"
                    style={styles.reminderToggle}
                    onPress={() => {
                      hapticSelect();
                      setShowReminder(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="השמע תזכורת לניגון"
                    activeOpacity={0.8}
                  >
                    <PathIcon name="speaker" color={theme.colors.primaryDark} size={17} />
                    <Text style={[styles.reminderToggleText, body]}>השמע תזכורת לניגון</Text>
                  </TouchableOpacity>
                ) : (
                  <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(MICRO_MS)}>
                    <AudioPlayerButton
                      audioUrl={current.reminderAudioUrl}
                      label="נגן תזכורת"
                    />
                  </Animated.View>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {screenMode === 'practice' && pool.length > 1 && (
        <View style={styles.footer}>
          <TactileButton
            testID="free-word-next-button"
            variant="primary"
            onPress={handleNextTrope}
            accessibilityLabel="לטעם הבא"
            style={styles.nextButtonWrapper}
          >
            <Text style={[styles.nextButtonText, heading]}>לטעם הבא</Text>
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
    backgroundColor: theme.colors.background,
  },
  header: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.md + 4,
    paddingVertical: theme.spacing.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
    gap: theme.spacing.sm,
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xl,
    color: theme.colors.textOnPrimary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  headerSubtitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textSecondary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  statsRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    gap: theme.spacing.xs,
  },
  statPill: {
    minHeight: 36,
    paddingHorizontal: theme.spacing.sm + 2,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  statText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textOnPrimary,
  },
  scroll: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: theme.spacing.md + 4,
    paddingVertical: theme.spacing.md + 4,
    gap: theme.spacing.md,
  },
  loadingCard: {
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  helperText: {
    color: theme.colors.textSecondary,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  tropeCard: {
    width: '100%',
    borderRadius: 24,
    backgroundColor: theme.colors.surface,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.primarySoft,
    borderBottomColor: theme.colors.primary,
    padding: theme.spacing.lg,
    alignItems: 'center',
    gap: theme.spacing.sm,
    ...theme.shadows.sm,
  },
  cardBadge: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.primaryLight,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    overflow: 'hidden',
  },
  symbolBox: {
    width: 100,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.backgroundSecondary,
    borderRadius: theme.borderRadius.md + 2,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  symbolImage: {
    width: 78,
    height: 54,
  },
  symbolFallbackText: {
    fontSize: 38,
    color: theme.colors.primaryDark,
  },
  tropeName: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xxl,
    color: theme.colors.textOnPrimary,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  syllableBadge: {
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    borderRadius: theme.borderRadius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 1,
  },
  syllableBadgeText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.primaryDark,
    fontWeight: '600',
  },
  syllableHint: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  promptSection: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    padding: theme.spacing.md + 2,
    gap: theme.spacing.sm + 2,
    ...theme.shadows.sm,
  },
  sectionLabel: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textOnPrimary,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  chipsRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  promptChip: {
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.background,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: theme.colors.borderSubtle,
    borderBottomColor: theme.colors.borderDark,
    justifyContent: 'center',
  },
  promptChipSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  promptChipText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textPrimary,
    writingDirection: 'rtl',
  },
  promptChipTextSelected: {
    color: theme.colors.primaryDark,
    fontWeight: '700',
  },
  wordInput: {
    width: '100%',
    minHeight: 50,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1.5,
    borderColor: theme.colors.inputBorder,
    backgroundColor: theme.colors.inputBackground,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm + 2,
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.inputText,
    writingDirection: 'rtl',
  },
  wordInputFocused: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.primary,
    borderWidth: 2,
  },
  suggestionsRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  suggestionChip: {
    minHeight: 42,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    justifyContent: 'center',
  },
  suggestionChipSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
  },
  suggestionText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.primaryDark,
  },
  previewCard: {
    width: '100%',
    borderRadius: theme.borderRadius.md + 2,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primarySoft,
    padding: theme.spacing.md,
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  previewLabel: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.primaryDark,
    writingDirection: 'rtl',
  },
  previewWord: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xxl,
    color: theme.colors.textOnPrimary,
    writingDirection: 'rtl',
    textAlign: 'center',
  },
  reminderBox: {
    alignItems: 'center',
    marginTop: theme.spacing.xs,
  },
  reminderToggle: {
    minHeight: 48,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: theme.colors.primarySoft,
    borderBottomColor: theme.colors.borderDark,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  reminderToggleText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.primaryDark,
    fontWeight: '600',
  },
  footer: {
    paddingHorizontal: theme.spacing.md + 4,
    paddingVertical: theme.spacing.md,
    borderTopWidth: 1.5,
    borderTopColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  nextButtonWrapper: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  nextButtonText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
  pickerCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 20,
    gap: 20,
  },
  pickerIntro: {
    width: '100%',
    gap: 7,
  },
  pickerTitle: {
    fontFamily: fontRegular,
    fontSize: 23,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  pickerSubtitle: {
    fontFamily: fontRegular,
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  pickerList: {
    width: '100%',
    gap: 8,
  },
  pickerListLabel: {
    fontFamily: fontRegular,
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  pickerOption: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    width: '100%',
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#F7F9FC',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  pickerOptionSelected: {
    backgroundColor: '#E5F6FE',
    borderColor: '#148ECC',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#6B7280',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: '#00689F',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#00689F',
  },
  pickerOptionText: {
    flex: 1,
    fontFamily: fontRegular,
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  pickerStartButton: {
    width: '100%',
  },
  pickerStartFace: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: '#1CB0F6',
    borderBottomWidth: 4,
    borderBottomColor: '#148ECC',
  },
  pickerStartText: {
    fontFamily: fontRegular,
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'center',
  },
  emptyCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  emptyIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  practiceHeaderRow: {
    width: '100%',
    flexDirection: 'row-reverse',
    justifyContent: 'flex-start',
  },
  changeTaamChip: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: '#E5F6FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    justifyContent: 'center',
  },
  changeTaamText: {
    fontFamily: fontRegular,
    fontSize: 13,
    fontWeight: '600',
    color: '#00689F',
  },
});
