import type { FeedbackTier } from './audio';

export type SkillChannel = 'visual' | 'auditory' | 'expressive';

export type ChannelRetryCounts = Record<SkillChannel, number>;

export interface SkippedSessionChannel {
  tropeId: string;
  channel: SkillChannel;
}

/** FSRS discrete recall ratings: 1=Again, 2=Hard, 3=Good, 4=Easy */
export type FsrsRating = 1 | 2 | 3 | 4;

export interface FsrsCardState {
  stability: number;
  difficulty: number;
  lastReviewAt: string | null;
  reps: number;
  lapses: number;
}

export interface BktSkillState {
  pKnown: number;
  pInit: number;
  pTransit: number;
  pSlip: number;
  pGuess: number;
  attempts: number;
}

export interface ChannelSkillState {
  bkt: BktSkillState;
  fsrs: FsrsCardState;
}

export interface ExpressiveSkillState extends ChannelSkillState {
  lastPrimaryIssue?: string | null;
}

export interface LearnerTaamState {
  tropeId: string;
  visual: ChannelSkillState;
  auditory: ChannelSkillState;
  expressive: ExpressiveSkillState;
  consecutiveRetries: number;
  channelRetries?: ChannelRetryCounts;
}

/** Counts how often `chosen` was picked when `target` was presented. */
export type ConfusionMatrix = Record<string, Record<string, number>>;

export type SessionMode = 'introduce_new' | 'unit_focus' | 'review_past' | 'mixed';

export type AdaptiveSourcePool = 'new' | 'unit' | 'past';

export type AdaptiveGameType =
  | 'intro_card'
  | 'symbol_tap'
  | 'match_tropes'
  | 'word_spotter'
  | 'find_all_in_verse'
  | 'complete_sequence'
  | 'ear_recognition'
  | 'listen_word'
  | 'trope_contrast'
  | 'guided_chant'
  | 'read_word'
  | 'free_word';

export type AdaptiveExercisePhase = 'warmup' | 'focus' | 'interleave' | 'closing';

export interface AdaptiveExercise {
  id: string;
  tropeId: string;
  gameType: AdaptiveGameType;
  contrastTropeId?: string;
  phase: AdaptiveExercisePhase;
  isScaffold?: boolean;
  isCombo?: boolean;
  comboParts?: string[];
  sourcePool?: AdaptiveSourcePool;
  optionCount?: number;
  distractorIds?: string[];
}

export interface LearnerAdaptiveState {
  version: 1;
  taamim: Record<string, LearnerTaamState>;
  /** Backward-compatible mirror of auditoryConfusionMatrix for existing consumers. */
  confusionMatrix: ConfusionMatrix;
  visualConfusionMatrix: ConfusionMatrix;
  auditoryConfusionMatrix: ConfusionMatrix;
  updatedAt: string;
}

export interface AdaptiveAttemptOutcome {
  tropeId: string;
  gameType: AdaptiveGameType;
  isCorrect?: boolean;
  feedbackTier?: FeedbackTier;
  primaryIssue?: string | null;
  isTechnicalError?: boolean;
  responseTimeMs?: number;
  chosenTropeId?: string;
  contrastTropeId?: string;
  optionCount?: number;
  accuracyScore?: number;
}

export interface AntiFrustrationAction {
  action: 'technical_retry' | 'stay_with_hint' | 'offer_scaffold' | 'allow_skip_and_requeue';
  penalize: boolean;
  scaffoldGame?: AdaptiveGameType;
  scaffoldTropeId?: string;
  comboParts?: string[];
  cooldownChannel?: SkillChannel;
  messageHebrew: string;
}

export interface AdaptiveSessionOptions {
  length?: number;
  freeWordUnlocked?: boolean;
  recentSessionAccuracy?: number;
  now?: Date;
  rng?: () => number;
  sessionMode?: SessionMode;
  targetNewTropeId?: string;
  unitItemIds?: string[];
  pastItemIds?: string[];
  comboDefinitions?: Record<string, string[]>;
  cooldownChannelsByTrope?: Record<string, SkillChannel[]>;
  skippedInSession?: SkippedSessionChannel[];
}

export type GenerateAdaptiveSessionOptions = AdaptiveSessionOptions;
