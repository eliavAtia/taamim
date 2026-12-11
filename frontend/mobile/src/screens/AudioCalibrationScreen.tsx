import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AudioPlayerButton } from '../components/exercise/AudioPlayerButton';
import { VoicePracticePanel } from '../components/exercise/VoicePracticePanel';
import { API_ENDPOINTS } from '../config/api';
import { theme } from '../theme';

export const AudioCalibrationScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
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
    <ScrollView style={theme.presets.backgrounds.authScreen} contentContainerStyle={styles.content}>
      <Text style={theme.presets.text.title} accessibilityRole="header">כיול שמע ומיקרופון</Text>
      <View style={styles.card}>
        <Text style={theme.presets.text.body}>בדיקת השמעה</Text>
        {loading ? <Text style={theme.presets.text.caption}>טוען דוגמה…</Text>
          : audioUrl ? <AudioPlayerButton audioUrl={audioUrl} label="השמע דוגמה" />
          : <>
            <Text accessibilityLiveRegion="polite" style={theme.presets.text.caption}>לא הצלחנו לטעון דוגמה</Text>
            <TouchableOpacity accessibilityRole="button" style={theme.presets.buttons.primary.container} onPress={() => setRetry((value) => value + 1)}>
              <Text style={theme.presets.buttons.primary.text}>נסה שוב</Text>
            </TouchableOpacity>
          </>}
      </View>
      <View style={styles.card}>
        <Text style={theme.presets.text.body}>בדיקת מיקרופון</Text>
        <Text style={theme.presets.text.caption}>קראו כמה מילים בקול, עצרו את ההקלטה והאזינו לה.</Text>
        <VoicePracticePanel calibration />
      </View>
      <TouchableOpacity accessibilityRole="button" onPress={onBack} style={theme.presets.buttons.primary.container}>
        <Text style={theme.presets.buttons.primary.text}>סיום וחזרה</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.md },
  card: {
    gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.borderRadius.card,
    backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1,
  },
});
