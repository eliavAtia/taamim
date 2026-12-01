/**
 * מסך התרגול האינטראקטיבי המרכזי (Interactive Practice Screen).
 * מנהל את לולאת התרגול המלאה (Core Practice Loop):
 * 1. שלב היכרות (INTRO): האזנה לחזן, צפייה בקו הגובה (Pitch Contour) ותרגול קולי במיקרופון (DTW).
 * 2. שלב זיהוי שמיעתי וויזואלי (CHOOSE_TROPE): בחירת שם הטעם הנכון לפי הצליל או הסימן.
 * 3. שלב השלמת רצף טעמים (COMPLETE_SEQUENCE): הבנת ההקשר התחבירי של שרשרת הטעמים בפסוק.
 */
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { StyleSheet, Text, View, SafeAreaView, TouchableOpacity } from 'react-native';
import { theme } from '../theme';
import { useAuth } from '../context/AuthContext';
import { ExerciseLayout, ExerciseStatus } from '../components/exercise/ExerciseLayout';
import { TropeCard } from '../components/exercise/TropeCard';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { SequenceSlot } from '../components/exercise/SequenceSlot';
import {
  buildSessionExercises,
  DEFAULT_EXERCISE_BANK,
} from '../utils/lessonBuilder';
import { API_ENDPOINTS } from '../config/api';

interface TaamSoundRecord {
  id: string;
  audioUrl?: string;
  durationMs?: number;
  pitchDataJson?: string | Record<string, any>;
}

interface TaamRecord {
  nameHebrew: string;
  wordImageUrl?: string | null;
  symbolImageUrl?: string | null;
  taamSound?: TaamSoundRecord | null;
}

interface PracticeScreenProps {
  title: string;       // כותרת השיעור המוצגת למעלה
  unitId?: number;     // מספר יחידה (ברירת מחדל: 1)
  lessonId?: number;   // מספר שיעור (ברירת מחדל: 1)
  onBack: () => void;  // חזרה למפת השיעורים
}

export const PracticeScreen: React.FC<PracticeScreenProps> = ({
  title,
  unitId = 1,
  lessonId = 1,
  onBack,
}) => {
  const { user, deductHeart, completeLesson, syncUserStats } = useAuth();
  const [hearts, setHearts] = useState(user?.hearts ?? 5);

  const sessionExercises = useMemo(() => {
    const list = buildSessionExercises(DEFAULT_EXERCISE_BANK, unitId, lessonId);
    return list.length > 0
      ? list
      : buildSessionExercises(DEFAULT_EXERCISE_BANK, 1, 1);
  }, [lessonId, unitId]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [status, setStatus] = useState<ExerciseStatus>('idle');
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [activeTaam, setActiveTaam] = useState<TaamRecord | undefined>();
  const hasSyncedCompletionRef = useRef(false);

  const currentExercise = sessionExercises[currentIndex];
  const taamSound = activeTaam?.taamSound ?? undefined;
  const activeAudioUrl = currentExercise?.audioUrl ?? taamSound?.audioUrl;

  useEffect(() => {
    if (typeof user?.hearts === 'number') {
      setHearts(user.hearts);
    }
  }, [user?.hearts]);

  useEffect(() => {
    hasSyncedCompletionRef.current = false;
  }, [unitId, lessonId]);

  useEffect(() => {
    if (currentIndex >= sessionExercises.length && !hasSyncedCompletionRef.current) {
      hasSyncedCompletionRef.current = true;
      void completeLesson(unitId, lessonId, 20);
    }
  }, [completeLesson, currentIndex, lessonId, sessionExercises.length, unitId]);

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
      if (!currentExercise?.answer) {
        setActiveTaam(undefined);
        return;
      }

      try {
        const response = await fetch(API_ENDPOINTS.taamim.list);
        if (!response.ok) throw new Error('Failed to load taamim');

        const taamim: TaamRecord[] = await response.json();
        const taam = taamim.find(
          (item) => item.nameHebrew.normalize('NFC') === currentExercise.answer.normalize('NFC'),
        );

        if (isActive) setActiveTaam(taam);
      } catch (err) {
        console.warn('Failed to load taam sound:', API_ENDPOINTS.taamim.list, err);
        if (isActive) setActiveTaam(undefined);
      }
    };

    void loadTaamSound();
    return () => {
      isActive = false;
    };
  }, [currentExercise?.answer]);

  // Victory screen
  if (currentIndex >= sessionExercises.length) {
    return (
      <SafeAreaView style={styles.victoryScreen}>
        <View style={styles.victoryContent}>
          <Text style={styles.victoryEmoji}>🎉</Text>
          <Text style={styles.victoryTitle}>סיימת את השיעור!</Text>
          <Text style={styles.victorySubtitle}>{title} • +20 XP</Text>
        </View>
        <TouchableOpacity
          style={[theme.presets.buttons.primary.container, styles.victoryButton]}
          onPress={onBack}
          activeOpacity={0.85}
        >
          <Text style={[theme.presets.buttons.primary.text, styles.victoryButtonText]}>חזרה למפה</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const progress = (currentIndex + 1) / sessionExercises.length;
  const isIntro = currentExercise.kind === 'INTRO';

  const handleSelectOption = (option: string) => {
    if (status === 'correct') return;
    setSelectedOption(option);
    setStatus('ready');
  };

  const handlePlayAudio = () => {
    setIsPlayingAudio(true);
    setTimeout(() => {
      setIsPlayingAudio(false);
    }, 1400);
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
      const isCorrect = selectedOption === currentExercise.answer;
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
      setStatus('idle');
    }
  };

  const advanceNext = () => {
    setSelectedOption(null);
    setStatus('idle');
    setIsPlayingAudio(false);
    setCurrentIndex((i) => i + 1);
  };

  const getButtonLabel = () => {
    if (isIntro) return 'המשך';
    if (status === 'correct') return 'המשך';
    if (status === 'wrong') return 'נסה שוב';
    return 'בדוק';
  };

  const isButtonDisabled = !isIntro && status === 'idle';

  return (
    <ExerciseLayout
      onClose={onBack}
      progress={progress}
      hearts={hearts}
      instruction={currentExercise.instruction}
      status={status}
      buttonLabel={getButtonLabel()}
      buttonDisabled={isButtonDisabled}
      onAction={handleAction}
    >
      {/* 1. INTRO Stage */}
      {isIntro && (
        <View style={styles.introContainer}>
          <TropeCard
            name={currentExercise.answer}
            wordImageUrl={currentExercise.wordImageUrl ?? activeTaam?.wordImageUrl ?? undefined}
            size="lg"
            status="selected"
            style={styles.introCard}
          />
          <View style={styles.audioWrapper}>
            <AudioPlayerButton
              audioUrl={activeAudioUrl}
              isPlaying={isPlayingAudio}
              onPress={handlePlayAudio}
            />
          </View>
          <VoicePracticePanel
            userId={user?.id}
            referenceRecordingId={taamSound?.id}
            referencePoints={referencePoints}
            durationMs={referenceDurationMs}
            onEvaluated={(evalResult) => {
              if (user && evalResult.xpEarned) {
                syncUserStats({ totalXp: user.totalXp + evalResult.xpEarned });
              }
            }}
          />
          <Text style={styles.introHelperText}>הקשב היטב למנגינת הטעם</Text>
        </View>
      )}

      {/* 2. CHOOSE_TROPE Stage */}
      {currentExercise.kind === 'CHOOSE_TROPE' && (
        <View style={styles.chooseContainer}>
          <View style={styles.promptWrapper}>
            <Text style={styles.promptText}>
              {currentExercise.prompt ?? 'איזה טעם זה?'}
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
      {currentExercise.kind === 'LISTEN_CHOOSE_SYMBOL' && (
        <View style={styles.chooseContainer}>
          <View style={styles.promptWrapper}>
            <Text style={styles.promptText}>
              {currentExercise.prompt ?? 'איזה סימן טעם שמעת?'}
            </Text>
            <AudioPlayerButton
              audioUrl={activeAudioUrl}
              isPlaying={isPlayingAudio}
              onPress={handlePlayAudio}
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
      {currentExercise.kind === 'COMPLETE_SEQUENCE' && (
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
    paddingVertical: theme.spacing.lg,
  },
  introCard: {
    marginBottom: theme.spacing.xl,
  },
  audioWrapper: {
    marginVertical: theme.spacing.md,
  },
  introHelperText: {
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
    backgroundColor: theme.colors.primary,
    justifyContent: 'space-between',
    padding: theme.spacing.lg,
  },
  victoryContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  victoryEmoji: {
    fontSize: 96,
  },
  victoryTitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.xxl,
    color: theme.colors.textInverse,
    textAlign: 'center',
    marginTop: theme.spacing.lg,
  },
  victorySubtitle: {
    fontFamily: fontRegular,
    fontSize: theme.typography.sizes.md,
    color: theme.colors.primaryLight,
    textAlign: 'center',
    marginTop: theme.spacing.sm,
  },
  victoryButton: {
    backgroundColor: theme.colors.surface,
    marginBottom: theme.spacing.lg,
  },
  victoryButtonText: {
    color: theme.colors.primary,
  },
});
