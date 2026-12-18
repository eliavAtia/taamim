import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PathIcon } from '../components/PathIcon';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';

const MOCK_STANDINGS = [
  { name: 'רחל א.', xp: 420 },
  { name: 'יוסף ב.', xp: 380 },
  { name: 'מרים ש.', xp: 310 },
  { name: 'אהרון ד.', xp: 150 },
];

export const LeaderboardScreen: React.FC = () => {
  const { user } = useAuth();
  const { heading, body } = useLessonTypography();
  const rows = [...MOCK_STANDINGS, { name: user?.displayName ?? 'את/ה', xp: user?.totalXp ?? 0, isMe: true }]
    .sort((a, b) => b.xp - a.xp);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerCard}>
          <View style={styles.trophyBadge}>
            <PathIcon name="trophy" color={theme.colors.warningDark} size={32} />
          </View>
          <Text style={[styles.title, heading]}>ליגת ארד</Text>
          <Text style={[styles.subtitle, body]}>3 המובילים עולים לליגה הבאה</Text>
        </View>

        {rows.map((row, i) => {
          const isMe = 'isMe' in row;
          return (
            <View key={`${row.name}-${i}`} style={[styles.row, isMe && styles.rowMe]}>
              <View style={[styles.rankBadge, i < 3 && styles.topRankBadge]}>
                <Text style={[styles.rank, heading, i < 3 && styles.topRankText]}>{i + 1}</Text>
              </View>
              <Text style={[styles.name, isMe ? heading : body]}>{row.name}</Text>
              <View style={styles.xpPill}>
                <Text style={[styles.xp, heading]}>{row.xp} XP</Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.sm + 2 },
  headerCard: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    padding: theme.spacing.lg,
    alignItems: 'center',
    gap: theme.spacing.xs,
    marginBottom: theme.spacing.sm,
    ...theme.shadows.sm,
  },
  trophyBadge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: theme.colors.warningLight,
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.xs,
  },
  title: { ...theme.presets.text.title, textAlign: 'center', color: theme.colors.textOnPrimary },
  subtitle: { ...theme.presets.text.caption, textAlign: 'center', color: theme.colors.textSecondary },
  row: {
    ...theme.layoutDirection.ltr,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.card - 2,
    borderWidth: 1.5,
    borderColor: theme.colors.borderSubtle,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm + 4,
    width: '100%',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.md,
    ...theme.shadows.sm,
  },
  rowMe: {
    borderColor: theme.colors.primary,
    borderBottomWidth: 3,
    backgroundColor: theme.colors.primaryLight,
  },
  rankBadge: {
    width: 34,
    height: 34,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRankBadge: { backgroundColor: theme.colors.primaryLight },
  rank: { fontSize: theme.typography.sizes.sm, color: theme.colors.textSecondary },
  topRankText: { color: theme.colors.primaryDark },
  name: { ...theme.presets.text.body, flex: 1 },
  xpPill: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.sm + 2,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.pill,
  },
  xp: { fontSize: theme.typography.sizes.xs, color: theme.colors.primaryDark },
});
