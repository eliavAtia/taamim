/**
 * Audio DSP & Pitch Processing Types
 */

export type FeedbackTier = 'excellent' | 'good' | 'retry';

export type PrimaryScoringIssue =
  | 'pitch'
  | 'direction'
  | 'range'
  | 'alignment'
  | 'too_short';

export interface ScoringPenalties {
  direction?: number;
  range?: number;
  warp?: number;
  rawWarp?: number;
}

export interface PitchPoint {
  timestampMs: number;
  f0Hz: number;          // Fundamental frequency in Hz (0 if unvoiced/silent)
  semitoneRel: number;   // Semitone relative to baseline tonic F0: 12 * log2(f0 / tonicF0)
  confidence: number;    // Detection probability (0.0 - 1.0)
  isVoiced: boolean;
}

export interface PitchContourData {
  tonicF0Hz: number;     // Median F0 baseline used as the key anchor
  durationMs: number;
  sampleRate: number;
  points: PitchPoint[];
}

export interface ReferenceVariantContour {
  id?: string;
  variantId?: string;
  labelHebrew?: string;
  labelEnglish?: string;
  tonicF0Hz?: number;
  points: PitchPoint[];
}

export interface AudioEngineScoreRequest {
  userContour: Partial<PitchContourData> & { points: PitchPoint[] };
  referenceContour?: PitchContourData | PitchPoint[] | { variants: ReferenceVariantContour[] } | ReferenceVariantContour[];
  referenceContours?: ReferenceVariantContour[];
  referenceTonicF0?: number | null;
  tropeId?: string;
  wordHebrew?: string;
}

export interface AudioEngineScoreResponse {
  dtwDistance: number;
  accuracyScore: number;
  pitchAccuracy: number;
  timingAccuracy: number;
  isPassed: boolean;
  feedbackHebrew: string;
  tier?: FeedbackTier;
  feedbackTier?: FeedbackTier;
  primaryIssue?: PrimaryScoringIssue | 'insufficient_voice' | null;
  refinementHintHebrew?: string | null;
  matchedVariantId?: string | null;
  matchedVariantIndex?: number | null;
  rawDtwScore?: number | null;
  penalties?: ScoringPenalties | null;
}

export interface AttemptEvaluationResponse {
  attemptId: string;
  accuracyScore: number;
  pitchAccuracy: number;
  timingAccuracy: number;
  isPassed: boolean;
  feedbackHebrew: string;
  xpEarned: number;
  userContour: {
    points: PitchPoint[];
    tonicF0Hz: number;
    durationMs: number;
  };
  feedbackTier?: FeedbackTier;
  primaryIssue?: PrimaryScoringIssue | null;
  refinementHintHebrew?: string | null;
  matchedVariantId?: string | null;
  matchedVariantIndex?: number | null;
  rawDtwScore?: number | null;
  penalties?: ScoringPenalties | null;
}

export interface DTWAnalysisRequest {
  userRecordingUrl?: string;
  referenceRecordingId: string;
}

export interface DTWAnalysisResponse {
  overallScore: number;       // 0 to 100 accuracy score
  pitchDistance: number;      // Raw DTW normalized distance
  pitchAccuracy: number;      // 0 to 100 percentage
  timingAccuracy: number;     // 0 to 100 percentage
  isPassed: boolean;          // True if overallScore >= threshold (typically 65)
  feedbackHebrew: string;     // e.g. "מצוין! סלסול מרוקאי מדויק ומלוטש להפליא!"
  userTonicF0: number;
  referenceTonicF0: number;
  userPitchContour: PitchPoint[];
  referencePitchContour: PitchPoint[];
  feedbackTier?: FeedbackTier;
  primaryIssue?: PrimaryScoringIssue | null;
  refinementHintHebrew?: string | null;
  matchedVariantId?: string | null;
  matchedVariantIndex?: number | null;
  rawDtwScore?: number | null;
  penalties?: ScoringPenalties | null;
}
