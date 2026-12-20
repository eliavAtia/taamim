import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import {
  CARD_SPRING,
  PRESS_SCALE_DEFAULT,
  PRESS_SPRING,
  createGentleShakeSequence,
} from '../../constants/motion';
import { getTropeAssets } from '../../constants/tropeAssets';
import { prefetchAudioUrls } from '../../utils/audioPrefetcher';
import { hapticSelect } from '../../utils/haptics';
import { getTropeSign } from '../../utils/lessonBuilder';
import type { ContrastClip, ContrastRound } from '../../utils/tropeContrast';
import { HebrewVerseText } from '../HebrewVerseText';
import { AudioPlayerButton } from './AudioPlayerButton';
import type { ExerciseStatus } from './ExerciseLayout';

const labels = ['א׳', 'ב׳'];

interface Props {
  round: ContrastRound;
  selected: string | null;
  status: ExerciseStatus;
  onSelect: (id: string) => void;
  onRoundOutcome?: (outcome: {
    targetTropeId: string;
    chosenTropeId: string;
    isCorrect: boolean;
    responseTimeMs: number;
  }) => void;
}

interface ContrastClipCardProps {
  clip: ContrastClip;
  label: string;
  isSelected: boolean;
  isCorrect: boolean;
  isPlaying: boolean;
  showAnswer: boolean;
  onPlayingChange: (playing: boolean) => void;
  onSelect: () => void;
}

const ContrastClipCard: React.FC<ContrastClipCardProps> = React.memo(({
  clip,
  label,
  isSelected,
  isCorrect,
  isPlaying,
  showAnswer,
  onPlayingChange,
  onSelect,
}) => {
  const { body } = useLessonTypography();
  const reducedMotion = useReducedMotion();
  const cardScale = useSharedValue(1);
  const shakeX = useSharedValue(0);
  const optScale = useSharedValue(1);
  const prevShowAnswerRef = useRef(showAnswer);

  useEffect(() => {
    if (reducedMotion) {
      cardScale.value = 1;
      shakeX.value = 0;
      return;
    }

    if (showAnswer && !prevShowAnswerRef.current) {
      if (isCorrect) {
        cardScale.value = withSequence(
          withSpring(1.03, CARD_SPRING),
          withSpring(1, CARD_SPRING),
        );
      } else if (isSelected && !isCorrect) {
        shakeX.value = createGentleShakeSequence(reducedMotion);
      }
    } else if (!showAnswer) {
      cardScale.value = withSpring(isPlaying ? 1.02 : 1, CARD_SPRING);
    }

    prevShowAnswerRef.current = showAnswer;
  }, [cardScale, isCorrect, isPlaying, isSelected, reducedMotion, shakeX, showAnswer]);

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }, { scale: cardScale.value }],
  }));

  const optAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: optScale.value }],
  }));

  const clipSymbol = showAnswer ? getTropeAssets(clip.trope)?.symbol : undefined;
  const fallbackSign = showAnswer ? getTropeSign(clip.trope) || '\u25CC\u05A5' : '';

  return (
    <Animated.View
      style={[
        styles.card,
        isPlaying && !showAnswer && styles.cardPlaying,
        isSelected && styles.selected,
        showAnswer && isCorrect && styles.correct,
        showAnswer && isSelected && !isCorrect && styles.wrong,
        cardAnimatedStyle,
      ]}
    >
      <View style={styles.controls}>
        <AudioPlayerButton
          audioUrl={clip.audioUrl}
          onPlayingChange={onPlayingChange}
          label={`השמע ${label}`}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: isSelected, disabled: showAnswer }}
          disabled={showAnswer}
          onPressIn={() => {
            if (showAnswer) return;
            hapticSelect();
            if (!reducedMotion) {
              optScale.value = withSpring(PRESS_SCALE_DEFAULT, PRESS_SPRING);
            }
          }}
          onPressOut={() => {
            if (!reducedMotion) {
              optScale.value = withSpring(1, PRESS_SPRING);
            }
          }}
          onPress={onSelect}
        >
          <Animated.View style={[styles.option, isSelected && styles.optionSelected, optAnimatedStyle]}>
            <Text style={[styles.optionText, body, isSelected && styles.optionTextSelected]}>
              {isSelected ? `נבחרה ${label}` : `בחר ${label}`}
            </Text>
          </Animated.View>
        </Pressable>
      </View>
      {showAnswer && (
        <View style={styles.answer}>
          <HebrewVerseText>{clip.word}</HebrewVerseText>
          <View style={styles.tropeBadge}>
            {clipSymbol ? (
              <Image
                testID="contrast-clip-symbol"
                source={clipSymbol}
                style={styles.tropeSymbol}
                resizeMode="contain"
              />
            ) : (
              <Text style={styles.tropeSign}>{fallbackSign}</Text>
            )}
            <Text style={[styles.optionText, body]}>{clip.trope}</Text>
          </View>
        </View>
      )}
    </Animated.View>
  );
});

export function TropeContrastGame({ round, selected, status, onSelect, onRoundOutcome }: Props) {
  const { heading } = useLessonTypography();
  const playbackGroup = useRef<{ stopCurrent?: () => void }>({});
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const roundStartRef = useRef<number>(Date.now());
  const reportedRef = useRef<boolean>(false);
  const showAnswer = status === 'correct' || status === 'wrong';

  useEffect(() => {
    setPlayingClipId(null);
    roundStartRef.current = Date.now();
    reportedRef.current = false;
    prefetchAudioUrls(round.clips.map((clip) => clip.audioUrl));
  }, [round]);

  useEffect(() => {
    if (!showAnswer || reportedRef.current || !onRoundOutcome) {
      if (!showAnswer) reportedRef.current = false;
      return;
    }
    reportedRef.current = true;
    const chosenClip = round.clips.find((clip) => clip.id === selected);
    const otherClip = round.clips.find((clip) => clip.trope !== round.target);
    onRoundOutcome({
      targetTropeId: round.target,
      chosenTropeId: chosenClip?.trope ?? otherClip?.trope ?? round.target,
      isCorrect: status === 'correct',
      responseTimeMs: Math.max(100, Date.now() - roundStartRef.current),
    });
  }, [onRoundOutcome, round, selected, showAnswer, status]);

  return (
    <View style={styles.game}>
      <Text accessibilityRole="header" style={[styles.title, heading]}>באיזו הקלטה שמעת {round.target}?</Text>
      {round.clips.map((clip, index) => (
        <ContrastClipCard
          key={clip.id}
          clip={{
            ...clip,
          }}
          label={labels[index]}
          isSelected={selected === clip.id}
          isCorrect={clip.id === round.correctId}
          isPlaying={playingClipId === clip.id}
          showAnswer={showAnswer}
          onPlayingChange={(playing) => {
            if (playing) {
              if (playingClipId && playingClipId !== clip.id) {
                playbackGroup.current.stopCurrent?.();
              }
              setPlayingClipId(clip.id);
            } else {
              setPlayingClipId((prev) => (prev === clip.id ? null : prev));
            }
          }}
          onSelect={() => onSelect(clip.id)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  game: { width: '100%', gap: theme.spacing.md },
  title: { ...theme.presets.text.title, textAlign: 'center', color: theme.colors.textOnPrimary },
  card: {
    padding: theme.spacing.md,
    gap: theme.spacing.md,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderRadius: theme.borderRadius.card,
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderBottomColor: theme.colors.borderDark,
    ...theme.shadows.sm,
  },
  cardPlaying: {
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  selected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  correct: {
    backgroundColor: theme.colors.successLight,
    borderColor: theme.colors.success,
    borderBottomColor: theme.colors.successDark,
  },
  wrong: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
  },
  controls: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.spacing.sm },
  option: {
    minHeight: 48,
    minWidth: 104,
    justifyContent: 'center',
    alignItems: 'center',
    paddingStart: theme.spacing.md,
    paddingEnd: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.background,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: theme.colors.borderSubtle,
    borderBottomColor: theme.colors.borderDark,
  },
  optionSelected: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  optionText: { ...theme.presets.text.body, fontWeight: '600' },
  optionTextSelected: { color: theme.colors.primaryDark },
  answer: {
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingTop: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderSubtle,
  },
  tropeBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
    paddingStart: theme.spacing.md,
    paddingEnd: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  tropeSymbol: { width: 24, height: 20 },
  tropeSign: { fontSize: 18, color: theme.colors.primaryDark },
});
