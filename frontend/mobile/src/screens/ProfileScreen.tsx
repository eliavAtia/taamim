import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PathIcon, PathIconName } from '../components/PathIcon';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';
import { AudioCalibrationScreen } from './AudioCalibrationScreen';

type ProfilePage = 'profile' | 'stats' | 'achievements' | 'settings' | 'audio';

const ACHIEVEMENTS = [
  { name: 'צעדים ראשונים', goal: 1 },
  { name: 'חמישה שיעורים', goal: 5 },
  { name: 'עשרה שיעורים', goal: 10 },
];

export const ProfileScreen: React.FC<{ initialPage?: ProfilePage }> = ({ initialPage = 'profile' }) => {
  const { user, logout, completedLessonKeys } = useAuth();
  const { heading, body } = useLessonTypography();
  const [page, setPage] = useState<ProfilePage>(initialPage);
  const initial = (user?.displayName ?? '?').charAt(0);

  const action = (label: string, onPress: () => void, iconName?: PathIconName, destructive = false) => (
    <TouchableOpacity
      accessibilityRole="button"
      style={[styles.action, destructive && styles.destructiveAction]}
      onPress={onPress}
      activeOpacity={0.82}
    >
      <View style={styles.actionRow}>
        {iconName && (
          <View style={[styles.actionIconBadge, destructive && styles.destructiveIconBadge]}>
            <PathIcon
              name={iconName}
              color={destructive ? theme.colors.errorDark : theme.colors.primaryDark}
              size={18}
            />
          </View>
        )}
        <Text style={[styles.actionLabel, body, destructive && styles.destructiveLabel]}>{label}</Text>
      </View>
    </TouchableOpacity>
  );

  const stats = (
    <View style={styles.statsRow}>
      <View style={[theme.presets.cards.statsCard, styles.stat]}>
        <View style={styles.statIconPill}>
          <PathIcon name="flame" color={theme.colors.streakOrange} size={18} />
        </View>
        <Text style={[styles.statValue, heading]}>{user?.streak ?? 0}</Text>
        <Text style={[styles.statLabel, body]}>רצף ימים</Text>
      </View>
      <View style={[theme.presets.cards.statsCard, styles.stat]}>
        <View style={styles.statIconPill}>
          <PathIcon name="bolt" color={theme.colors.primaryDark} size={18} />
        </View>
        <Text style={[styles.statValue, heading]}>{user?.totalXp ?? 0}</Text>
        <Text style={[styles.statLabel, body]}>נקודות XP</Text>
      </View>
    </View>
  );

  if (page === 'audio') return <AudioCalibrationScreen onBack={() => setPage('settings')} />;

  if (page !== 'profile') {
    const title = page === 'stats' ? 'רצף למידה ו־XP' : page === 'achievements' ? 'הישגים' : 'הגדרות';
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
        <View style={styles.detailHeader}>
          <Text accessibilityRole="header" style={[styles.detailTitle, heading]}>{title}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
          {page === 'stats' && stats}
          {page === 'achievements' && ACHIEVEMENTS.map(({ name, goal }) => {
            const count = Math.min(goal, completedLessonKeys.length);
            const achieved = count === goal;
            return (
              <View key={name} style={[styles.action, achieved && styles.achievedCard]}>
                <View style={styles.actionRow}>
                  <View style={[styles.actionIconBadge, achieved && styles.achievedIconBadge]}>
                    <PathIcon
                      name={achieved ? 'check' : 'trophy'}
                      color={achieved ? theme.colors.successDark : theme.colors.primaryDark}
                      size={18}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.actionLabel, heading]}>{name}</Text>
                    <Text style={[styles.captionRight, body]}>{count} מתוך {goal} שיעורים הושלמו</Text>
                  </View>
                </View>
              </View>
            );
          })}
          {page === 'settings' && (
            <>
              <Text style={[styles.sectionHeader, body]}>שמע ומיקרופון</Text>
              {action('כיול שמע ומיקרופון', () => setPage('audio'), 'mic')}
              <Text style={[styles.sectionHeader, body]}>חשבון</Text>
              {action('התנתקות', logout, 'logout', true)}
            </>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            style={[theme.presets.buttons.ghost.container, { width: '100%', marginTop: theme.spacing.sm }]}
            onPress={() => setPage('profile')}
            activeOpacity={0.82}
          >
            <Text style={[theme.presets.buttons.ghost.text, heading]}>חזרה לפרופיל</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <View style={styles.avatar}>
            <Text style={[styles.avatarText, heading]}>{initial}</Text>
          </View>
          <Text style={[styles.name, heading]}>{user?.displayName ?? 'אורח'}</Text>
          {user?.email ? <Text style={[styles.email, body]}>{user.email}</Text> : null}
          <View style={styles.completedPill}>
            <PathIcon name="check" color={theme.colors.successDark} size={15} />
            <Text style={[styles.completedPillText, body]}>{completedLessonKeys.length} שיעורים הושלמו</Text>
          </View>
        </View>

        {stats}

        <View style={styles.menuList}>
          {action('רצף למידה ו־XP', () => setPage('stats'), 'flame')}
          {action('הישגים', () => setPage('achievements'), 'trophy')}
          {action('הגדרות', () => setPage('settings'), 'settings')}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  detailHeader: {
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  detailTitle: { ...theme.presets.text.title, fontSize: theme.typography.sizes.xl, color: theme.colors.textOnPrimary },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', alignItems: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  detailContent: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  heroCard: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    padding: theme.spacing.lg,
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
    ...theme.shadows.sm,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs,
  },
  avatarText: { fontSize: theme.typography.sizes.xxl, color: theme.colors.primaryDark },
  name: { ...theme.presets.text.title, textAlign: 'center', color: theme.colors.textOnPrimary },
  email: { ...theme.presets.text.caption, textAlign: 'center', color: theme.colors.textSecondary },
  completedPill: {
    marginTop: theme.spacing.xs,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.successLight,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
    borderRadius: theme.borderRadius.pill,
  },
  completedPillText: { fontSize: theme.typography.sizes.xs, color: theme.colors.successDark },
  statsRow: { ...theme.layoutDirection.ltr, flexDirection: 'row', gap: theme.spacing.md, width: '100%' },
  stat: { flex: 1, gap: theme.spacing.xs },
  statIconPill: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { ...theme.presets.text.title, textAlign: 'center', color: theme.colors.textOnPrimary },
  statLabel: { ...theme.presets.text.caption, textAlign: 'center', color: theme.colors.textSecondary },
  menuList: { width: '100%', gap: theme.spacing.sm + 2 },
  sectionHeader: { ...theme.presets.text.caption, color: theme.colors.textSecondary, marginTop: theme.spacing.xs },
  action: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderBottomColor: theme.colors.borderDark,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    minHeight: 54,
    justifyContent: 'center',
    width: '100%',
    borderRadius: theme.borderRadius.card - 2,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm + 2,
    ...theme.shadows.sm,
  },
  achievedCard: { backgroundColor: theme.colors.successLight, borderColor: theme.colors.success },
  destructiveAction: { borderColor: theme.colors.errorSoft, borderBottomColor: theme.colors.error },
  actionRow: { ...theme.layoutDirection.ltr, flexDirection: 'row-reverse', alignItems: 'center', gap: theme.spacing.sm + 4 },
  actionIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: theme.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  achievedIconBadge: { backgroundColor: theme.colors.surface },
  destructiveIconBadge: { backgroundColor: theme.colors.errorLight },
  actionLabel: { flex: 1, fontSize: theme.typography.sizes.md, color: theme.colors.textPrimary, textAlign: 'right', writingDirection: 'rtl' },
  destructiveLabel: { color: theme.colors.errorDark },
  captionRight: { fontSize: theme.typography.sizes.xs, color: theme.colors.textSecondary, textAlign: 'right', writingDirection: 'rtl' },
});
