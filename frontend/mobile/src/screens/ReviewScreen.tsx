import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PathIcon } from '../components/PathIcon';
import { TropeCard } from '../components/exercise/TropeCard';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { CURRICULUM_UNITS } from '../utils/lessonBuilder';
import { PracticeScreen } from './PracticeScreen';

export const ReviewScreen: React.FC<{ onMap: () => void; onLessonVisibilityChange: (active: boolean) => void }> = ({
  onMap, onLessonVisibilityChange,
}) => {
  const { completedLessonKeys, completedParts } = useAuth();
  const { heading, body } = useLessonTypography();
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
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, heading]}>חזרה מהירה</Text>
        <Text style={[styles.subtitle, body]}>טעמים שלמדת ותוכל לרענן בכל רגע</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {available.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconBadge}>
              <PathIcon name="review" color={theme.colors.primaryDark} size={28} />
            </View>
            <Text style={[styles.emptyTitle, heading]}>עדיין אין טעמים לחזרה</Text>
            <Text style={[styles.emptyBody, body]}>אחרי השיעור הראשון יופיעו כאן טעמים לתרגול</Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onMap}
              style={[theme.presets.buttons.primary.container, styles.ctaButton]}
              activeOpacity={0.85}
            >
              <Text style={[theme.presets.buttons.primary.text, heading]}>למסלול</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => startReview(available[0])}
              style={[theme.presets.buttons.primary.container, styles.ctaButton]}
              activeOpacity={0.85}
            >
              <Text style={[theme.presets.buttons.primary.text, heading]}>התחל חזרה</Text>
            </TouchableOpacity>
            <View style={styles.cards}>
              {available.map((item) => (
                <TropeCard key={item.name} name={item.name} onPress={() => startReview(item)} />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
    gap: 2,
  },
  title: { ...theme.presets.text.title, fontSize: theme.typography.sizes.xl, color: theme.colors.textOnPrimary },
  subtitle: { ...theme.presets.text.caption, color: theme.colors.textSecondary },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: theme.spacing.md,
    marginTop: theme.spacing.md,
    ...theme.shadows.sm,
  },
  emptyIconBadge: {
    width: 64,
    height: 64,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: theme.typography.sizes.lg, color: theme.colors.textOnPrimary, textAlign: 'center' },
  emptyBody: { fontSize: theme.typography.sizes.md, color: theme.colors.textSecondary, textAlign: 'center' },
  ctaButton: { width: '100%' },
  cards: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: theme.spacing.md, justifyContent: 'center' },
});
