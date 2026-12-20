/**
 * פאנל תרגול קולי ומשוב אינטראקטיבי (Voice Practice Panel).
 * מנהל את תהליך ההקלטה של המשתמש:
 * 1. הקלטת קול מהמיקרופון
 * 2. שליחה לשרת ה-API / Python DSP להשוואת DTW מדויקת מול החזן
 * 3. הצגת משוב פדגוגי, ציון דיוק קולי וקצבי, ונקודות XP
 */
import React, { useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import {
  AntiFrustrationAction,
  ChallengeMode,
  FeedbackTier,
  PrimaryScoringIssue,
  ScoringPenalties,
} from '@taamim/shared-types';
import { API_ENDPOINTS } from '../../config/api';
import {
  CARD_SPRING,
  EVAL_SPINNER_DELAY_MS,
  FEEDBACK_MS,
  MICRO_MS,
  PRESS_SCALE_DEFAULT,
  PRESS_SPRING,
  createGentleShakeSequence,
} from '../../constants/motion';
import { theme } from '../../theme';
import { PathIcon } from '../PathIcon';
import { AudioWaveBars } from '../ui/AudioWaveBars';
import { AudioPlayerButton } from './AudioPlayerButton';
import {
  PitchContourVisualizer,
  ReferencePoint,
} from '../PitchContourVisualizer';
import {
  hapticPressLight,
  hapticSoft,
  hapticSuccess,
  hapticWarning,
  setHapticsRecordingActive,
} from '../../utils/haptics';

// נתוני קו הגובה שהופקו מקול המשתמש
export interface UserContourData {
  points: ReferencePoint[];
  tonicF0Hz: number;
  durationMs: number;
}

// תוצאת הבדיקה והציונים החוזרים משרת ה-DTW
export interface EvaluationResult {
  attemptId: string;           // מזהה ניסיון ייחודי
  accuracyScore: number;       // ציון דיוק משוקלל (0-100)
  pitchAccuracy: number;       // ציון דיוק גובה צליל
  timingAccuracy: number;      // ציון דיוק מקצב ותזמון
  isPassed: boolean;           // האם הניסיון עבר בהצלחה
  feedbackHebrew: string;      // משוב מילולי מותאם אישית בעברית
  xpEarned?: number;           // נקודות ניסיון שנצברו
  userContour?: UserContourData; // קו הגובה של המשתמש להצגה על הגרף
  feedbackTier?: FeedbackTier;
  primaryIssue?: PrimaryScoringIssue | null;
  refinementHintHebrew?: string | null;
  matchedVariantId?: string | null;
  matchedVariantIndex?: number | null;
  rawDtwScore?: number | null;
  penalties?: ScoringPenalties | null;
  responseTimeMs?: number;
}

const PRIMARY_ISSUE_FALLBACK_HINTS: Record<PrimaryScoringIssue, string> = {
  direction: 'התחל והמשך באותו כיוון עלייה וירידה כמו בחזן.',
  range: 'הדגש מעט יותר את ההפרש בין הצלילים הגבוהים לנמוכים.',
  alignment: 'שמור על קצב אחיד והשלם את סיום הטעם במלואו.',
  too_short: 'נסה לשיר את הטעם במלואו ובקול ברור קרוב יותר למיקרופון.',
  pitch: 'האזן שוב לצלילי החזן וכוון אל גובה הפתיחה.',
};

export function resolveFeedbackTier(result: EvaluationResult): FeedbackTier {
  if (
    result.feedbackTier === 'excellent' ||
    result.feedbackTier === 'good' ||
    result.feedbackTier === 'retry'
  ) {
    return result.feedbackTier;
  }
  if (result.isPassed) {
    return result.accuracyScore >= 80 ? 'excellent' : 'good';
  }
  return 'retry';
}

export function resolveCoachingHintHebrew(
  result: EvaluationResult,
  tier: FeedbackTier,
): string | null {
  if (tier === 'excellent') {
    return null;
  }
  const explicit = result.refinementHintHebrew?.trim();
  if (explicit) {
    return explicit;
  }
  if (result.primaryIssue && result.primaryIssue in PRIMARY_ISSUE_FALLBACK_HINTS) {
    return PRIMARY_ISSUE_FALLBACK_HINTS[result.primaryIssue];
  }
  if (tier === 'retry') {
    return 'האזן שוב לדוגמת החזן ונסה לעקוב אחר הקו המלודי.';
  }
  return null;
}

export interface VoicePracticePanelProps {
  userId?: string;
  referenceRecordingId?: string;
  tropeId?: string;
  challengeMode?: ChallengeMode;
  customWordHebrew?: string;
  referencePoints?: ReferencePoint[];
  durationMs?: number;
  onEvaluated?: (result: EvaluationResult) => void;
  onAttemptStarted?: () => void;
  onReferencePlayingChange?: (playing: boolean) => void;
  referenceBeforePracticeUrl?: string;
  exampleAfterEvaluationUrl?: string;
  calibration?: boolean;
  compact?: boolean;
  recordButtonVariant?: 'circle' | 'wide';
  startLabel?: string;
  retryAction?: AntiFrustrationAction | null;
  onSkipAfterRetries?: () => void;
}

// שלבי התהליך: המתנה, מקליט, מעלה לבדיקה, הצלחה, שגיאה
type EvaluationPhase = 'idle' | 'recording' | 'uploading' | 'success' | 'error';

export const VoicePracticePanel: React.FC<VoicePracticePanelProps> = ({
  userId,
  referenceRecordingId,
  tropeId,
  challengeMode,
  customWordHebrew,
  referencePoints,
  durationMs = 2000,
  onEvaluated,
  onAttemptStarted,
  onReferencePlayingChange,
  referenceBeforePracticeUrl,
  exampleAfterEvaluationUrl,
  calibration = false,
  compact = false,
  recordButtonVariant = 'circle',
  startLabel,
  retryAction,
  onSkipAfterRetries,
}) => {
  const effectiveUserId = userId || 'seed-user-david-001';
  const { height: windowHeight } = useWindowDimensions();
  const compactGraphHeight = Math.max(56, Math.min(112, windowHeight - 470));
  const reducedMotion = useReducedMotion();

  const [phase, setPhase] = useState<EvaluationPhase>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [recordingUri, setRecordingUri] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [showEvalSpinner, setShowEvalSpinner] = useState(false);
  const [graphWidth, setGraphWidth] = useState(0);

  const micPressScale = useSharedValue(1);
  const recordPulse = useSharedValue(0);
  const retryShakeX = useSharedValue(0);
  const tierIconScale = useSharedValue(1);

  const nativeRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const isMountedRef = useRef(true);
  const submittingRef = useRef(false);
  const attemptStartedAtRef = useRef<number>(Date.now());

  // 60FPS UI-thread animation values for Pitch Contour
  const progressMs = useRef({ value: 0 }).current;
  const currentUserSemitone = useRef({ value: 0 }).current;

  useEffect(() => () => {
    if (recordingUri?.startsWith('blob:')) URL.revokeObjectURL(recordingUri);
  }, [recordingUri]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearInterval(timerRef.current);
      setHapticsRecordingActive(false);
      mediaRecorderRef.current?.stream?.getTracks().forEach((track: MediaStreamTrack) => track.stop());
      try {
        void Promise.resolve(nativeRecorder?.stop?.()).catch(() => {});
      } catch {}
    };
  }, [nativeRecorder]);

  useEffect(() => {
    submittingRef.current = false;
    setHapticsRecordingActive(false);
    setPhase('idle');
    setResult(null);
    setErrorMessage(null);
    setElapsedSec(0);
    setShowEvalSpinner(false);
    retryShakeX.value = 0;
  }, [referenceRecordingId, tropeId]);

  useEffect(() => {
    if (phase !== 'uploading') {
      setShowEvalSpinner(false);
      return;
    }
    const spinnerTimer = setTimeout(() => setShowEvalSpinner(true), EVAL_SPINNER_DELAY_MS);
    return () => clearTimeout(spinnerTimer);
  }, [phase]);

  useEffect(() => {
    cancelAnimation(recordPulse);
    if (phase === 'recording' && !reducedMotion) {
      recordPulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 750 }),
          withTiming(0, { duration: 750 }),
        ),
        -1,
        false,
      );
    } else {
      recordPulse.value = 0;
    }
    return () => cancelAnimation(recordPulse);
  }, [phase, recordPulse, reducedMotion]);

  const micPressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: micPressScale.value }],
  }));

  const pulseRingStyle = useAnimatedStyle(() => ({
    opacity: phase === 'recording' ? 0.5 - recordPulse.value * 0.36 : 0,
    transform: [{ scale: 1 + recordPulse.value * 0.24 }],
  }));

  const resultContainerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: retryShakeX.value }],
  }));

  const tierIconAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: tierIconScale.value }],
  }));

  const submitEvaluationForm = async (formData: FormData) => {
    setHapticsRecordingActive(false);
    try {
      const response = await fetch(API_ENDPOINTS.audio.evaluate, {
        method: 'POST',
        body: formData,
      });
      const data = await response.json().catch(() => null);
      if (!isMountedRef.current) return;
      if (!response.ok || !data) {
        const message =
          data?.message && typeof data.message === 'string'
            ? data.message
            : 'שגיאה בבדיקת ההקלטה. נסה לשיר שוב קרוב יותר למיקרופון.';
        hapticWarning();
        setErrorMessage(message);
        setPhase('error');
        return;
      }
      const evaluated: EvaluationResult = {
        ...(data as EvaluationResult),
        responseTimeMs: Math.max(200, Date.now() - attemptStartedAtRef.current),
      };
      const tier = resolveFeedbackTier(evaluated);
      setResult(evaluated);
      setPhase('success');

      if (tier === 'excellent') {
        hapticSuccess();
        if (!reducedMotion) {
          tierIconScale.value = withSequence(
            withSpring(1.18, CARD_SPRING),
            withSpring(1, CARD_SPRING),
          );
        }
      } else if (tier === 'good' || evaluated.primaryIssue === 'too_short') {
        hapticSoft();
      } else {
        hapticWarning();
        retryShakeX.value = createGentleShakeSequence(reducedMotion);
      }

      onEvaluated?.(evaluated);
    } catch {
      if (!isMountedRef.current) return;
      hapticWarning();
      setErrorMessage('לא ניתן היה לשלוח את ההקלטה לשרת. בדוק את החיבור ונסה שוב.');
      setPhase('error');
    } finally {
      submittingRef.current = false;
    }
  };

  const canEvaluate = Boolean(referenceRecordingId) || (challengeMode === 'free_word' && Boolean(tropeId));

  const appendEvaluationMetadata = (formData: FormData) => {
    formData.append('userId', effectiveUserId);
    if (referenceRecordingId) {
      formData.append('referenceRecordingId', referenceRecordingId);
    }
    if (challengeMode) {
      formData.append('challengeMode', challengeMode);
    }
    if (tropeId) {
      formData.append('tropeId', tropeId);
    }
    const cleanWord = customWordHebrew?.trim();
    if (cleanWord) {
      formData.append('customWordHebrew', cleanWord);
    }
  };

  const uploadWebBlob = async (blob: Blob) => {
    if (!blob.size) throw new Error('Empty recording');
    setRecordingUri(URL.createObjectURL(blob));
    if (calibration || !canEvaluate) { setPhase('success'); return; }

    const formData = new FormData();
    appendEvaluationMetadata(formData);
    formData.append('audioFile', blob, blob.type.includes('mp4') ? 'user-attempt.m4a' : 'user-attempt.webm');
    await submitEvaluationForm(formData);
  };

  const startRecording = async () => {
    attemptStartedAtRef.current = Date.now();
    onAttemptStarted?.();
    setErrorMessage(null);
    setPermissionBlocked(false);
    setRecordingUri(null);
    setResult(null);
    setElapsedSec(0);
    progressMs.value = 0;
    currentUserSemitone.value = 0;

    if (Platform.OS === 'web') {
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia &&
        typeof MediaRecorder !== 'undefined'
      ) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          audioChunksRef.current = [];
          const recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (e: any) => {
            if (e.data && e.data.size > 0) {
              audioChunksRef.current.push(e.data);
            }
          };
          recorder.start();
          mediaRecorderRef.current = recorder;
        } catch {
          mediaRecorderRef.current = null;
        }
      }
      if (!mediaRecorderRef.current) {
        setErrorMessage('לא ניתן להפעיל את המיקרופון. אפשר לתת הרשאת הקלטה בדפדפן ולנסות שוב.');
        setPhase('error');
        return;
      }
    } else {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setPermissionBlocked(permission.canAskAgain === false);
          setErrorMessage('נדרשת הרשאת מיקרופון כדי להקליט ולבדוק את הנגינה');
          setPhase('error');
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await nativeRecorder.prepareToRecordAsync();
        nativeRecorder.record();
      } catch {
        setErrorMessage('לא ניתן היה להפעיל את המיקרופון במכשיר');
        setPhase('error');
        return;
      }
    }

    setPhase('recording');
    setHapticsRecordingActive(true);
    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  };

  const stopAndEvaluate = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setHapticsRecordingActive(false);
    setPhase('uploading');
    setErrorMessage(null);

    if (Platform.OS === 'web') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        const recorder = mediaRecorderRef.current;
        mediaRecorderRef.current = null;
        await new Promise<void>((resolve) => {
          recorder.onstop = () => {
            try {
              recorder.stream?.getTracks?.().forEach((t: any) => t.stop());
            } catch { }
            resolve();
          };
          recorder.stop();
        });
        try {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          await uploadWebBlob(blob);
        } catch {
          if (isMountedRef.current) {
            setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
            setPhase('error');
          }
          submittingRef.current = false;
        }
        return;
      }

      if (isMountedRef.current) {
        setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
        setPhase('error');
      }
      submittingRef.current = false;
      return;
    }

    try {
      await nativeRecorder.stop();
    } catch {
      // Ignore stop errors if recorder already stopped
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => { });
    }

    const uri = nativeRecorder.uri;
    if (!uri) {
      if (isMountedRef.current) {
        setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
        setPhase('error');
      }
      submittingRef.current = false;
      return;
    }
    setRecordingUri(uri);
    if (calibration || !canEvaluate) {
      setPhase('success');
      submittingRef.current = false;
      return;
    }

    const formData = new FormData();
    appendEvaluationMetadata(formData);
    formData.append('audioFile', {
      uri,
      name: 'user-attempt.m4a',
      type: 'audio/mp4',
    } as any);

    await submitEvaluationForm(formData);
  };

  const isRecording = phase === 'recording';
  const isUploading = phase === 'uploading';

  const voicedUserPoints = result?.userContour?.points?.filter(
    (pt: any) => pt.isVoiced !== false,
  );
  const resultTier = result ? resolveFeedbackTier(result) : null;
  const isTooShort = result?.primaryIssue === 'too_short';
  const coachingHint = result && resultTier ? resolveCoachingHintHebrew(result, resultTier) : null;
  const distinctHint =
    coachingHint && coachingHint !== result?.feedbackHebrew?.trim() ? coachingHint : null;

  return (
    <View style={[styles.container, compact && styles.compact]} onLayout={(event) => setGraphWidth(event.nativeEvent.layout.width)}>
      {/* Pitch Contour Visualizer */}
      {!calibration && graphWidth > 0 && referencePoints?.length ? <PitchContourVisualizer
        width={graphWidth}
        height={compact ? compactGraphHeight : undefined}
        referencePoints={referencePoints}
        durationMs={durationMs}
        progressMs={progressMs}
        currentUserSemitone={currentUserSemitone}
        userPoints={voicedUserPoints}
        rtl
      /> : null}

      {/* Recording Control Button */}
      <View style={[styles.controls, recordButtonVariant === 'wide' && styles.wideControls]}>
        {referenceBeforePracticeUrl && !isRecording && !isUploading && !starting && (
          <AudioPlayerButton
            audioUrl={referenceBeforePracticeUrl}
            onPlayingChange={onReferencePlayingChange}
            label="השמע את הטעם"
          />
        )}
        {recordButtonVariant === 'wide' ? (
          <View style={styles.wideRecordWrapper}>
            <Pressable
              style={styles.widePressable}
              onPressIn={() => {
                if (isUploading || starting) return;
                if (!isRecording) {
                  hapticPressLight();
                }
                if (!reducedMotion) {
                  micPressScale.value = withSpring(PRESS_SCALE_DEFAULT, PRESS_SPRING);
                }
              }}
              onPressOut={() => {
                if (!reducedMotion) {
                  micPressScale.value = withSpring(1, PRESS_SPRING);
                }
              }}
              onPress={() => {
                if (isRecording) { void stopAndEvaluate(); return; }
                setStarting(true);
                void startRecording().finally(() => setStarting(false));
              }}
              disabled={isUploading || starting}
              accessibilityRole="button"
              accessibilityLabel={calibration
                ? isRecording ? 'עצירת בדיקת מיקרופון' : 'בדיקת מיקרופון'
                : isRecording ? 'עצירת הקלטה ושליחה לבדיקה' : 'התחלת הקלטת הטעם'}
            >
              <Animated.View
                style={[
                  styles.wideRecordButton,
                  isRecording && styles.wideRecordButtonActive,
                  isUploading && styles.recordButtonDisabled,
                  micPressStyle,
                ]}
              >
                {starting || (isUploading && showEvalSpinner) ? (
                  <ActivityIndicator color={isRecording ? '#FFFFFF' : '#0B2C45'} />
                ) : (
                  <PathIcon
                    name={isRecording ? 'stop' : 'mic'}
                    color={isRecording ? '#FFFFFF' : '#0B2C45'}
                    size={21}
                  />
                )}
                <Text
                  style={[
                    styles.wideRecordLabel,
                    isRecording && styles.wideRecordLabelActive,
                  ]}
                >
                  {isRecording
                    ? `עצירה ושליחה (${Math.max(1, elapsedSec)} שנ׳)`
                    : recordingUri
                      ? 'הקלטה מחדש'
                      : startLabel ?? 'התחל הקלטה'}
                </Text>
              </Animated.View>
            </Pressable>
            {isRecording && (
              <AudioWaveBars
                testID="voice-recording-wave"
                active={isRecording}
                mode="recording"
                color={theme.colors.errorDark}
                height={20}
                barWidth={4}
              />
            )}
          </View>
        ) : (
          <View style={styles.recordActionWrapper}>
            <View style={styles.recordPulseAnchor}>
              {isRecording && !reducedMotion && (
                <Animated.View
                  testID="voice-recording-pulse"
                  style={[styles.recordExpandingRing, pulseRingStyle]}
                  pointerEvents="none"
                />
              )}
              <View style={[styles.recordHalo, isRecording && styles.recordHaloActive]}>
                <Pressable
                  onPressIn={() => {
                    if (isUploading || starting) return;
                    if (!isRecording) {
                      hapticPressLight();
                    }
                    if (!reducedMotion) {
                      micPressScale.value = withSpring(PRESS_SCALE_DEFAULT, PRESS_SPRING);
                    }
                  }}
                  onPressOut={() => {
                    if (!reducedMotion) {
                      micPressScale.value = withSpring(1, PRESS_SPRING);
                    }
                  }}
                  onPress={() => {
                    if (isRecording) { void stopAndEvaluate(); return; }
                    setStarting(true);
                    void startRecording().finally(() => setStarting(false));
                  }}
                  disabled={isUploading || starting}
                  accessibilityRole="button"
                  accessibilityLabel={calibration
                    ? isRecording ? 'עצירת בדיקת מיקרופון' : 'בדיקת מיקרופון'
                    : isRecording ? 'עצירת הקלטה ושליחה לבדיקה' : 'התחלת הקלטת הטעם'}
                >
                  <Animated.View
                    style={[
                      styles.recordCircleButton,
                      compact && styles.compactRecordCircleButton,
                      isRecording && styles.recordButtonActive,
                      isUploading && styles.recordButtonDisabled,
                      micPressStyle,
                    ]}
                  >
                    {starting || (isUploading && showEvalSpinner) ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <PathIcon
                        name={isRecording ? 'stop' : 'mic'}
                        color="#FFFFFF"
                        size={compact ? 24 : 30}
                      />
                    )}
                  </Animated.View>
                </Pressable>
              </View>
            </View>
            {isRecording && (
              <AudioWaveBars
                testID="voice-recording-wave"
                active={isRecording}
                mode="recording"
                color={theme.colors.errorDark}
                height={20}
                barWidth={4}
              />
            )}
            <Text style={[styles.recordCaption, isRecording && styles.recordCaptionActive]}>
              {isRecording
                ? `${calibration ? 'עצירה' : 'עצירה ושליחה לבדיקה'} (${Math.max(1, elapsedSec)} שנ׳)`
                : recordingUri
                  ? 'הקלטה מחדש'
                  : calibration
                    ? 'בדיקת מיקרופון'
                    : 'הקלט אותי'}
            </Text>
          </View>
        )}
      </View>

      {isUploading && showEvalSpinner && <Text style={styles.helperText}>{calibration ? 'שומר הקלטה…' : 'בודק את ההקלטה…'}</Text>}
      {errorMessage && <Text accessibilityLiveRegion="polite" style={styles.errorText}>{errorMessage}</Text>}
      {permissionBlocked && <TouchableOpacity onPress={() => { void Linking.openSettings().catch(() => { }); }}>
        <Text style={styles.helperText}>פתיחת הגדרות המכשיר</Text>
      </TouchableOpacity>}
      {calibration && phase === 'success' && <Text style={styles.helperText}>✓ ההקלטה נשמרה לבדיקה</Text>}
      {!compact && recordingUri && !isRecording && !isUploading && (
        <AudioPlayerButton audioUrl={recordingUri} label="השמעת ההקלטה שלי" />
      )}

      {/* DTW Pedagogical Scoring Results */}
      {result && resultTier && (
        <Animated.View
          testID="voice-result-card"
          accessibilityLiveRegion="polite"
          entering={reducedMotion ? undefined : FadeInDown.duration(FEEDBACK_MS)}
          style={[
            styles.resultCard,
            isTooShort
              ? styles.neutralCard
              : resultTier === 'excellent'
                ? styles.excellentCard
                : resultTier === 'good'
                  ? styles.goodCard
                  : styles.retryCard,
            resultContainerAnimatedStyle,
          ]}
        >
          <View style={styles.resultHeaderRow}>
            <Animated.View
              style={[
                styles.tierIconBadge,
                isTooShort
                  ? styles.neutralIconBadge
                  : resultTier === 'excellent'
                    ? styles.excellentIconBadge
                    : resultTier === 'good'
                      ? styles.goodIconBadge
                      : styles.retryIconBadge,
                tierIconAnimatedStyle,
              ]}
            >
              <PathIcon
                name={
                  isTooShort
                    ? 'mic'
                    : resultTier === 'excellent'
                      ? 'check'
                      : resultTier === 'good'
                        ? 'sparkles'
                        : 'mic'
                }
                color={
                  isTooShort
                    ? theme.colors.textSecondary
                    : resultTier === 'excellent'
                      ? theme.colors.successDark
                      : resultTier === 'good'
                        ? theme.colors.primaryDark
                        : theme.colors.errorDark
                }
                size={20}
              />
            </Animated.View>
            <View style={styles.resultHeaderText}>
              <Text
                testID="voice-result-tier"
                style={[
                  styles.resultTitle,
                  isTooShort
                    ? styles.neutralTitle
                    : resultTier === 'excellent'
                      ? styles.excellentTitle
                      : resultTier === 'good'
                        ? styles.goodTitle
                        : styles.retryTitle,
                ]}
              >
                {isTooShort
                  ? 'לא נקלט מספיק קול'
                  : resultTier === 'excellent'
                    ? '👏 ביצוע מצוין!'
                    : resultTier === 'good'
                      ? '✓ עברת בהצלחה!'
                      : '💪 כמעט! ננסה שוב'}
              </Text>
            </View>
            {!isTooShort && (
              <View style={styles.scorePill}>
                <Text
                  style={[
                    styles.scoreText,
                    resultTier === 'excellent'
                      ? styles.excellentScore
                      : resultTier === 'good'
                        ? styles.goodScore
                        : styles.retryScore,
                  ]}
                >
                  {Math.round(result.accuracyScore)}%
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.feedbackText}>{result.feedbackHebrew}</Text>
          {distinctHint && (
            <Animated.View
              testID="voice-refinement-hint"
              entering={reducedMotion ? undefined : FadeIn.delay(80).duration(MICRO_MS)}
              style={[
                styles.hintBox,
                isTooShort
                  ? styles.neutralHintBox
                  : resultTier === 'good'
                    ? styles.goodHintBox
                    : styles.retryHintBox,
              ]}
            >
              <Text style={styles.hintText}>{distinctHint}</Text>
            </Animated.View>
          )}
          {resultTier === 'retry' && retryAction?.action === 'offer_scaffold' && (
            <View testID="voice-scaffold-cue" style={[styles.hintBox, styles.goodHintBox]}>
              <Text style={styles.hintText}>{retryAction.messageHebrew}</Text>
            </View>
          )}
          {resultTier === 'retry' && retryAction?.action === 'allow_skip_and_requeue' && (
            <View style={[styles.hintBox, styles.retryHintBox, styles.skipBox]}>
              <Text style={styles.hintText}>{retryAction.messageHebrew}</Text>
              {onSkipAfterRetries && (
                <TouchableOpacity
                  testID="voice-skip-requeue-button"
                  onPress={onSkipAfterRetries}
                  style={styles.skipButton}
                  accessibilityRole="button"
                  accessibilityLabel="המשך וחזור לטעם זה בהמשך"
                >
                  <Text style={styles.skipButtonText}>המשך וחזור לטעם זה בהמשך</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {!isTooShort && (
            <Text style={styles.detailsText}>
              דיוק צליל {Math.round(result.pitchAccuracy)}% · דיוק קצב {Math.round(result.timingAccuracy)}%
              {result.xpEarned ? ` · +${result.xpEarned} נקודות XP` : ''}
            </Text>
          )}
        </Animated.View>
      )}
      {result && exampleAfterEvaluationUrl && (
        <AudioPlayerButton audioUrl={exampleAfterEvaluationUrl} label="השמעת הדוגמה" />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    marginTop: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  compact: { marginTop: 0, gap: theme.spacing.xs },
  controls: { flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: theme.spacing.md },
  wideControls: {
    width: '100%',
  },
  wideRecordWrapper: {
    width: '100%',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  widePressable: {
    width: '100%',
  },
  wideRecordButton: {
    width: '100%',
    minHeight: 58,
    borderRadius: 17,
    backgroundColor: '#1CB0F6',
    borderBottomWidth: 5,
    borderBottomColor: '#148ECC',
    paddingHorizontal: theme.spacing.lg,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    ...theme.shadows.sm,
  },
  wideRecordButtonActive: {
    backgroundColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
  },
  wideRecordLabel: {
    color: '#0B2C45',
    fontFamily: theme.typography.fonts.regular,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  wideRecordLabelActive: {
    color: '#FFFFFF',
  },
  recordActionWrapper: {
    alignItems: 'center',
    gap: theme.spacing.xs + 2,
  },
  recordPulseAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordExpandingRing: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 3,
    borderColor: theme.colors.primary,
    backgroundColor: 'rgba(14, 165, 233, 0.14)',
  },
  recordHalo: {
    padding: 5,
    borderRadius: 9999,
    borderWidth: 2,
    borderColor: theme.colors.primarySoft,
    backgroundColor: theme.colors.primaryLight,
  },
  recordHaloActive: {
    borderColor: theme.colors.errorSoft,
    backgroundColor: theme.colors.errorLight,
  },
  recordCircleButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: theme.colors.primary,
    borderBottomWidth: 5,
    borderBottomColor: theme.colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.shadows.md,
  },
  compactRecordCircleButton: {
    width: 66,
    height: 66,
    borderRadius: 33,
  },
  recordButtonActive: {
    backgroundColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
  },
  recordButtonDisabled: {
    opacity: 0.55,
  },
  recordCaption: {
    color: theme.colors.primaryDark,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.sm,
    fontWeight: '700',
    textAlign: 'center',
  },
  recordCaptionActive: {
    color: theme.colors.errorDark,
  },
  helperText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fonts.regular,
    marginTop: theme.spacing.xs,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  errorText: {
    color: theme.colors.errorDark,
    fontFamily: theme.typography.fonts.regular,
    marginTop: theme.spacing.xs,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  resultCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: theme.spacing.md,
    marginTop: theme.spacing.sm,
    gap: theme.spacing.sm,
    ...theme.shadows.sm,
  },
  excellentCard: {
    backgroundColor: theme.colors.successLight,
    borderColor: theme.colors.success,
    borderBottomColor: theme.colors.successDark,
  },
  goodCard: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
    borderBottomColor: theme.colors.primaryDark,
  },
  retryCard: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.error,
    borderBottomColor: theme.colors.errorDark,
  },
  neutralCard: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    borderBottomColor: '#94A3B8',
  },
  resultHeaderRow: {
    ...theme.layoutDirection.ltr,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: theme.spacing.sm + 2,
  },
  tierIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  excellentIconBadge: { borderWidth: 1, borderColor: '#A7F3D0' },
  goodIconBadge: { borderWidth: 1, borderColor: theme.colors.primarySoft },
  retryIconBadge: { borderWidth: 1, borderColor: theme.colors.errorSoft },
  neutralIconBadge: { borderWidth: 1, borderColor: '#CBD5E1' },
  resultHeaderText: {
    flex: 1,
  },
  resultTitle: {
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.md,
    fontWeight: '700',
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  excellentTitle: { color: theme.colors.successDark },
  goodTitle: { color: theme.colors.primaryDark },
  retryTitle: { color: theme.colors.errorDark },
  neutralTitle: { color: '#334155' },
  scorePill: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.pill,
    paddingHorizontal: theme.spacing.sm + 4,
    paddingVertical: theme.spacing.xs,
  },
  scoreText: {
    fontSize: 20,
    fontWeight: '800',
  },
  excellentScore: { color: theme.colors.successDark },
  goodScore: { color: theme.colors.primaryDark },
  retryScore: { color: theme.colors.errorDark },
  feedbackText: {
    color: theme.colors.textOnPrimary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.sm + 1,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  hintBox: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  goodHintBox: { borderColor: theme.colors.primarySoft },
  retryHintBox: { borderColor: theme.colors.errorSoft },
  neutralHintBox: { borderColor: '#CBD5E1' },
  hintText: {
    color: theme.colors.textPrimary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.sm,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  skipBox: {
    gap: theme.spacing.xs + 2,
  },
  skipButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs + 2,
    borderRadius: theme.borderRadius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.primarySoft,
  },
  skipButtonText: {
    color: theme.colors.primaryDark,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.xs + 1,
    fontWeight: '700',
    writingDirection: 'rtl',
  },
  detailsText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.xs,
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
