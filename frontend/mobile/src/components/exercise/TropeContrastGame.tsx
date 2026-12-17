import React, { useEffect, useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../../theme';
import { useLessonTypography } from '../../theme/useLessonTypography';
import { getTropeAssets } from '../../constants/tropeAssets';
import { prefetchAudioUrls } from '../../utils/audioPrefetcher';
import { getTropeSign } from '../../utils/lessonBuilder';
import type { ContrastRound } from '../../utils/tropeContrast';
import { HebrewVerseText } from '../HebrewVerseText';
import { AudioPlayerButton } from './AudioPlayerButton';
import type { ExerciseStatus } from './ExerciseLayout';

const labels = ['א׳', 'ב׳'];

interface Props {
  round: ContrastRound;
  selected: string | null;
  status: ExerciseStatus;
  onSelect: (id: string) => void;
}

export function TropeContrastGame({ round, selected, status, onSelect }: Props) {
  const { heading, body } = useLessonTypography();
  const playbackGroup = useRef<{ stopCurrent?: () => void }>({});
  const showAnswer = status === 'correct' || status === 'wrong';

  useEffect(() => {
    prefetchAudioUrls(round.clips.map((clip) => clip.audioUrl));
  }, [round]);

  return (
    <View style={styles.game}>
      <Text accessibilityRole="header" style={[styles.title, heading]}>באיזו הקלטה שמעת {round.target}?</Text>
      {round.clips.map((clip, index) => {
        const isSelected = selected === clip.id;
        const isCorrect = clip.id === round.correctId;
        return (
          <View key={clip.id} style={[
            styles.card, isSelected && styles.selected,
            showAnswer && isCorrect && styles.correct,
            showAnswer && isSelected && !isCorrect && styles.wrong,
          ]}>
            <View style={styles.controls}>
              <AudioPlayerButton audioUrl={clip.audioUrl} label={`השמע ${labels[index]}`} playbackGroup={playbackGroup.current} />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected, disabled: showAnswer }}
                disabled={showAnswer}
                onPress={() => onSelect(clip.id)}
                style={styles.option}
              >
                <Text style={[styles.optionText, body]}>{isSelected ? `נבחרה ${labels[index]}` : `בחר ${labels[index]}`}</Text>
              </Pressable>
            </View>
            {showAnswer && (() => {
              const clipSymbol = getTropeAssets(clip.trope)?.symbol;
              const fallbackSign = getTropeSign(clip.trope) || '\u25CC\u05A5';
              return (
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
              );
            })()}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  game: { width: '100%', gap: theme.spacing.md },
  title: { ...theme.presets.text.title, textAlign: 'center' },
  card: {
    padding: theme.spacing.sm, gap: theme.spacing.sm, borderWidth: 1,
    borderRadius: theme.borderRadius.md, borderCurve: 'continuous',
    backgroundColor: theme.colors.surface, borderColor: theme.colors.border,
  },
  selected: { backgroundColor: theme.colors.primaryLight, borderColor: theme.colors.primary },
  correct: { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successDark },
  wrong: { backgroundColor: theme.colors.errorLight, borderColor: theme.colors.errorDark },
  controls: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.spacing.sm },
  option: { minHeight: 48, justifyContent: 'center', paddingHorizontal: theme.spacing.md },
  optionText: { ...theme.presets.text.body },
  answer: { alignItems: 'center', gap: theme.spacing.xs },
  tropeBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  tropeSymbol: { width: 24, height: 20 },
  tropeSign: { fontSize: 18, color: theme.colors.primaryDark },
});
