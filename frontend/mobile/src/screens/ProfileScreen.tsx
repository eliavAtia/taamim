import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View, SafeAreaView, TouchableOpacity } from 'react-native';
import { theme } from '../theme';
import { useAuth } from '../context/AuthContext';
import { AudioCalibrationScreen } from './AudioCalibrationScreen';

type ProfilePage = 'profile' | 'stats' | 'achievements' | 'settings' | 'audio';

const ACHIEVEMENTS = [
  { icon: '★', name: 'צעדים ראשונים', goal: 1 },
  { icon: '◆', name: 'חמישה שיעורים', goal: 5 },
  { icon: '✦', name: 'עשרה שיעורים', goal: 10 },
];

export const ProfileScreen: React.FC<{ initialPage?: ProfilePage }> = ({ initialPage = 'profile' }) => {
  const { user, logout, completedLessonKeys } = useAuth();
  const [page, setPage] = useState<ProfilePage>(initialPage);
  const initial = (user?.displayName ?? '?').charAt(0);

  const action = (label: string, onPress: () => void) => (
    <TouchableOpacity accessibilityRole="button" style={styles.action} onPress={onPress}>
      <Text style={theme.presets.text.body}>{label}</Text>
    </TouchableOpacity>
  );
  const stats = (
    <View style={styles.statsRow}>
      <View style={[theme.presets.cards.statsCard, styles.stat]}>
        <Text style={styles.statValue}>{user?.streak ?? 0}</Text>
        <Text style={styles.statLabel}>רצף ימים</Text>
      </View>
      <View style={[theme.presets.cards.statsCard, styles.stat]}>
        <Text style={styles.statValue}>{user?.totalXp ?? 0}</Text>
        <Text style={styles.statLabel}>נקודות XP</Text>
      </View>
    </View>
  );
  if (page === 'audio') return <AudioCalibrationScreen onBack={() => setPage('settings')} />;
  if (page !== 'profile') {
    const title = page === 'stats' ? 'רצף למידה ו־XP' : page === 'achievements' ? 'הישגים' : 'הגדרות';
    return (
      <ScrollView style={theme.presets.backgrounds.authScreen} contentContainerStyle={styles.detailContent}>
        <Text accessibilityRole="header" style={theme.presets.text.title}>{title}</Text>
        {page === 'stats' && stats}
        {page === 'achievements' && ACHIEVEMENTS.map(({ icon, name, goal }) => {
          const count = Math.min(goal, completedLessonKeys.length);
          return (
            <View key={name} style={styles.action}>
              <Text style={theme.presets.text.body}>{count === goal ? '✓' : icon} {name}</Text>
              <Text style={theme.presets.text.caption}>{count} מתוך {goal} שיעורים הושלמו</Text>
            </View>
          );
        })}
        {page === 'settings' && <>
          <Text style={theme.presets.text.caption}>שמע ומיקרופון</Text>
          {action('כיול שמע ומיקרופון', () => setPage('audio'))}
          <Text style={theme.presets.text.caption}>חשבון</Text>
          {action('התנתקות', logout)}
        </>}
        {action('חזרה לפרופיל', () => setPage('profile'))}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={theme.presets.backgrounds.mainScreen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <Text style={styles.name}>{user?.displayName ?? 'אורח'}</Text>
        <Text style={styles.email}>{user?.email}</Text>

        {stats}
        <Text style={theme.presets.text.caption}>{completedLessonKeys.length} שיעורים הושלמו</Text>
        {action('רצף למידה ו־XP', () => setPage('stats'))}
        {action('הישגים', () => setPage('achievements'))}
        {action('הגדרות', () => setPage('settings'))}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', alignItems: 'center', padding: theme.spacing.lg, gap: theme.spacing.sm },
  detailContent: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  action: {
    backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1,
    minHeight: 48, justifyContent: 'center', width: '100%', gap: theme.spacing.xs,
    borderRadius: theme.borderRadius.md, padding: theme.spacing.md,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 3,
    borderColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.xl,
  },
  avatarText: { fontFamily: theme.typography.fonts.regular, fontSize: theme.typography.sizes.xxl, color: theme.colors.primary },
  name: { ...theme.presets.text.title, textAlign: 'center', marginTop: theme.spacing.md },
  email: { ...theme.presets.text.caption, textAlign: 'center' },
  statsRow: { flexDirection: 'row', gap: theme.spacing.md, marginTop: theme.spacing.xl, width: '100%' },
  stat: { flex: 1 },
  statValue: { ...theme.presets.text.title, textAlign: 'center' },
  statLabel: { ...theme.presets.text.caption, textAlign: 'center' },
});
