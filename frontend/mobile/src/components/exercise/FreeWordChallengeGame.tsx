import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  FreeWordChallengePrompt,
  FreeWordChallengeTrope,
} from '@taamim/shared-types';
import { API_ENDPOINTS } from '../../config/api';
import { getTropeAssets } from '../../constants/tropeAssets';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import { fetchTaamimCatalogCached } from '../../utils/audioPrefetcher';
import { getTropeSign } from '../../utils/lessonBuilder';
import { PathIcon } from '../PathIcon';
import { AudioPlayerButton } from './AudioPlayerButton';
import { EvaluationResult, VoicePracticePanel } from './VoicePracticePanel';

interface FreeWordChallengeGameProps {
  onBack: () => void;
  initialTropes?: FreeWordChallengeTrope[];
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

export const FreeWordChallengeGame: React.FC<FreeWordChallengeGameProps> = ({
  onBack,
  initialTropes,
}) => {
  const { user, syncUserStats } = useAuth();
  const { heading, body } = useLessonTypography();

  const [tropes, setTropes] = useState<FreeWordChallengeTrope[]>(() =>
    initialTropes?.length ? initialTropes : [],
  );
  const [loading, setLoading] = useState(() => !(initialTropes && initialTropes.length > 0));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [roundIndex, setRoundIndex] = useState(0);
  const [activePromptId, setActivePromptId] = useState<string>('name');
  const [customWord, setCustomWord] = useState('');
  const [showReminder, setShowReminder] = useState(false);
  const [streak, setStreak] = useState(0);
  const [passedCount, setPassedCount] = useState(0);
  const [attemptsCount, setAttemptsCount] = useState(0);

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

  const pool = tropes.length > 0 ? tropes : FALLBACK_CHALLENGE_TROPES;
  const current = pool[currentIndex % pool.length];
  const activePrompt = PROMPT_CHIPS.find((p) => p.id === activePromptId) ?? PROMPT_CHIPS[0];
  const symbolAsset = getTropeAssets(current.nameHebrew)?.symbol;
  const fallbackSign = getTropeSign(current.nameHebrew) || '\u25CC\u05A5';
  const normalizedWord = customWord.normalize('NFC').trim();

  const handleEvaluated = (result: EvaluationResult) => {
    setAttemptsCount((count) => count + 1);
    if (result.isPassed) {
      setPassedCount((count) => count + 1);
      setStreak((prev) => prev + 1);
      if (user && result.xpEarned) {
        syncUserStats({ totalXp: user.totalXp + result.xpEarned });
      }
    } else {
      setStreak(0);
    }
  };

  const handleNextTrope = () => {
    setShowReminder(false);
    setRoundIndex((r) => r + 1);
    setCurrentIndex((idx) => (idx + 1) % pool.length);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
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
            <Text style={[styles.statText, heading]}>{streak}</Text>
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
        ) : (
          <>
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
                {PROMPT_CHIPS.map((chip) => {
                  const isSelected = chip.id === activePrompt.id;
                  return (
                    <TouchableOpacity
                      key={chip.id}
                      onPress={() => setActivePromptId(chip.id)}
                      style={[styles.promptChip, isSelected && styles.promptChipSelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.promptChipText,
                          body,
                          isSelected && styles.promptChipTextSelected,
                        ]}
                      >
                        {chip.labelHebrew}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TextInput
                testID="free-word-custom-input"
                value={customWord}
                onChangeText={setCustomWord}
                placeholder={activePrompt.placeholderHebrew}
                placeholderTextColor={theme.colors.placeholderText}
                style={[styles.wordInput, body]}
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
              onEvaluated={handleEvaluated}
            />

            {current.reminderAudioUrl && (
              <View style={styles.reminderBox}>
                {!showReminder ? (
                  <TouchableOpacity
                    testID="free-word-reminder-toggle"
                    style={styles.reminderToggle}
                    onPress={() => setShowReminder(true)}
                    accessibilityRole="button"
                    accessibilityLabel="השמע תזכורת לניגון"
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.reminderToggleText, body]}>השמע תזכורת לניגון</Text>
                  </TouchableOpacity>
                ) : (
                  <AudioPlayerButton
                    audioUrl={current.reminderAudioUrl}
                    label="נגן תזכורת"
                  />
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          testID="free-word-next-button"
          style={styles.nextButton}
          onPress={handleNextTrope}
          accessibilityRole="button"
          accessibilityLabel="לטעם הבא"
          activeOpacity={0.85}
        >
          <Text style={[styles.nextButtonText, heading]}>לטעם הבא</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.surface,
  },
  header: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md + 4,
    paddingVertical: theme.spacing.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: theme.spacing.sm,
  },
  closeButton: {
    width: 48,
    height: 48,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xl,
    color: theme.colors.textPrimary,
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
    backgroundColor: theme.colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: theme.colors.borderLight,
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
    paddingVertical: theme.spacing.md,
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
    borderRadius: theme.borderRadius.card,
    backgroundColor: theme.colors.backgroundSecondary,
    borderWidth: 2,
    borderColor: theme.colors.primarySoft,
    padding: theme.spacing.md + 4,
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  cardBadge: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.primaryLight,
    paddingHorizontal: theme.spacing.sm + 4,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    overflow: 'hidden',
  },
  symbolBox: {
    width: 96,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  symbolImage: {
    width: 76,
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
    paddingVertical: theme.spacing.xs,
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
    color: theme.colors.textPrimary,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  promptSection: {
    width: '100%',
    gap: theme.spacing.sm,
  },
  sectionLabel: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textPrimary,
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
    backgroundColor: theme.colors.surface,
    borderWidth: 2,
    borderColor: theme.colors.border,
    justifyContent: 'center',
  },
  promptChipSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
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
    minHeight: 48,
    borderRadius: theme.borderRadius.md,
    borderWidth: 2,
    borderColor: theme.colors.inputBorder,
    backgroundColor: theme.colors.inputBackground,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.inputText,
    writingDirection: 'rtl',
  },
  suggestionsRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  suggestionChip: {
    minHeight: 40,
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
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primarySoft,
    padding: theme.spacing.sm + 4,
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
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  nextButton: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    minHeight: 48,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.primary,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.sm + 4,
  },
  nextButtonText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
});
