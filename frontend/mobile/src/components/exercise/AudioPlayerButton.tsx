/**
 * רכיב כפתור השמעת הקלטת ייחוס של החזן (Audio Player Button).
 * מנגן את קובץ האודיו (OGG / WAV / MP3) באמצעות Expo Audio,
 * מציג אנימציית פולס (הבהוב) בזמן הנגינה ומאפשר שליטה קולית ישירה.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { PRESS_SCALE_DEFAULT, PRESS_SPRING } from '../../constants/motion';
import { PathIcon } from '../PathIcon';
import { AudioWaveBars } from '../ui/AudioWaveBars';
import { theme } from '../../theme';
import {
  acquirePreloadedWebAudio,
  prefetchAudioUrls,
  resolveAudioUrl,
} from '../../utils/audioPrefetcher';
import { hapticPressLight } from '../../utils/haptics';

export { resolveAudioUrl };

interface AudioPlayerButtonProps {
  audioUrl?: string;          // נתיב או כתובת ה-URL של הקובץ מהשרת
  isPlaying?: boolean;        // חיווי חיצוני האם הקובץ מתנגן כעת
  onPress?: () => void;       // קריאת Callback בעת לחיצה על הכפתור
  onPlayingChange?: (playing: boolean) => void;
  label?: string;
  variant?: 'primary' | 'outline';
  style?: StyleProp<ViewStyle>;
  playbackGroup?: { stopCurrent?: () => void };
}

export const AudioPlayerButton: React.FC<AudioPlayerButtonProps> = ({
  audioUrl,
  isPlaying: externalIsPlaying = false,
  onPress,
  onPlayingChange,
  label = 'האזנה',
  variant = 'primary',
  style,
  playbackGroup,
}) => {
  // המרת כתובת האודיו באופן יציב (Memoized)
  const source = useMemo(() => (audioUrl ? resolveAudioUrl(audioUrl) : null), [audioUrl]);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [hasAttemptedPlay, setHasAttemptedPlay] = useState(false);
  const reducedMotion = useReducedMotion();
  const pressScale = useSharedValue(1);
  const webAudio = useRef<HTMLAudioElement | null>(null);
  const ownStop = useRef<(() => void) | undefined>(undefined);
  const prevActiveRef = useRef(false);

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    return () => {
      if (webAudio.current) {
        webAudio.current.pause();
        webAudio.current.onended = null;
        webAudio.current.onerror = null;
      }
    };
  }, []);

  useEffect(() => {
    setError(false);
    setHasAttemptedPlay(false);
    setLocalPlaying(false);
    if (webAudio.current) {
      webAudio.current.pause();
      webAudio.current.onended = null;
      webAudio.current.onerror = null;
      webAudio.current = null;
    }
    if (Platform.OS === 'web' && source) {
      prefetchAudioUrls([source]);
    }
  }, [source]);

  useEffect(() => () => {
    if (playbackGroup?.stopCurrent === ownStop.current && playbackGroup) playbackGroup.stopCurrent = undefined;
  }, [playbackGroup]);

  // הוק נייטיבי של Expo Audio לטעינה וניהול נגן האודיו במכשיר (בדפדפן מנגנים ישירות דרך HTMLAudioElement)
  const player = useAudioPlayer(Platform.OS === 'web' ? null : source, { downloadFirst: true });
  const status = useAudioPlayerStatus(player);
  const playbackFailed = hasAttemptedPlay && (error || (Platform.OS !== 'web' && Boolean(status?.error)));

  const isNativePlaying = status?.playing ?? false;
  const active = localPlaying || externalIsPlaying || isNativePlaying;

  useEffect(() => {
    if (prevActiveRef.current !== active) {
      prevActiveRef.current = active;
      onPlayingChange?.(active);
    }
  }, [active, onPlayingChange]);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  /**
   * פונקציית הלחיצה:
   * 1. בדפדפן (Web) - מנגנת ישירות דרך אלמנט Audio של HTML5.
   * 2. באייפון / אנדרואיד - מנגנת דרך מודול האודיו הנייטיבי של Expo.
   */
  const handlePress = async () => {
    if (active) return;
    setHasAttemptedPlay(true);
    setError(false);
    const stopPlayback = () => {
      if (webAudio.current) {
        webAudio.current.pause();
        try { webAudio.current.currentTime = 0; } catch {}
      }
      if (Platform.OS !== 'web') player.pause();
      setLocalPlaying(false);
    };
    if (playbackGroup) {
      playbackGroup.stopCurrent?.();
      playbackGroup.stopCurrent = stopPlayback;
      ownStop.current = stopPlayback;
    }

    onPress?.();

    // 1. השמעה בסביבת Web (שימוש חוזר באלמנט שנטען מראש)
    if (Platform.OS === 'web' && source && typeof window !== 'undefined' && 'Audio' in window) {
      setLocalPlaying(true);
      try {
        const audio = acquirePreloadedWebAudio(source) ?? new (window as any).Audio(source);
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

  const isOutline = variant === 'outline';

  return (
    <View style={[isOutline && styles.outlineWrapper, style]}>
      <Pressable
        onPressIn={() => {
          if (active) return;
          hapticPressLight();
          if (!reducedMotion) {
            pressScale.value = withSpring(PRESS_SCALE_DEFAULT, PRESS_SPRING);
          }
        }}
        onPressOut={() => {
          if (!reducedMotion) {
            pressScale.value = withSpring(1, PRESS_SPRING);
          }
        }}
        onPress={() => void handlePress()}
        disabled={active}
        accessibilityRole="button"
        accessibilityLabel={label === 'האזנה' ? 'השמעת הקלטת הטעם' : label}
        style={isOutline ? styles.outlinePressable : undefined}
      >
        <Animated.View
          style={[
            isOutline ? styles.outlineButton : styles.button,
            active && (isOutline ? styles.outlineButtonPlaying : styles.buttonPlaying),
            pressStyle,
          ]}
        >
          {active ? (
            <AudioWaveBars
              active
              mode="playing"
              color={isOutline ? '#00689F' : theme.colors.primaryDark}
              height={18}
              barWidth={3}
            />
          ) : (
            <PathIcon
              name={isOutline ? 'speaker' : 'play'}
              color={isOutline ? '#00689F' : theme.colors.textOnPrimary}
              size={18}
            />
          )}
          <Text
            style={[
              isOutline ? styles.outlineLabel : styles.label,
              active && styles.labelPlaying,
            ]}
          >
            {active ? 'מנגן…' : playbackFailed ? 'נסה שוב' : label}
          </Text>
        </Animated.View>
      </Pressable>
      {playbackFailed && <Text accessibilityLiveRegion="polite" style={styles.error}>לא הצלחנו לטעון את ההקלטה</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  button: {
    minWidth: 124,
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: theme.colors.primary,
    borderBottomWidth: 4,
    borderBottomColor: theme.colors.primaryDark,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...theme.shadows.sm,
  },
  buttonPlaying: {
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  outlineWrapper: {
    width: '100%',
  },
  outlinePressable: {
    width: '100%',
  },
  outlineButton: {
    width: '100%',
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#BAE6FD',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  outlineButtonPlaying: {
    backgroundColor: '#E5F6FE',
    borderColor: '#00689F',
  },
  outlineLabel: {
    color: '#00689F',
    fontFamily: theme.typography.fonts.regular,
    fontSize: 15,
    fontWeight: '600',
  },
  label: {
    color: theme.colors.textOnPrimary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: 16,
    fontWeight: '700',
  },
  labelPlaying: {
    color: theme.colors.primaryDark,
  },
  error: {
    ...theme.presets.text.caption,
    color: theme.colors.errorDark,
    textAlign: 'center',
    marginTop: 4,
  },
});
