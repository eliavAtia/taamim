import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  AudioEngineScoreResponse,
  ChallengeMode,
  FeedbackTier,
  PitchPoint,
  PrimaryScoringIssue,
  ReferenceVariantContour,
  ScoringPenalties,
} from '@taamim/shared-types';

export class EvaluateAudioBodyDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  referenceRecordingId?: string;

  @IsOptional()
  @IsString()
  tropeId?: string;

  @IsOptional()
  @IsIn(['guided', 'free_word'])
  challengeMode?: ChallengeMode;

  @IsOptional()
  @IsString()
  customWordHebrew?: string;
}

export interface SiblingReferenceRecord {
  id: string;
  tonicF0: number;
  pitchDataJson: string | any;
  recordingType?: string;
}

export interface AdditiveScoreMetadata {
  challengeMode?: ChallengeMode;
  feedbackTier?: FeedbackTier;
  primaryIssue?: PrimaryScoringIssue | null;
  refinementHintHebrew?: string | null;
  matchedVariantId?: string | null;
  matchedVariantIndex?: number | null;
  rawDtwScore?: number | null;
  penalties?: ScoringPenalties | null;
}

export function parsePitchData(raw: any): any {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function toVariantContour(
  rawContour: any,
  fallbackId?: string,
  fallbackTonicF0?: number,
): ReferenceVariantContour | null {
  if (Array.isArray(rawContour)) {
    if (!rawContour.length) return null;
    return {
      ...(fallbackId ? { id: fallbackId } : {}),
      ...(typeof fallbackTonicF0 === 'number' ? { tonicF0Hz: fallbackTonicF0 } : {}),
      points: rawContour as PitchPoint[],
    };
  }
  if (rawContour && typeof rawContour === 'object' && Array.isArray(rawContour.points) && rawContour.points.length) {
    const id = rawContour.id ?? rawContour.variantId ?? fallbackId;
    const tonic = rawContour.tonicF0Hz ?? fallbackTonicF0;
    return {
      ...(id ? { id: String(id) } : {}),
      ...(typeof tonic === 'number' ? { tonicF0Hz: tonic } : {}),
      points: rawContour.points as PitchPoint[],
    };
  }
  return null;
}

/**
 * Builds the Python `/api/v1/score-attempt` payload while preserving the legacy
 * single-contour request shape unless multiple variants are configured.
 */
export function buildScoringRequestPayload(
  userContour: any,
  primaryContour: any,
  primaryId: string,
  primaryTonicF0: number,
  siblingRecords: SiblingReferenceRecord[] = [],
  tropeId?: string,
  challengeMode?: ChallengeMode,
) {
  let referenceContours: ReferenceVariantContour[] | undefined;

  if (
    primaryContour &&
    typeof primaryContour === 'object' &&
    !Array.isArray(primaryContour) &&
    Array.isArray(primaryContour.variants)
  ) {
    const extracted = primaryContour.variants
      .map((entry: any) => toVariantContour(entry, undefined, primaryTonicF0))
      .filter((entry: ReferenceVariantContour | null): entry is ReferenceVariantContour => entry !== null);
    if (extracted.length > 0) {
      referenceContours = extracted;
    }
  } else if (
    Array.isArray(primaryContour) &&
    primaryContour.length > 0 &&
    primaryContour[0] &&
    typeof primaryContour[0] === 'object' &&
    Array.isArray(primaryContour[0].points)
  ) {
    const extracted = primaryContour
      .map((entry: any) => toVariantContour(entry, undefined, primaryTonicF0))
      .filter((entry: ReferenceVariantContour | null): entry is ReferenceVariantContour => entry !== null);
    if (extracted.length > 0) {
      referenceContours = extracted;
    }
  }

  if (siblingRecords.length > 0) {
    const baseVariant = toVariantContour(primaryContour, primaryId, primaryTonicF0);
    const extras = siblingRecords
      .map((record) => toVariantContour(parsePitchData(record.pitchDataJson), record.id, record.tonicF0))
      .filter((entry: ReferenceVariantContour | null): entry is ReferenceVariantContour => entry !== null);

    if (extras.length > 0) {
      const merged = [...(referenceContours ?? (baseVariant ? [baseVariant] : [])), ...extras];
      if (merged.length > 0) {
        referenceContours = merged;
      }
    }
  }

  return {
    userContour,
    referenceContour: primaryContour,
    referenceTonicF0: primaryTonicF0,
    ...(referenceContours && referenceContours.length > 0 ? { referenceContours } : {}),
    ...(tropeId && (challengeMode === 'free_word' || (referenceContours && referenceContours.length > 0))
      ? { tropeId }
      : {}),
    ...(challengeMode ? { challengeMode } : {}),
  };
}

/**
 * Extracts optional tiered feedback and diagnostic fields from Python engine responses,
 * omitting undefined keys to preserve strict backward compatibility.
 */
export function extractAdditiveScoreMetadata(
  engineData: Partial<AudioEngineScoreResponse> & { tier?: FeedbackTier },
): AdditiveScoreMetadata {
  const result: AdditiveScoreMetadata = {};
  if (engineData.challengeMode === 'guided' || engineData.challengeMode === 'free_word') {
    result.challengeMode = engineData.challengeMode;
  }
  const tier = engineData.feedbackTier ?? engineData.tier;
  if (tier === 'excellent' || tier === 'good' || tier === 'retry') {
    result.feedbackTier = tier;
  }

  if (engineData.primaryIssue !== undefined) {
    result.primaryIssue =
      engineData.primaryIssue === 'insufficient_voice'
        ? 'too_short'
        : engineData.primaryIssue;
  }
  if (engineData.refinementHintHebrew !== undefined) {
    result.refinementHintHebrew = engineData.refinementHintHebrew;
  }
  if (engineData.matchedVariantId !== undefined) {
    result.matchedVariantId = engineData.matchedVariantId;
  }
  if (engineData.matchedVariantIndex !== undefined) {
    result.matchedVariantIndex = engineData.matchedVariantIndex;
  }
  if (engineData.rawDtwScore !== undefined) {
    result.rawDtwScore = engineData.rawDtwScore;
  }
  if (engineData.penalties !== undefined) {
    result.penalties = engineData.penalties;
  }

  return result;
}
