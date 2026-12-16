/**
 * רכיב כפתור השמעת הקלטת ייחוס של החזן (Audio Player Button).
 * מנגן את קובץ האודיו (OGG / WAV / MP3) באמצעות Expo Audio,
 * מציג אנימציית פולס (הבהוב) בזמן הנגינה ומאפשר שליטה קולית ישירה.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { API_BASE_URL } from '../../config/api';
import { theme } from '../../theme';

interface AudioPlayerButtonProps {
  audioUrl?: string;          // נתיב או כתובת ה-URL של הקובץ מהשרת
  isPlaying?: boolean;        // חיווי חיצוני האם הקובץ מתנגן כעת
  onPress?: () => void;       // קריאת Callback בעת לחיצה על הכפתור
  label?: string;
  playbackGroup?: { stopCurrent?: () => void };
}

/**
 * פונקציית עזר להמרת נתיב יחסי לכתובת מלאה:
 * אם הנתיב הוא יחסי (למשל: /audio/reference-recordings/...),
 * היא משרשרת אליו את כתובת השרת (API_BASE_URL) לקבלת URL מלא שניתן לניגון.
 */
export const resolveAudioUrl = (audioUrl: string): string => {
  const fullUrl = /^(https?:\/\/|blob:|file:|content:)/i.test(audioUrl)
    ? audioUrl
    : `${API_BASE_URL}${audioUrl.startsWith('/') ? '' : '/'}${audioUrl}`;

  if (/\/audio\/reference-recordings\/[^/]+\/file$/i.test(fullUrl)) {
    return `${fullUrl}.mp3`;
  }
  return fullUrl;
};

export const AudioPlayerButton: React.FC<AudioPlayerButtonProps> = ({
  audioUrl,
  isPlaying: externalIsPlaying = false,
  onPress,
  label = 'האזנה',
  playbackGroup,
}) => {
  // המרת כתובת האודיו באופן יציב (Memoized)
  const source = useMemo(() => (audioUrl ? resolveAudioUrl(audioUrl) : null), [audioUrl]);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(true);
  const webAudio = useRef<HTMLAudioElement | null>(null);
  const ownStop = useRef<(() => void) | undefined>(undefined);
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled?.().then((value) => { if (mounted) setReduceMotion(value); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; subscription?.remove(); webAudio.current?.pause(); };
  }, []);

  useEffect(() => () => {
    if (playbackGroup?.stopCurrent === ownStop.current && playbackGroup) playbackGroup.stopCurrent = undefined;
  }, [playbackGroup]);

  // הוק נייטיבי של Expo Audio לטעינה וניהול נגן האודיו במכשיר
  const player = useAudioPlayer(source, { downloadFirst: true });
  const status = useAudioPlayerStatus(player);
  const playbackFailed = error || (Platform.OS !== 'web' && Boolean(status?.error));

  const isNativePlaying = status?.playing ?? false;
  const active = localPlaying || externalIsPlaying || isNativePlaying;

  // הפעלת אנימציית התרחבות והתכווצות (Pulse) כל עוד האודיו מתנגן
  useEffect(() => {
    if (!active || reduceMotion) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return;
    }

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 450, useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 1, duration: 450, useNativeDriver: false }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [active, pulse, reduceMotion]);

  /**
   * פונקציית הלחיצה:
   * 1. בדפדפן (Web) - מנגנת ישירות דרך אלמנט Audio של HTML5.
   * 2. באייפון / אנדרואיד - מנגנת דרך מודול האודיו הנייטיבי של Expo.
   */
  const handlePress = async () => {
    if (active) return;
    setError(false);
    const stopPlayback = () => {
      webAudio.current?.pause();
      if (Platform.OS !== 'web') player.pause();
      setLocalPlaying(false);
    };
    if (playbackGroup) {
      playbackGroup.stopCurrent?.();
      playbackGroup.stopCurrent = stopPlayback;
      ownStop.current = stopPlayback;
    }

    onPress?.();

    // 1. השמעה בסביבת Web
    if (Platform.OS === 'web' && source && typeof window !== 'undefined' && 'Audio' in window) {
      setLocalPlaying(true);
      try {
        const audio = new (window as any).Audio(source);
        webAudio.current = audio;
        audio.onended = () => setLocalPlaying(false);
        audio.onerror = () => { setLocalPlaying(false); setError(true); };
        await audio.play();
        return;
      } catch {
        setLocalPlaying(false);
        setError(true);
      }
      return;
    }

    // 2. השמעה במכשיר נייד (iOS / Android דרך Expo Go)
    if (!source) {
      console.warn('AudioPlayerButton: missing audio source');
    } else if (player) {
      try {
        if (status?.error) player.replace(source);
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
        // אם הניגון הקודם הסתיים - מחזירים לנקודת ההתחלה (Seek to 0)
        if (
          (status?.currentTime && status.currentTime > 0 && !status.playing) ||
          (status?.currentTime && status?.duration && status.currentTime >= status.duration) ||
          (status as any)?.didJustFinish
        ) {
          await player.seekTo(0);
        }
        if (!playbackGroup || playbackGroup.stopCurrent === stopPlayback) player.play();
        return;
      } catch (err) {
        console.warn('Native audio play error:', err);
      }
    }

    setError(true);
  };

  return (
    <View>
    <Animated.View style={{ transform: [{ scale: pulse }] }}>
      <TouchableOpacity
        style={[styles.button, active && styles.buttonPlaying]}
        onPress={() => void handlePress()}
        disabled={active}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={label === 'האזנה' ? 'השמעת הקלטת הטעם' : label}
      >
        <Text style={styles.icon}>{active ? '🔊' : '▶️'}</Text>
        <Text style={styles.label}>{active ? 'מנגן…' : playbackFailed ? 'נסה שוב' : label}</Text>
      </TouchableOpacity>
    </Animated.View>
    {playbackFailed && <Text accessibilityLiveRegion="polite" style={styles.error}>לא הצלחנו לטעון את ההקלטה</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  button: {
    minWidth: 112,
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 18,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonPlaying: {
    backgroundColor: theme.colors.primarySoft,
  },
  icon: {
    fontSize: 20,
  },
  label: {
    color: theme.colors.textOnPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  error: { ...theme.presets.text.caption, color: theme.colors.errorDark, textAlign: 'center' },
});
