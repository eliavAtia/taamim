/**
 * מסך התרגול האינטראקטיבי המרכזי (Interactive Practice Screen).
 * מנהל את לולאת התרגול המלאה (Core Practice Loop):
 * 1. שלב היכרות (INTRO): האזנה לחזן, צפייה בקו הגובה (Pitch Contour) ותרגול קולי במיקרופון (DTW).
 * 2. שלב זיהוי שמיעתי וויזואלי (CHOOSE_TROPE): בחירת שם הטעם הנכון לפי הצליל או הסימן.
 * 3. שלב השלמת רצף טעמים (COMPLETE_SEQUENCE): הבנת ההקשר התחבירי של שרשרת הטעמים בפסוק.
 */
import React, { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { useAuth } from '../context/AuthContext';
import { PathIcon } from '../components/PathIcon';
import { ExerciseLayout, ExerciseStatus } from '../components/exercise/ExerciseLayout';
import { TropeCard } from '../components/exercise/TropeCard';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { SequenceSlot } from '../components/exercise/SequenceSlot';
import { HebrewVerseText } from '../components/HebrewVerseText';
import { VERSE_EXAMPLES } from '../constants/verseExamples';
import { AudioCalibrationScreen } from './AudioCalibrationScreen';
import {
  buildSessionExercises,
  DEFAULT_EXERCISE_BANK,
  LESSON_KINDS,
  LessonKind,
} from '../utils/lessonBuilder';
import { API_ENDPOINTS } from '../config/api';

interface TaamSoundRecord {
  id: string;
  audioUrl?: string;
  durationMs?: number;
  labelHebrew?: string;
  pitchDataJson?: string | Record<string, any>;
}

interface TaamRecord {
  nameHebrew: string;
  descriptionHebrew?: string;
  wordImageUrl?: string | null;
  symbolImageUrl?: string | null;
  taamSound?: TaamSoundRecord | null;
  taamSamples?: TaamSoundRecord[];
}

interface PracticeScreenProps {
  title: string;       // כותרת השיעור המוצגת למעלה
  unitId?: number;     // מספר יחידה (ברירת מחדל: 1)
  lessonId?: number;   // מספר שיעור (ברירת מחדל: 1)
  part: number;
  partCount: number;
  lessonKind: LessonKind;
  onBack: () => void;  // חזרה למפת השיעורים
  onFinished: () => void;
  onNextPart?: () => void;
  reviewTrope?: string;
}

export const PracticeScreen: React.FC<PracticeScreenProps> = ({
  title,
  unitId = 1,
  lessonId = 1,
  part,
  partCount,
  lessonKind,
  onBack,
  onFinished,
  onNextPart,
  reviewTrope,
}) => {
  const { user, deductHeart, syncUserStats } = useAuth();
  const { heading, body } = useLessonTypography();
  const [hearts, setHearts] = useState(user?.hearts ?? 5);

  const sessionExercises = useMemo(
    () => buildSessionExercises(DEFAULT_EXERCISE_BANK, unitId, lessonId, part, reviewTrope),
    [lessonId, unitId, part, reviewTrope],
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [selectedSign, setSelectedSign] = useState<string | null>(null);
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<ExerciseStatus>('idle');
  const [showCalibration, setShowCalibration] = useState(false);
  const [taamim, setTaamim] = useState<TaamRecord[] | null>(null);

  const currentExercise = sessionExercises[currentIndex];
  const activeTaam = taamim?.find(
    (taam) => taam.nameHebrew.normalize('NFC') === currentExercise?.answer.normalize('NFC'),
  );
  const taamSound = activeTaam?.taamSound ?? undefined;
  const activeAudioUrl = currentExercise?.audioUrl ?? taamSound?.audioUrl;
  const example = currentExercise ? VERSE_EXAMPLES[currentExercise.answer] : undefined;
  const listenChooseName = lessonKind !== 'intro';
  const verseQuestion = currentExercise?.kind === 'COMPLETE_SEQUENCE' && example;

  useEffect(() => {
    if (typeof user?.hearts === 'number') {
      setHearts(user.hearts);
    }
  }, [user?.hearts]);

  const { referencePoints, referenceDurationMs } = useMemo(() => {
    if (!taamSound?.pitchDataJson) {
      return { referencePoints: [], referenceDurationMs: taamSound?.durationMs ?? 2000 };
    }

    try {
      const parsed =
        typeof taamSound.pitchDataJson === 'string'
          ? JSON.parse(taamSound.pitchDataJson)
          : taamSound.pitchDataJson;

      const rawPoints: any[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.points)
        ? parsed.points
        : [];

      const points = rawPoints.map((pt) => ({
        timestampMs: Number(pt.timestampMs || 0),
        semitoneRel: Number(pt.semitoneRel || 0),
      }));

      const duration = Number(parsed?.durationMs || taamSound.durationMs || 2000);
      return { referencePoints: points, referenceDurationMs: duration };
    } catch {
      return { referencePoints: [], referenceDurationMs: taamSound?.durationMs ?? 2000 };
    }
  }, [taamSound]);

  useEffect(() => {
    let isActive = true;

    const loadTaamSound = async () => {
      try {
        const response = await fetch(API_ENDPOINTS.taamim.list);
        if (!response.ok) throw new Error('Failed to load taamim');

        const taamim: TaamRecord[] = await response.json();
        if (isActive) setTaamim(taamim);
      } catch (err) {
        console.warn('Failed to load taam sound:', API_ENDPOINTS.taamim.list, err);
        if (isActive) setTaamim([]);
      }
    };

    void loadTaamSound();
    return () => {
      isActive = false;
    };
  }, []);

  if (showCalibration) return <AudioCalibrationScreen onBack={() => setShowCalibration(false)} />;

  // Victory screen
  if (currentIndex >= sessionExercises.length) {
    return (
      <SafeAreaView style={styles.victoryScreen}>
        <View style={styles.victoryContent}>
          {sessionExercises.length > 0 && (
            <View style={styles.victoryMark}>
              <PathIcon name="check" color={theme.colors.successDark} size={30} />
            </View>
          )}
          <Text style={[styles.victoryTitle, heading]}>
            {sessionExercises.length === 0 ? 'אין תרגילים זמינים' : reviewTrope ? 'סיימת את החזרה!' :
              onNextPart ? `סיימת חלק ${part} מתוך ${partCount}` : 'השיעור הושלם'}
          </Text>
          <Text style={[styles.victorySubtitle, body]}>
            {title}{onNextPart ? ` · ${part} מתוך ${partCount} חלקים הושלמו` : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.victoryButton}
          onPress={onNextPart ?? onBack}
          accessibilityRole="button"
          activeOpacity={0.85}
        >
          <Text style={[theme.presets.buttons.primary.text, heading]}>
            {onNextPart ? 'לחלק הבא' : reviewTrope ? 'חזרה לתרגול' : 'המשך במסלול'}
          </Text>
        </TouchableOpacity>
        {onNextPart && (
          <TouchableOpacity onPress={onBack} style={styles.backToMap} accessibilityRole="button">
            <Text style={[styles.victorySubtitle, body]}>חזרה למפה</Text>
          </TouchableOpacity>
        )}
      </SafeAreaView>
    );
  }

  const progress = (currentIndex + 1) / sessionExercises.length;
  const isIntro = currentExercise.kind === 'INTRO';
  const isMatching = currentExercise.kind === 'MATCH_TROPES';
  const matchingNames = isMatching ? currentExercise.options.slice(0, 2) : [];
  const matchingSigns = [...matchingNames].sort((first, second) => first.localeCompare(second, 'he'));

  const handleSelectOption = (option: string) => {
    if (status === 'correct') return;
    setSelectedOption(option);
    setStatus('ready');
  };

  const handleAction = () => {
    if (isIntro) {
      // Advance to next
      advanceNext();
      return;
    }

    if (status === 'idle') {
      return;
    }

    if (status === 'ready') {
      const isCorrect = isMatching
        ? matchingSigns.every((sign) => matches[sign] === sign)
        : verseQuestion
        ? verseQuestion.matches.includes(Number(selectedOption))
        : selectedOption === currentExercise.answer;
      if (isCorrect) {
        setStatus('correct');
      } else {
        setStatus('wrong');
        if (user) {
          void deductHeart().then(setHearts);
        } else {
          setHearts((h) => Math.max(0, h - 1));
        }
      }
      return;
    }

    if (status === 'correct') {
      advanceNext();
      return;
    }

    if (status === 'wrong') {
      // Allow retry
      setSelectedOption(null);
      setSelectedSign(null);
      setMatches({});
      setStatus('idle');
    }
  };

  const advanceNext = () => {
    setSelectedOption(null);
    setSelectedSign(null);
    setMatches({});
    setStatus('idle');
    setCurrentIndex((i) => i + 1);
    if (currentIndex + 1 === sessionExercises.length) onFinished();
  };

  const getButtonLabel = () => {
    if (isIntro) return sessionExercises[currentIndex + 1]?.kind === 'INTRO' ? 'המשך' : 'המשך לזיהוי';
    if (status === 'correct') return 'המשך';
    if (status === 'wrong') return 'נסה שוב';
    return 'בדיקה';
  };

  const waitingForCatalog = taamim === null && (isIntro || currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL');
  const isButtonDisabled = !isIntro && (waitingForCatalog || status === 'idle');

  return (
    <ExerciseLayout
      onClose={onBack}
      progress={progress}
      hearts={hearts}
      title={title}
      subtitle={`יחידה ${unitId} · חלק ${part} מתוך ${partCount}`}
      category={LESSON_KINDS[lessonKind].label}
      status={status}
      feedbackText={status === 'wrong'
        ? verseQuestion
          ? `✕ הטעם מופיע במילה ${verseQuestion.words[verseQuestion.matches[0]]}`
          : isMatching ? '✕ בדקו את הסימנים ונסו להתאים שוב'
            : `✕ התשובה היא ${currentExercise.answer}${activeTaam?.descriptionHebrew ? ` · ${activeTaam.descriptionHebrew}` : ''}`
        : undefined}
      buttonLabel={getButtonLabel()}
      buttonDisabled={isButtonDisabled}
      onAction={handleAction}
    >
      {isIntro && (
        <View style={styles.introContainer}>
          <Text style={styles.promptText}>{lessonKind === 'review' ? 'נזכרים בצלילים' : currentExercise.answer}</Text>
          <Text style={styles.helper}>
            {lessonKind === 'review'
              ? currentExercise.unitId < unitId ? 'טעם מהיחידה הקודמת' : 'טעם מהיחידה הנוכחית'
              : activeAudioUrl ? 'איך הסימן נראה ואיך הטעם נשמע' : 'איך הסימן נראה'}
          </Text>
          <TropeCard
            name={currentExercise.answer}
            wordImageUrl={currentExercise.wordImageUrl ?? activeTaam?.wordImageUrl ?? undefined}
            size="lg"
            status="selected"
            style={styles.introCard}
          />
          {example && <HebrewVerseText>{example.words.join(' ')}</HebrewVerseText>}
          {activeTaam?.descriptionHebrew && <Text style={styles.helper}>{activeTaam.descriptionHebrew}</Text>}
          {waitingForCatalog && <ActivityIndicator color={theme.colors.primary} accessibilityLabel="טוען הקלטות" />}
          {activeAudioUrl && <View style={styles.audioWrapper}>
            <AudioPlayerButton key={activeAudioUrl} audioUrl={activeAudioUrl} />
          </View>}
          {activeTaam?.taamSamples?.filter((sample) => sample.audioUrl).map((sample, index) => (
            <View key={sample.id} style={styles.audioWrapper}>
              <Text style={styles.helper}>{sample.labelHebrew ?? `דוגמה ${index + 1}`}</Text>
              <AudioPlayerButton audioUrl={sample.audioUrl} />
            </View>
          ))}
          {taamSound?.id && <VoicePracticePanel
            userId={user?.id}
            referenceRecordingId={taamSound?.id}
            referencePoints={referencePoints}
            durationMs={referenceDurationMs}
            onEvaluated={(evalResult) => {
              if (user && evalResult.xpEarned) {
                syncUserStats({ totalXp: user.totalXp + evalResult.xpEarned });
              }
            }}
          />}
          {taamSound?.id && <TouchableOpacity accessibilityRole="button" onPress={() => setShowCalibration(true)} style={styles.backToMap}>
            <Text style={styles.helper}>כיול שמע ומיקרופון</Text>
          </TouchableOpacity>}
        </View>
      )}

      {!isIntro && waitingForCatalog && (
        <View style={styles.promptWrapper}>
          <Text style={styles.promptText}>איזה טעם שמעת?</Text>
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel="טוען הקלטה" />
        </View>
      )}

      {/* 2. CHOOSE_TROPE Stage */}
      {(currentExercise.kind === 'CHOOSE_TROPE' ||
        (currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL' && !waitingForCatalog && !activeAudioUrl)) && (
        <View style={styles.chooseContainer}>
          <View style={styles.promptWrapper}>
            <Text style={styles.promptText}>
              איזה טעם זה?
            </Text>
            <TropeCard
              name={currentExercise.answer}
              size="md"
              displayMode="symbolOnly"
              status="default"
              disabled
            />
          </View>

          <View style={styles.optionsGrid}>
            {currentExercise.options.map((option) => {
              const isSelected = selectedOption === option;
              let cardStatus: 'default' | 'selected' | 'correct' | 'wrong' = 'default';
              if (isSelected) {
                if (status === 'correct') cardStatus = 'correct';
                else if (status === 'wrong') cardStatus = 'wrong';
                else cardStatus = 'selected';
              }

              return (
                <TropeCard
                  key={option}
                  name={option}
                  size="md"
                  displayMode="nameOnly"
                  status={cardStatus}
                  onPress={() => handleSelectOption(option)}
                  disabled={status === 'correct'}
                  style={styles.gridCard}
                />
              );
            })}
          </View>
        </View>
      )}

      {/* 2B. LISTEN_CHOOSE_SYMBOL Reverse Stage (Audio -> Symbol) */}
      {currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL' && activeAudioUrl && (
        <View style={styles.chooseContainer}>
          <View style={styles.promptWrapper}>
            <Text style={styles.promptText}>
              {listenChooseName ? 'איזה טעם שמעת?' : 'איזה סימן טעם שמעת?'}
            </Text>
            <AudioPlayerButton key={activeAudioUrl} audioUrl={activeAudioUrl} />
            <Text style={styles.helper}>אפשר להאזין שוב</Text>
          </View>

          <View style={styles.optionsGrid}>
            {currentExercise.options.map((option) => {
              const isSelected = selectedOption === option;
              let cardStatus: 'default' | 'selected' | 'correct' | 'wrong' = 'default';
              if (isSelected) {
                if (status === 'correct') cardStatus = 'correct';
                else if (status === 'wrong') cardStatus = 'wrong';
                else cardStatus = 'selected';
              }

              return (
                <TropeCard
                  key={option}
                  name={option}
                  size="md"
                  displayMode={listenChooseName ? 'nameOnly' : 'symbolOnly'}
                  status={cardStatus}
                  onPress={() => handleSelectOption(option)}
                  disabled={status === 'correct'}
                  style={styles.gridCard}
                />
              );
            })}
          </View>
        </View>
      )}

      {/* 3. COMPLETE_SEQUENCE Stage */}
      {isMatching && (
        <View style={styles.promptWrapper}>
          <Text style={styles.promptText}>התאימו כל סימן לשם הטעם</Text>
          <Text style={styles.helper}>בחרו סימן, ואז בחרו את שמו.</Text>
          <View style={styles.matchColumns}>
            <View style={styles.matchColumn}>
              {matchingSigns.map((sign, index) => (
                <View key={sign}>
                  <TropeCard
                    name={sign}
                    accessibilityLabel={`סימן ${index + 1}`}
                    size="sm"
                    displayMode="symbolOnly"
                    status={selectedSign === sign || matches[sign] ? 'selected' : 'default'}
                    disabled={status === 'correct' || status === 'wrong'}
                    onPress={() => setSelectedSign(sign)}
                  />
                  {matches[sign] && <Text style={styles.helper}>{index + 1} · {matches[sign]}</Text>}
                </View>
              ))}
            </View>
            <View style={styles.matchColumn}>
              {matchingNames.map((name) => (
                <TropeCard
                  key={name}
                  name={name}
                  size="sm"
                  displayMode="nameOnly"
                  status={Object.values(matches).includes(name) ? 'selected' : 'default'}
                  disabled={!selectedSign || status === 'correct' || status === 'wrong'}
                  onPress={() => {
                    if (!selectedSign) return;
                    const next = Object.fromEntries(Object.entries(matches).filter(([, match]) => match !== name));
                    next[selectedSign] = name;
                    setMatches(next);
                    setSelectedSign(null);
                    setStatus(Object.keys(next).length === matchingSigns.length ? 'ready' : 'idle');
                  }}
                />
              ))}
            </View>
          </View>
        </View>
      )}
      {verseQuestion && (
        <View style={styles.promptWrapper}>
          <Text style={styles.promptText}>באיזו מילה מופיע {currentExercise.answer}?</Text>
          <View style={styles.verseWords}>
            {verseQuestion.words.map((word, index) => (
              <TouchableOpacity
                key={index}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedOption === String(index) }}
                disabled={status === 'correct'}
                onPress={() => handleSelectOption(String(index))}
                style={[styles.verseWord, selectedOption === String(index) && styles.verseWordSelected]}
              >
                <HebrewVerseText>{word}</HebrewVerseText>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.helper}>{verseQuestion.source}</Text>
        </View>
      )}
      {currentExercise.kind === 'COMPLETE_SEQUENCE' && !verseQuestion && (
        <View style={styles.sequenceContainer}>
          <Text style={styles.sequencePrompt}>השלם את הטעם החסר ברצף:</Text>

          <View style={styles.sequenceRow}>
            {(currentExercise.sequence ?? []).map((trope, idx) => {
              const isTarget = trope === currentExercise.answer;
              if (isTarget) {
                const filledLabel = selectedOption ?? undefined;
                let slotStatus: 'empty' | 'active' | 'filled' | 'correct' | 'wrong' = filledLabel ? 'filled' : 'empty';
                if (status === 'correct') slotStatus = 'correct';
                if (status === 'wrong') slotStatus = 'wrong';

                return (
                  <SequenceSlot
                    key={`slot-${idx}`}
                    label={filledLabel}
                    isPlaceholder={!filledLabel}
                    status={slotStatus}
                  />
                );
              }

              return (
                <SequenceSlot
                  key={`slot-${idx}`}
                  label={trope}
                  status="filled"
                  disabled
                />
              );
            })}
          </View>

          <View style={styles.optionsRow}>
            {currentExercise.options.map((option) => {
              const isSelected = selectedOption === option;
              let cardStatus: 'default' | 'selected' | 'correct' | 'wrong' = 'default';
              if (isSelected) {
                if (status === 'correct') cardStatus = 'correct';
                else if (status === 'wrong') cardStatus = 'wrong';
                else cardStatus = 'selected';
              }

              return (
                <TropeCard
                  key={option}
                  name={option}
                  size="sm"
                  displayMode="symbolOnly"
                  status={cardStatus}
                  onPress={() => handleSelectOption(option)}
                  disabled={status === 'correct'}
                  style={styles.sequenceOptionCard}
                />
              );
            })}
          </View>
        </View>
      )}
    </ExerciseLayout>
  );
};

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  introContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: theme.spacing.md,
  },
  introCard: {
    marginVertical: theme.spacing.md,
    width: '100%',
  },
  audioWrapper: {
    marginVertical: theme.spacing.md,
  },
  helper: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
  },
  chooseContainer: {
    width: '100%',
    alignItems: 'center',
  },
  promptWrapper: {
    alignItems: 'center',
    marginBottom: theme.spacing.xl,
    width: '100%',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.backgroundSecondary,
  },
  promptText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.md,
    textAlign: 'center',
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.spacing.md,
    width: '100%',
  },
  gridCard: {
    width: '45%',
  },
  sequenceContainer: {
    width: '100%',
    alignItems: 'center',
  },
  matchColumns: { flexDirection: 'row-reverse', width: '100%', gap: theme.spacing.md, marginTop: theme.spacing.md },
  matchColumn: { flex: 1, gap: theme.spacing.sm },
  verseWords: {
    ...theme.layoutDirection.ltr, flexDirection: 'row-reverse', flexWrap: 'wrap',
    justifyContent: 'flex-start', alignSelf: 'stretch', gap: theme.spacing.xs,
  },
  verseWord: {
    minHeight: 48, minWidth: 48, justifyContent: 'center',
    paddingHorizontal: theme.spacing.sm, borderRadius: theme.borderRadius.sm,
  },
  verseWordSelected: { backgroundColor: theme.colors.primarySoft },
  sequencePrompt: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.lg,
    textAlign: 'center',
  },
  sequenceRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing.xxl,
    gap: theme.spacing.xs,
  },
  optionsRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    width: '100%',
  },
  sequenceOptionCard: {
    minWidth: 100,
  },
  victoryScreen: {
    flex: 1,
    backgroundColor: theme.colors.backgroundSecondary,
    justifyContent: 'space-between',
    padding: theme.spacing.lg,
  },
  victoryContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  victoryMark: {
    width: 80, height: 80, borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.successLight, borderWidth: 2, borderColor: theme.colors.successDark,
    alignItems: 'center', justifyContent: 'center',
  },
  victoryTitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xxl,
    color: theme.colors.textOnPrimary,
    textAlign: 'center',
    marginTop: theme.spacing.lg,
  },
  victorySubtitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.textPrimary,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
  },
  victoryButton: {
    minHeight: 48, padding: theme.spacing.sm, alignItems: 'center', justifyContent: 'center',
    borderRadius: theme.borderRadius.md, backgroundColor: theme.colors.primary,
    borderBottomWidth: 4, borderBottomColor: theme.colors.primaryDark,
  },
  backToMap: {
    minHeight: 48, justifyContent: 'center',
  },
});
