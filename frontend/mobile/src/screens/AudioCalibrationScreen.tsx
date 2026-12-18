import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PathIcon } from '../components/PathIcon';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { API_ENDPOINTS } from '../config/api';
import { theme } from '../theme';
import { useLessonTypography } from '../theme/useLessonTypography';

export const AudioCalibrationScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { heading, body } = useLessonTypography();
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetch(API_ENDPOINTS.taamim.list, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load sample');
        const items: { taamSound?: { audioUrl?: string } }[] = await response.json();
        if (!controller.signal.aborted) setAudioUrl(items.find((item) => item.taamSound?.audioUrl)?.taamSound?.audioUrl ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setAudioUrl(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);

  return (
    <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, heading]} accessibilityRole="header">כיול שמע ומיקרופון</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBadge}>
              <PathIcon name="speaker" color={theme.colors.primaryDark} size={20} />
            </View>
            <Text style={[styles.cardTitle, heading]}>בדיקת השמעה</Text>
          </View>
          {loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={theme.colors.primary} />
              <Text style={[styles.caption, body]}>טוען דוגמה…</Text>
            </View>
          ) : audioUrl ? (
            <View style={styles.centerControl}>
              <AudioPlayerButton audioUrl={audioUrl} label="השמע דוגמה" />
            </View>
          ) : (
            <View style={styles.errorBox}>
              <Text accessibilityLiveRegion="polite" style={[styles.errorText, body]}>לא הצלחנו לטעון דוגמה</Text>
              <TouchableOpacity accessibilityRole="button" style={[theme.presets.buttons.primary.container, { width: '100%' }]} onPress={() => setRetry((value) => value + 1)}>
                <Text style={[theme.presets.buttons.primary.text, heading]}>נסה שוב</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBadge}>
              <PathIcon name="mic" color={theme.colors.primaryDark} size={20} />
            </View>
            <Text style={[styles.cardTitle, heading]}>בדיקת מיקרופון</Text>
          </View>
          <Text style={[styles.caption, body]}>קראו כמה מילים בקול, עצרו את ההקלטה והאזינו לה.</Text>
          <VoicePracticePanel calibration />
        </View>
        <TouchableOpacity accessibilityRole="button" onPress={onBack} style={[theme.presets.buttons.primary.container, { width: '100%' }]} activeOpacity={0.85}>
          <Text style={[theme.presets.buttons.primary.text, heading]}>סיום וחזרה</Text>
        </TouchableOpacity>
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
  },
  headerTitle: { ...theme.presets.text.title, fontSize: theme.typography.sizes.xl, color: theme.colors.textOnPrimary },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  card: {
    gap: theme.spacing.sm + 2,
    padding: theme.spacing.lg,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderWidth: 1.5,
    ...theme.shadows.sm,
  },
  cardHeader: { ...theme.layoutDirection.ltr, flexDirection: 'row-reverse', alignItems: 'center', gap: theme.spacing.sm + 2 },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...theme.presets.text.body, fontSize: theme.typography.sizes.md, color: theme.colors.textOnPrimary, flex: 1 },
  caption: { ...theme.presets.text.caption, color: theme.colors.textSecondary },
  loadingRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  centerControl: { alignItems: 'center', paddingTop: theme.spacing.xs },
  errorBox: { gap: theme.spacing.sm, alignItems: 'center' },
  errorText: { fontSize: theme.typography.sizes.sm, color: theme.colors.errorDark, textAlign: 'center' },
});
