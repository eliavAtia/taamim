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
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import {
  ChallengeMode,
  FeedbackTier,
  PrimaryScoringIssue,
  ScoringPenalties,
} from '@taamim/shared-types';
import { API_ENDPOINTS } from '../../config/api';
import { theme } from '../../theme';
import { AudioPlayerButton } from './AudioPlayerButton';
import {
  PitchContourVisualizer,
  ReferencePoint,
} from '../PitchContourVisualizer';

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
  referenceBeforePracticeUrl?: string;
  exampleAfterEvaluationUrl?: string;
  calibration?: boolean;
  compact?: boolean;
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
  referenceBeforePracticeUrl,
  exampleAfterEvaluationUrl,
  calibration = false,
  compact = false,
}) => {
  const effectiveUserId = userId || 'seed-user-david-001';
  const { height: windowHeight } = useWindowDimensions();
  const compactGraphHeight = Math.max(56, Math.min(112, windowHeight - 470));

  const [phase, setPhase] = useState<EvaluationPhase>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [recordingUri, setRecordingUri] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [graphWidth, setGraphWidth] = useState(0);

  const nativeRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  // 60FPS UI-thread animation values for Pitch Contour
  const progressMs = useRef({ value: 0 }).current;
  const currentUserSemitone = useRef({ value: 0 }).current;

  useEffect(() => () => {
    if (recordingUri?.startsWith('blob:')) URL.revokeObjectURL(recordingUri);
  }, [recordingUri]);

  useEffect(() => () => {
    clearInterval(timerRef.current);
    mediaRecorderRef.current?.stream?.getTracks().forEach((track: MediaStreamTrack) => track.stop());
  }, []);

  useEffect(() => {
    setPhase('idle');
    setResult(null);
    setErrorMessage(null);
    setElapsedSec(0);
  }, [referenceRecordingId, tropeId]);

  const submitEvaluationForm = async (formData: FormData) => {
    try {
      const response = await fetch(API_ENDPOINTS.audio.evaluate, {
        method: 'POST',
        body: formData,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        const message =
          data?.message && typeof data.message === 'string'
            ? data.message
            : 'שגיאה בבדיקת ההקלטה. נסה לשיר שוב קרוב יותר למיקרופון.';
        setErrorMessage(message);
        setPhase('error');
        return;
      }
      const evaluated = data as EvaluationResult;
      setResult(evaluated);
      setPhase('success');
      onEvaluated?.(evaluated);
    } catch {
      setErrorMessage('לא ניתן היה לשלוח את ההקלטה לשרת. בדוק את החיבור ונסה שוב.');
      setPhase('error');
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
    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  };

  const stopAndEvaluate = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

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
            } catch {}
            resolve();
          };
          recorder.stop();
        });
        try {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          await uploadWebBlob(blob);
        } catch {
          setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
          setPhase('error');
        }
        return;
      }

      setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
      setPhase('error');
      return;
    }

    try {
      await nativeRecorder.stop();
    } catch {
      // Ignore stop errors if recorder already stopped
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }

    const uri = nativeRecorder.uri;
    if (!uri) {
      setErrorMessage('לא נשמרה הקלטה תקינה, נסה שוב');
      setPhase('error');
      return;
    }
    setRecordingUri(uri);
    if (calibration || !canEvaluate) { setPhase('success'); return; }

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
      <View style={styles.controls}>
        {referenceBeforePracticeUrl && !isRecording && !isUploading && !starting && (
          <AudioPlayerButton audioUrl={referenceBeforePracticeUrl} label="השמע את הטעם" />
        )}
        <TouchableOpacity
          style={[
            styles.recordButton,
            compact && styles.compactRecordButton,
            isRecording && styles.recordButtonActive,
            isUploading && styles.recordButtonDisabled,
          ]}
          onPress={() => {
            if (isRecording) { void stopAndEvaluate(); return; }
            setStarting(true);
            void startRecording().finally(() => setStarting(false));
          }}
          disabled={isUploading || starting}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={calibration
            ? isRecording ? 'עצירת בדיקת מיקרופון' : 'בדיקת מיקרופון'
            : isRecording ? 'עצירת הקלטה ושליחה לבדיקה' : 'התחלת הקלטת הטעם'}
        >
          {isUploading || starting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={[styles.recordButtonText, isRecording && styles.stopButtonText]}>
              {isRecording
                ? `${calibration ? 'עצירה' : 'עצירה ושליחה לבדיקה'} (${Math.max(1, elapsedSec)} שנ׳)`
                : recordingUri ? 'הקלטה מחדש' : calibration ? 'בדיקת מיקרופון' : 'הקלט אותי 🎤'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {isUploading && <Text style={styles.helperText}>{calibration ? 'שומר הקלטה…' : 'בודק את ההקלטה…'}</Text>}
      {errorMessage && <Text accessibilityLiveRegion="polite" style={styles.errorText}>{errorMessage}</Text>}
      {permissionBlocked && <TouchableOpacity onPress={() => { void Linking.openSettings().catch(() => {}); }}>
        <Text style={styles.helperText}>פתיחת הגדרות המכשיר</Text>
      </TouchableOpacity>}
      {calibration && phase === 'success' && <Text style={styles.helperText}>✓ ההקלטה נשמרה לבדיקה</Text>}
      {!compact && recordingUri && !isRecording && !isUploading && (
        <AudioPlayerButton audioUrl={recordingUri} label="השמעת ההקלטה שלי" />
      )}

      {/* DTW Pedagogical Scoring Results */}
      {result && resultTier && (
        <View
          testID="voice-result-card"
          accessibilityLiveRegion="polite"
          style={[
            styles.resultCard,
            resultTier === 'excellent'
              ? styles.excellentCard
              : resultTier === 'good'
              ? styles.goodCard
              : styles.retryCard,
          ]}
        >
          <Text
            testID="voice-result-tier"
            style={[
              styles.resultTitle,
              resultTier === 'excellent'
                ? styles.excellentTitle
                : resultTier === 'good'
                ? styles.goodTitle
                : styles.retryTitle,
            ]}
          >
            {resultTier === 'excellent'
              ? '👏 ביצוע מצוין!'
              : resultTier === 'good'
              ? '✓ עברת בהצלחה!'
              : '💪 כמעט! ננסה שוב'}
          </Text>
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
          <Text style={styles.feedbackText}>{result.feedbackHebrew}</Text>
          {distinctHint && (
            <View
              testID="voice-refinement-hint"
              style={[
                styles.hintBox,
                resultTier === 'good' ? styles.goodHintBox : styles.retryHintBox,
              ]}
            >
              <Text style={styles.hintText}>{distinctHint}</Text>
            </View>
          )}
          <Text style={styles.detailsText}>
            דיוק צליל {Math.round(result.pitchAccuracy)}% · דיוק קצב {Math.round(result.timingAccuracy)}%
            {result.xpEarned ? ` · +${result.xpEarned} נקודות XP` : ''}
          </Text>
        </View>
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
  controls: { flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: theme.spacing.xs },
  compactRecordButton: { minWidth: 120, paddingHorizontal: theme.spacing.sm },
  recordButton: {
    minWidth: 190,
    minHeight: 52,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.lg,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  recordButtonActive: {
    backgroundColor: theme.colors.error,
    shadowColor: theme.colors.error,
  },
  recordButtonDisabled: {
    opacity: 0.5,
  },
  recordButtonText: {
    color: theme.colors.textOnPrimary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.md,
    fontWeight: '700',
  },
  stopButtonText: { color: theme.colors.textInverse },
  helperText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fonts.regular,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
  },
  errorText: {
    color: theme.colors.error,
    fontFamily: theme.typography.fonts.regular,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
  },
  resultCard: {
    width: '100%',
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1.5,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
    alignItems: 'center',
  },
  excellentCard: {
    backgroundColor: theme.colors.successLight,
    borderColor: theme.colors.success,
  },
  goodCard: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
  },
  retryCard: {
    backgroundColor: theme.colors.errorLight,
    borderColor: theme.colors.error,
  },
  resultTitle: {
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.md,
    fontWeight: '700',
    writingDirection: 'rtl',
    textAlign: 'center',
  },
  excellentTitle: { color: theme.colors.successDark },
  goodTitle: { color: theme.colors.primaryDark },
  retryTitle: { color: theme.colors.errorDark },
  scoreText: {
    fontSize: 34,
    fontWeight: '800',
    marginVertical: theme.spacing.xs,
  },
  excellentScore: { color: theme.colors.successDark },
  goodScore: { color: theme.colors.primaryDark },
  retryScore: { color: theme.colors.errorDark },
  feedbackText: {
    color: theme.colors.textPrimary,
    fontFamily: theme.typography.fonts.regular,
    writingDirection: 'rtl',
    textAlign: 'center',
  },
  hintBox: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    marginTop: theme.spacing.sm,
  },
  goodHintBox: { borderColor: theme.colors.primarySoft },
  retryHintBox: { borderColor: '#FECDD3' },
  hintText: {
    color: theme.colors.textPrimary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.sm,
    writingDirection: 'rtl',
    textAlign: 'center',
  },
  detailsText: {
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fonts.regular,
    fontSize: theme.typography.sizes.xs,
    marginTop: theme.spacing.sm,
    writingDirection: 'rtl',
    textAlign: 'center',
  },
});
