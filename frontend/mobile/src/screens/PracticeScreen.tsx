/**
 * מסך התרגול האינטראקטיבי המרכזי (Interactive Practice Screen).
 * מנהל את לולאת התרגול המלאה (Core Practice Loop):
 * 1. שלב היכרות (INTRO): האזנה לחזן, צפייה בקו הגובה (Pitch Contour) ותרגול קולי במיקרופון (DTW).
 * 2. שלב זיהוי שמיעתי וויזואלי (CHOOSE_TROPE): בחירת שם הטעם הנכון לפי הצליל או הסימן.
 * 3. שלב השלמת רצף טעמים (COMPLETE_SEQUENCE): הבנת ההקשר התחבירי של שרשרת הטעמים בפסוק.
 */
import React, { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, I18nManager, Platform, StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import Animated, {
  FadeIn,
  SlideInLeft,
  SlideInRight,
  useReducedMotion,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AntiFrustrationAction } from '@taamim/shared-types';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { useAuth } from '../context/AuthContext';
import { useAdaptiveLearning } from '../hooks/useAdaptiveLearning';
import { TRANSITION_MS } from '../constants/motion';
import { PathIcon } from '../components/PathIcon';
import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { LiteConfetti } from '../components/ui/LiteConfetti';
import { TactileButton } from '../components/ui/TactileButton';
import { ExerciseLayout, ExerciseStatus } from '../components/exercise/ExerciseLayout';
import { TropeCard } from '../components/exercise/TropeCard';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { resolveFeedbackTier, VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { TropeContrastGame } from '../components/exercise/TropeContrastGame';
import { SequenceSlot } from '../components/exercise/SequenceSlot';
import { HebrewVerseText } from '../components/HebrewVerseText';
import { VERSE_EXAMPLES } from '../constants/verseExamples';
import { isMaarichGameCorrect, SampleContext, scheduleMaarichGames } from '../utils/maarichGames';
import { scheduleTropeContrast } from '../utils/tropeContrast';
import {
  buildSessionExercises,
  DEFAULT_EXERCISE_BANK,
  LESSON_KINDS,
  LessonKind,
} from '../utils/lessonBuilder';
import { API_ENDPOINTS } from '../config/api';
import { hapticSuccess } from '../utils/haptics';
import {
  collectUpcomingExerciseAudioUrls,
  fetchTaamimCatalogCached,
  getCachedTaamimCatalog,
  prefetchAudioUrls,
} from '../utils/audioPrefetcher';

interface TaamSoundRecord {
  id: string;
  audioUrl?: string;
  durationMs?: number;
  sampleContext?: SampleContext | null;
  pitchDataJson?: string | Record<string, any>;
}

interface TaamRecord {
  nameHebrew: string;
  descriptionHebrew?: string;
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
  const { adaptiveState, recordAttempt, getRetryGuidance } = useAdaptiveLearning();
  const { heading, body } = useLessonTypography();
  const reducedMotion = useReducedMotion();
  const [hearts, setHearts] = useState(user?.hearts ?? 5);
  const [referencePlaying, setReferencePlaying] = useState(false);
  const [voiceRetryAction, setVoiceRetryAction] = useState<AntiFrustrationAction | null>(null);

  const sessionExercises = useMemo(
    () => buildSessionExercises(DEFAULT_EXERCISE_BANK, unitId, lessonId, part, reviewTrope),
    [lessonId, unitId, part, reviewTrope],
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [selectedWords, setSelectedWords] = useState<number[]>([]);
  const [readingEvaluated, setReadingEvaluated] = useState(false);
  const [passedIntroId, setPassedIntroId] = useState<string | null>(null);
  const [selectedSign, setSelectedSign] = useState<string | null>(null);
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<ExerciseStatus>('idle');
  const [taamim, setTaamim] = useState<TaamRecord[] | null>(() =>
    getCachedTaamimCatalog<TaamRecord[]>(API_ENDPOINTS.taamim.list),
  );
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const usesMaarichGames = unitId === 1 && lessonId === 1 && part === 2 && !reviewTrope;
  const usesTropeContrast = unitId === 1 && lessonId === 1 && part === 3 && !reviewTrope;
  const introductoryCount = sessionExercises.filter((exercise) => exercise.kind === 'INTRO').length;
  const practiceSlots = sessionExercises.length - introductoryCount;
  const maarichGames = useMemo(() => {
    const maarich = taamim?.find((taam) => taam.nameHebrew === 'מאריך');
    return scheduleMaarichGames(usesMaarichGames ? maarich?.taamSamples ?? [] : [], practiceSlots);
  }, [taamim, usesMaarichGames, practiceSlots]);
  const contrastGames = useMemo(() => scheduleTropeContrast(
    (usesTropeContrast && taamim?.find((taam) => taam.nameHebrew === 'מאריך')?.taamSamples) || [],
    (usesTropeContrast && taamim?.find((taam) => taam.nameHebrew === 'טרחא')?.taamSamples) || [],
    practiceSlots,
    Math.random,
    adaptiveState.confusionMatrix,
  ), [adaptiveState.confusionMatrix, taamim, usesTropeContrast, practiceSlots]);

  const currentExercise = sessionExercises[currentIndex];
  const scheduledGame = maarichGames.get(currentIndex - introductoryCount);
  const contrastGame = contrastGames.get(currentIndex - introductoryCount);
  const hasSpecialGame = Boolean(scheduledGame || contrastGame);
  const readingGame = scheduledGame?.kind === 'read-word' ? scheduledGame : undefined;
  const maarichGame = scheduledGame?.kind === 'read-word' ? undefined : scheduledGame;
  const activeTaam = taamim?.find(
    (taam) => taam.nameHebrew.normalize('NFC') === currentExercise?.answer.normalize('NFC'),
  );
  const taamSound = activeTaam?.taamSound ?? undefined;
  const activeAudioUrl = currentExercise?.audioUrl ?? taamSound?.audioUrl;
  const example = currentExercise ? VERSE_EXAMPLES[currentExercise.answer] : undefined;
  const verseQuestion = !hasSpecialGame && currentExercise?.kind === 'COMPLETE_SEQUENCE' && example;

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
        const loaded = await fetchTaamimCatalogCached<TaamRecord[]>(
          API_ENDPOINTS.taamim.list,
          { forceRefresh: catalogAttempt > 0 },
        );
        if (isActive) {
          setTaamim(loaded);
          setCatalogFailed(false);
        }
      } catch (err) {
        console.warn('Failed to load taam sound:', API_ENDPOINTS.taamim.list, err);
        if (isActive) {
          setTaamim([]);
          setCatalogFailed(true);
        }
      }
    };

    void loadTaamSound();
    return () => {
      isActive = false;
    };
  }, [catalogAttempt]);

  useEffect(() => {
    const upcomingUrls = collectUpcomingExerciseAudioUrls({
      sessionExercises,
      currentIndex,
      introductoryCount,
      taamim,
      maarichGames,
      contrastGames,
      lookahead: 3,
    });
    if (upcomingUrls.length > 0) {
      prefetchAudioUrls(upcomingUrls);
    }
  }, [currentIndex, taamim, sessionExercises, introductoryCount, maarichGames, contrastGames]);

  useEffect(() => {
    setReferencePlaying(false);
    setVoiceRetryAction(null);
  }, [currentIndex]);

  const isCompleted = currentIndex >= sessionExercises.length;

  useEffect(() => {
    if (isCompleted && sessionExercises.length > 0) {
      hapticSuccess();
    }
  }, [isCompleted, sessionExercises.length]);

  // Victory screen
  if (isCompleted) {
    const victoryXp = sessionExercises.length * 10;
    return (
      <SafeAreaView style={styles.victoryScreen}>
        <LiteConfetti visible={sessionExercises.length > 0} />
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
          {sessionExercises.length > 0 && (
            <View style={styles.victoryXpBadge}>
              <PathIcon name="bolt" color={theme.colors.primaryDark} size={18} />
              <AnimatedCounter
                value={victoryXp}
                prefix="+"
                suffix=" XP"
                style={[styles.victoryXpText, heading]}
              />
            </View>
          )}
        </View>
        <TactileButton
          variant="primary"
          onPress={onNextPart ?? onBack}
          accessibilityLabel={onNextPart ? 'לחלק הבא' : reviewTrope ? 'חזרה לתרגול' : 'המשך במסלול'}
        >
          <Text style={[theme.presets.buttons.primary.text, heading]}>
            {onNextPart ? 'לחלק הבא' : reviewTrope ? 'חזרה לתרגול' : 'המשך במסלול'}
          </Text>
        </TactileButton>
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
  const introPassed = passedIntroId === currentExercise.id;
  const introBlocked = isIntro && (taamim === null || catalogFailed || (!!taamSound?.id && !introPassed));
  const isMatching = currentExercise.kind === 'MATCH_TROPES';
  const matchingNames = isMatching ? currentExercise.options.slice(0, 2) : [];
  const matchingSigns = [...matchingNames].sort((first, second) => first.localeCompare(second, 'he'));

  const handleSelectOption = (option: string) => {
    if (status === 'correct') return;
    setSelectedOption(option);
    setStatus('ready');
  };

  const handleAction = () => {
    if (readingGame) {
      if (readingEvaluated) advanceNext();
      return;
    }
    if (isIntro) {
      if (!introBlocked) advanceNext();
      return;
    }

    if (status === 'idle') {
      return;
    }

    if (status === 'ready') {
      const isCorrect = contrastGame
        ? selectedOption === contrastGame.correctId
        : maarichGame
        ? isMaarichGameCorrect(maarichGame, selectedWords)
        : isMatching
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
      setSelectedWords([]);
      setSelectedSign(null);
      setMatches({});
      setStatus('idle');
    }
  };

  const advanceNext = () => {
    setSelectedOption(null);
    setSelectedWords([]);
    setReadingEvaluated(false);
    setPassedIntroId(null);
    setSelectedSign(null);
    setMatches({});
    setStatus('idle');
    setCurrentIndex((i) => i + 1);
    if (currentIndex + 1 === sessionExercises.length) onFinished();
  };

  const getButtonLabel = () => {
    if (readingGame) return 'המשך';
    if (isIntro) return sessionExercises[currentIndex + 1]?.kind === 'INTRO' ? 'המשך' : 'המשך לזיהוי';
    if (status === 'correct') return 'המשך';
    if (status === 'wrong') return 'נסה שוב';
    return 'בדיקה';
  };

  const waitingForCatalog = taamim === null && (usesMaarichGames || usesTropeContrast || isIntro || currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL');
  const isButtonDisabled = readingGame ? !readingEvaluated
    : isIntro ? introBlocked : waitingForCatalog || status === 'idle';

  const selectMaarichWord = (index: number) => {
    if (!maarichGame || status === 'correct' || status === 'wrong') return;
    const next = maarichGame.kind === 'listen-word' ? [index]
      : selectedWords.includes(index) ? selectedWords.filter((wordIndex) => wordIndex !== index)
      : [...selectedWords, index];
    setSelectedWords(next);
    setStatus(next.length ? 'ready' : 'idle');
  };

  const exerciseEntering = reducedMotion
    ? undefined
    : Platform.OS === 'web'
    ? FadeIn.duration(TRANSITION_MS)
    : I18nManager.isRTL
    ? SlideInRight.duration(TRANSITION_MS)
    : SlideInLeft.duration(TRANSITION_MS);

  return (
    <ExerciseLayout
      onClose={onBack}
      progress={progress}
      hearts={hearts}
      title={title}
      subtitle={`יחידה ${unitId} · חלק ${part} מתוך ${partCount}`}
      category={LESSON_KINDS[lessonKind].label}
      scrollable={!isIntro}
      status={status}
      feedbackText={status === 'wrong'
        ? contrastGame
          ? `✕ שמעת ${contrastGame.target} בהקלטה ${contrastGame.clips[0].id === contrastGame.correctId ? 'א׳' : 'ב׳'}`
          : maarichGame
          ? '✕ נסה שוב'
          : verseQuestion
          ? `✕ הטעם מופיע במילה ${verseQuestion.words[verseQuestion.matches[0]]}`
          : isMatching ? '✕ בדקו את הסימנים ונסו להתאים שוב'
            : `✕ התשובה היא ${currentExercise.answer}${activeTaam?.descriptionHebrew ? ` · ${activeTaam.descriptionHebrew}` : ''}`
        : undefined}
      buttonLabel={getButtonLabel()}
      buttonDisabled={isButtonDisabled}
      onAction={handleAction}
    >
      <Animated.View
        key={currentExercise.id}
        entering={exerciseEntering}
        style={styles.exerciseStageWrapper}
      >
      {isIntro && (
        <View style={styles.introContainer}>
          <TropeCard
            name={currentExercise.answer}
            size="sm"
            status="selected"
            isHighlighted={referencePlaying}
            style={styles.introCard}
          />
          {waitingForCatalog ? (
            <ActivityIndicator color={theme.colors.primary} accessibilityLabel="טוען את התרגיל" />
          ) : catalogFailed ? (
            <TouchableOpacity accessibilityRole="button" style={theme.presets.buttons.primary.container} onPress={() => {
              setTaamim(null);
              setCatalogAttempt((attempt) => attempt + 1);
            }}>
              <Text style={theme.presets.buttons.primary.text}>טעינה מחדש של התרגיל</Text>
            </TouchableOpacity>
          ) : taamSound?.id ? (
            <>
              <Text style={[styles.helper, body]}>הקלט את הטעם כדי להמשיך</Text>
              <VoicePracticePanel
                key={currentExercise.id}
                compact
                userId={user?.id}
                referenceRecordingId={taamSound.id}
                referenceBeforePracticeUrl={taamSound.audioUrl}
                onReferencePlayingChange={setReferencePlaying}
                referencePoints={__DEV__ ? referencePoints : undefined}
                durationMs={referenceDurationMs}
                retryAction={voiceRetryAction}
                onAttemptStarted={() => {
                  setPassedIntroId(null);
                  setVoiceRetryAction(null);
                }}
                onEvaluated={(result) => {
                  const updated = recordAttempt({
                    tropeId: currentExercise.answer,
                    gameType: 'guided_chant',
                    isCorrect: result.isPassed === true,
                    feedbackTier: resolveFeedbackTier(result),
                    primaryIssue: result.primaryIssue,
                    responseTimeMs: result.responseTimeMs,
                    accuracyScore: result.accuracyScore,
                  });
                  setVoiceRetryAction(
                    result.isPassed
                      ? null
                      : getRetryGuidance(currentExercise.answer, result.primaryIssue, false, updated),
                  );
                  setPassedIntroId(result.isPassed === true ? currentExercise.id : null);
                  if (user && result.xpEarned) syncUserStats({ totalXp: user.totalXp + result.xpEarned });
                }}
              />
            </>
          ) : <Text style={[styles.helper, body]}>הכר את סימן הטעם</Text>}
        </View>
      )}

      {contrastGame && (
        <TropeContrastGame
          key={currentExercise.id}
          round={contrastGame}
          selected={selectedOption}
          status={status}
          onSelect={handleSelectOption}
          onRoundOutcome={(outcome) => {
            recordAttempt({
              tropeId: outcome.targetTropeId,
              chosenTropeId: outcome.chosenTropeId,
              gameType: 'trope_contrast',
              isCorrect: outcome.isCorrect,
              responseTimeMs: outcome.responseTimeMs,
              optionCount: 2,
            });
          }}
        />
      )}

      {readingGame && (
        <View style={styles.promptWrapper}>
          <Text style={[styles.promptText, heading]}>קרא את המילה לפי הטעם</Text>
          <HebrewVerseText fontSize={42}>{readingGame.target}</HebrewVerseText>
          <Text style={[styles.helper, body]}>{readingGame.source}</Text>
          <VoicePracticePanel
            key={readingGame.referenceId}
            userId={user?.id}
            referenceRecordingId={readingGame.referenceId}
            exampleAfterEvaluationUrl={readingGame.audioUrl}
            retryAction={voiceRetryAction}
            onAttemptStarted={() => {
              setReadingEvaluated(false);
              setVoiceRetryAction(null);
            }}
            onEvaluated={(result) => {
              const targetTrope = currentExercise.answer;
              const updated = recordAttempt({
                tropeId: targetTrope,
                gameType: 'guided_chant',
                isCorrect: result.isPassed === true,
                feedbackTier: resolveFeedbackTier(result),
                primaryIssue: result.primaryIssue,
                responseTimeMs: result.responseTimeMs,
                accuracyScore: result.accuracyScore,
              });
              setVoiceRetryAction(
                result.isPassed
                  ? null
                  : getRetryGuidance(targetTrope, result.primaryIssue, false, updated),
              );
              setReadingEvaluated(true);
              if (user && result.xpEarned) syncUserStats({ totalXp: user.totalXp + result.xpEarned });
            }}
          />
        </View>
      )}

      {maarichGame && (
        <View style={styles.promptWrapper}>
          <Text style={[styles.promptText, heading]}>
            {maarichGame.kind === 'listen-word' ? 'איזו מילה שמעת?' : 'סמן את כל המילים עם מאריך'}
          </Text>
          {maarichGame.kind === 'listen-word' && (
            <AudioPlayerButton key={maarichGame.audioUrl} audioUrl={maarichGame.audioUrl} />
          )}
          {maarichGame.kind === 'find-all' && (
            <Text style={[styles.helper, body]} accessibilityLiveRegion="polite">
              {selectedWords.length} מתוך {maarichGame.matches.length} מילים סומנו
            </Text>
          )}
          <View style={[styles.verseWords, styles.gameWords]}>
            {maarichGame.words.map((word, index) => (
              <TouchableOpacity
                key={index}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedWords.includes(index) }}
                disabled={status === 'correct' || status === 'wrong'}
                onPress={() => selectMaarichWord(index)}
                style={[styles.verseWord, selectedWords.includes(index) && styles.verseWordSelected]}
              >
                <HebrewVerseText>{word}</HebrewVerseText>
              </TouchableOpacity>
            ))}
          </View>
          {status === 'correct' && (
            <>
              <HebrewVerseText>{maarichGame.target}</HebrewVerseText>
              <Text style={[styles.helper, body]}>{maarichGame.source}</Text>
              {maarichGame.kind === 'find-all' && <AudioPlayerButton audioUrl={maarichGame.audioUrl} />}
            </>
          )}
        </View>
      )}

      {!isIntro && waitingForCatalog && (
        <View style={styles.promptWrapper}>
          <Text style={styles.promptText}>טוען הקלטות</Text>
          <ActivityIndicator color={theme.colors.primary} accessibilityLabel="טוען הקלטה" />
        </View>
      )}

      {/* 2. CHOOSE_TROPE Stage */}
      {!hasSpecialGame && !waitingForCatalog && (currentExercise.kind === 'CHOOSE_TROPE' ||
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
      {!hasSpecialGame && currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL' && activeAudioUrl && (
        <View style={styles.chooseContainer}>
          <View style={styles.promptWrapper}>
            <Text style={styles.promptText}>איזה סימן מתאים לטעם ששמעת?</Text>
            <AudioPlayerButton key={activeAudioUrl} audioUrl={activeAudioUrl} />
            <Text style={styles.helper}>אפשר להאזין שוב</Text>
          </View>

          <View style={styles.optionsGrid}>
            {currentExercise.options.map((option, index) => {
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
                  accessibilityLabel={`סימן ${index + 1}`}
                  size="md"
                  displayMode="symbolOnly"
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
      {isMatching && !hasSpecialGame && !waitingForCatalog && (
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
      {!hasSpecialGame && currentExercise.kind === 'COMPLETE_SEQUENCE' && !verseQuestion && (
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
      </Animated.View>
    </ExerciseLayout>
  );
};

const fontRegular = theme.typography.fonts.regular;

const styles = StyleSheet.create({
  exerciseStageWrapper: {
    width: '100%',
    alignItems: 'center',
  },
  introContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    gap: theme.spacing.sm,
  },
  introCard: {
    width: '100%',
  },
  helper: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.sm + 1,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: theme.spacing.xs,
    writingDirection: 'rtl',
  },
  chooseContainer: {
    width: '100%',
    alignItems: 'center',
  },
  promptWrapper: {
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surface,
    gap: theme.spacing.sm,
    ...theme.shadows.sm,
  },
  promptText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: theme.colors.textOnPrimary,
    marginBottom: theme.spacing.xs,
    textAlign: 'center',
    writingDirection: 'rtl',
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
    justifyContent: 'center', alignSelf: 'stretch', gap: theme.spacing.sm,
  },
  gameWords: { marginTop: theme.spacing.sm, marginBottom: theme.spacing.sm },
  verseWord: {
    minHeight: 52, minWidth: 56, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.md, borderWidth: 1.5, borderBottomWidth: 3,
    borderColor: theme.colors.borderSubtle, borderBottomColor: theme.colors.borderDark,
    backgroundColor: theme.colors.surface,
  },
  verseWordSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  sequencePrompt: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: theme.colors.textOnPrimary,
    marginBottom: theme.spacing.lg,
    textAlign: 'center',
    writingDirection: 'rtl',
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
    backgroundColor: theme.colors.background,
    justifyContent: 'space-between',
    padding: theme.spacing.lg,
  },
  victoryContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  victoryMark: {
    width: 88, height: 88, borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.successLight, borderWidth: 2, borderBottomWidth: 4, borderColor: theme.colors.successDark,
    alignItems: 'center', justifyContent: 'center',
    ...theme.shadows.successGlow,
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
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
  },
  victoryXpBadge: {
    marginTop: theme.spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primarySoft,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.pill,
  },
  victoryXpText: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.lg,
    color: theme.colors.primaryDark,
    fontWeight: '700',
  },
  victoryButton: {
    minHeight: 52, padding: theme.spacing.sm, alignItems: 'center', justifyContent: 'center',
    borderRadius: theme.borderRadius.md + 2, backgroundColor: theme.colors.primary,
    borderBottomWidth: 4, borderBottomColor: theme.colors.primaryDark,
  },
  backToMap: {
    minHeight: 48, justifyContent: 'center', alignItems: 'center',
  },
});
