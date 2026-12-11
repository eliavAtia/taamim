import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { TropeCard } from '../components/exercise/TropeCard';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { CURRICULUM_UNITS } from '../utils/lessonBuilder';
import { PracticeScreen } from './PracticeScreen';

export const ReviewScreen: React.FC<{ onMap: () => void; onLessonVisibilityChange: (active: boolean) => void }> = ({
  onMap, onLessonVisibilityChange,
}) => {
  const { completedLessonKeys, completedParts } = useAuth();
  const [active, setActive] = useState<{ name: string; unitId: number } | null>(null);
  const startReview = (item: { name: string; unitId: number }) => {
    setActive(item);
    onLessonVisibilityChange(true);
  };
  const seen = new Set<string>();
  const available = CURRICULUM_UNITS.flatMap((unit) => unit.lessons.flatMap((lesson) => {
    const key = `${unit.id}-${lesson.id}`;
    if (!completedLessonKeys.includes(key) && !completedParts[key]) return [];
    return lesson.focus.flatMap((name) => {
      if (seen.has(name)) return [];
      seen.add(name);
      return [{ name, unitId: unit.id }];
    });
  }));

  if (active) {
    const lesson = CURRICULUM_UNITS.find((unit) => unit.id === active.unitId)?.lessons.find(
      (item) => item.kind === 'review' && item.focus.includes(active.name),
    );
    if (lesson) {
      return <PracticeScreen
        title={`חזרה על ${active.name}`}
        unitId={active.unitId}
        lessonId={lesson.id}
        lessonKind="review"
        part={1}
        partCount={1}
        reviewTrope={active.name}
        onBack={() => { setActive(null); onLessonVisibilityChange(false); }}
        onFinished={() => {}}
      />;
    }
  }

  return (
    <ScrollView style={theme.presets.backgrounds.authScreen} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={theme.presets.text.title}>חזרה</Text>
      {available.length === 0 ? (
        <>
          <Text style={theme.presets.text.body}>אחרי השיעור הראשון יופיעו כאן טעמים לתרגול</Text>
          <TouchableOpacity accessibilityRole="button" onPress={onMap} style={theme.presets.buttons.primary.container}>
            <Text style={theme.presets.buttons.primary.text}>למסלול</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <TouchableOpacity accessibilityRole="button" onPress={() => startReview(available[0])} style={theme.presets.buttons.primary.container}>
            <Text style={theme.presets.buttons.primary.text}>התחל חזרה</Text>
          </TouchableOpacity>
          <View style={styles.cards}>
            {available.map((item) => (
              <TropeCard key={item.name} name={item.name} onPress={() => startReview(item)} />
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  cards: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: theme.spacing.md },
});
