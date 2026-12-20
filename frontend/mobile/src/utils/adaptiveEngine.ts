import type {
  AdaptiveAttemptOutcome,
  AdaptiveExercise,
  AdaptiveGameType,
  AdaptiveSessionOptions,
  AdaptiveSourcePool,
  AntiFrustrationAction,
  BktSkillState,
  ChannelRetryCounts,
  ChannelSkillState,
  ConfusionMatrix,
  ExpressiveSkillState,
  FsrsCardState,
  FsrsRating,
  LearnerAdaptiveState,
  LearnerTaamState,
  SkillChannel,
} from '@taamim/shared-types';
import { canonicalizeTropeName } from './lessonBuilder';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const FSRS_FACTOR = 19 / 81;
const FSRS_DECAY = -0.5;
const FSRS_DEFAULT_DIFFICULTY = 5.28;
const FSRS_INIT_STABILITY: Record<FsrsRating, number> = {
  1: 0.4,
  2: 1.2,
  3: 3.1,
  4: 7.5,
};

/** Explicit mapping of all 12 discovered Taamim mini-games to their 3 skill channels. */
export const GAME_TYPE_CHANNEL: Record<AdaptiveGameType, SkillChannel> = {
  intro_card: 'visual',
  symbol_tap: 'visual',
  match_tropes: 'visual',
  word_spotter: 'visual',
  find_all_in_verse: 'visual',
  complete_sequence: 'visual',
  ear_recognition: 'auditory',
  listen_word: 'auditory',
  trope_contrast: 'auditory',
  guided_chant: 'expressive',
  read_word: 'expressive',
  free_word: 'expressive',
};

const CANONICAL_PRIOR_KEY_ALIASES: Record<string, string> = {
  SHENEY_GERISHIN: 'שני גרשיים',
  TALSHA: 'תלשא',
  ZAKEF_KATON: 'זקף קטן',
  REVIA: 'רביע',
  SOF_PASUK: 'סוף פסוק',
  MAARICH: 'מאריך',
  TARHA: 'טרחא',
  ATNAH: 'אתנח',
  'seed-taam-maarich': 'מאריך',
  'seed-taam-tarha': 'טרחא',
  'seed-taam-atnah': 'אתנח',
  'seed-taam-sof-pasuk': 'סוף פסוק',
  'seed-taam-zaqef-qaton': 'זקף קטן',
  'seed-taam-revia': 'רביע',
  'seed-taam-talsha': 'תלשא',
  'seed-taam-shnei-gerishin': 'שני גרשיים',
};

/** Symmetric melodic-similarity priors for known confusable cantillation pairs. */
export const DEFAULT_CONFUSION_PRIORS: Record<string, Record<string, number>> = {
  'שני גרשיים': { 'תלשא': 0.85, 'אזלא גריש': 0.5 },
  'תלשא': { 'שני גרשיים': 0.85, 'זקף קטן': 0.4 },
  'מאריך': { 'טרחא': 0.75, 'שופר הולך': 0.35 },
  'טרחא': { 'מאריך': 0.75, 'תביר': 0.4 },
  'אתנח': { 'סוף פסוק': 0.65, 'רביע': 0.45 },
  'סוף פסוק': { 'אתנח': 0.65 },
  'זקף קטן': { 'רביע': 0.6, 'תלשא': 0.4 },
  'רביע': { 'זקף קטן': 0.6, 'אתנח': 0.45 },
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizePriorKey(tropeId: string): string {
  const trimmed = tropeId.trim();
  if (CANONICAL_PRIOR_KEY_ALIASES[trimmed]) {
    return CANONICAL_PRIOR_KEY_ALIASES[trimmed];
  }
  return canonicalizeTropeName(trimmed);
}

export function getChannelForGameType(gameType: AdaptiveGameType): SkillChannel {
  return GAME_TYPE_CHANNEL[gameType];
}

export function canRunExpressive(taam: LearnerTaamState): boolean {
  return taam.auditory.bkt.pKnown >= 0.7;
}

export function needsExpressiveRampUp(taam: LearnerTaamState): boolean {
  return (
    taam.expressive.bkt.pKnown < 0.35 ||
    (isFsrsCardReviewed(taam.expressive.fsrs) && taam.expressive.fsrs.stability < 0.5) ||
    Boolean(taam.expressive.lastPrimaryIssue)
  );
}

function isExpressiveCappedInSlot(
  tropeId: string,
  taam: LearnerTaamState,
  phase: AdaptiveExercise['phase'],
  exercises: AdaptiveExercise[],
): boolean {
  if (!needsExpressiveRampUp(taam)) {
    return false;
  }
  if (
    phase === 'focus' &&
    exercises.some(
      (ex) =>
        ex.phase === 'focus' &&
        ex.tropeId === tropeId &&
        getChannelForGameType(ex.gameType) === 'expressive',
    )
  ) {
    return true;
  }
  const prev = exercises[exercises.length - 1];
  return Boolean(
    prev && prev.tropeId === tropeId && getChannelForGameType(prev.gameType) === 'expressive',
  );
}

function pickNextDiverseProfile(
  rankedCandidates: ItemProfile[],
  exercises: AdaptiveExercise[],
  excludeIds?: Set<string>,
): ItemProfile | undefined {
  if (rankedCandidates.length === 0) return undefined;
  const prev1 = exercises[exercises.length - 1]?.tropeId;
  const prev2 = exercises[exercises.length - 2]?.tropeId;

  const filtered =
    excludeIds && excludeIds.size > 0
      ? rankedCandidates.filter((p) => !excludeIds.has(p.tropeId))
      : rankedCandidates;
  const primaryPool = filtered.length > 0 ? filtered : rankedCandidates;

  // Tier 1: avoid both of the previous 2 slots.
  const tier1 = primaryPool.find((p) => p.tropeId !== prev1 && p.tropeId !== prev2);
  if (tier1) return tier1;

  // Tier 2: strictly avoid the immediately preceding slot.
  const tier2 = primaryPool.find((p) => p.tropeId !== prev1);
  if (tier2) return tier2;

  // Tier 3: broaden across full ranked candidates to avoid repeating prev1 if any other exists.
  const tier3 = rankedCandidates.find((p) => p.tropeId !== prev1);
  if (tier3) return tier3;

  return primaryPool[0];
}

export function getConfusionPrior(tropeA: string, tropeB: string): number {
  const a = normalizePriorKey(tropeA);
  const b = normalizePriorKey(tropeB);
  if (!a || !b || a === b) return 0;
  return DEFAULT_CONFUSION_PRIORS[a]?.[b] ?? DEFAULT_CONFUSION_PRIORS[b]?.[a] ?? 0;
}

export function createInitialFsrsCard(): FsrsCardState {
  return {
    stability: 0,
    difficulty: FSRS_DEFAULT_DIFFICULTY,
    lastReviewAt: null,
    reps: 0,
    lapses: 0,
  };
}

function defaultOptionCountForGame(channel: SkillChannel, gameType?: AdaptiveGameType): number {
  if (channel === 'visual') {
    if (gameType === 'word_spotter' || gameType === 'find_all_in_verse') return 3;
    return 4;
  }
  if (channel === 'auditory') {
    if (gameType === 'trope_contrast') return 2;
    if (gameType === 'listen_word') return 3;
    return 4;
  }
  return 4;
}

export function createInitialBktState(
  channel: SkillChannel,
  options?: { optionCount?: number; gameType?: AdaptiveGameType },
): BktSkillState {
  if (channel === 'visual') {
    const k = Math.max(2, options?.optionCount ?? defaultOptionCountForGame('visual', options?.gameType));
    return {
      pKnown: 0.2,
      pInit: 0.2,
      pTransit: 0.14,
      pSlip: 0.1,
      pGuess: 1 / k,
      attempts: 0,
    };
  }
  if (channel === 'auditory') {
    const k = Math.max(2, options?.optionCount ?? defaultOptionCountForGame('auditory', options?.gameType));
    return {
      pKnown: 0.2,
      pInit: 0.2,
      pTransit: 0.12,
      pSlip: 0.1,
      pGuess: 1 / k,
      attempts: 0,
    };
  }
  return {
    pKnown: 0.1,
    pInit: 0.1,
    pTransit: 0.12,
    pSlip: 0.1,
    pGuess: options?.gameType === 'free_word' ? 0.02 : 0.05,
    attempts: 0,
  };
}

const SKILL_CHANNELS: SkillChannel[] = ['visual', 'auditory', 'expressive'];

const CHANNEL_LABELS_HE: Record<SkillChannel, string> = {
  visual: 'עין',
  auditory: 'אוזן',
  expressive: 'פה',
};

function isValidSkillChannel(value: unknown): value is SkillChannel {
  return value === 'visual' || value === 'auditory' || value === 'expressive';
}

function createInitialChannelRetries(): ChannelRetryCounts {
  return { visual: 0, auditory: 0, expressive: 0 };
}

function sanitizeRetryCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function getTaamChannelRetries(taam: LearnerTaamState): ChannelRetryCounts {
  const raw = taam.channelRetries;
  return {
    visual: sanitizeRetryCount(raw?.visual),
    auditory: sanitizeRetryCount(raw?.auditory),
    expressive: sanitizeRetryCount(raw?.expressive),
  };
}

export function getChannelRetryCount(
  state: LearnerAdaptiveState,
  tropeId: string,
  channel: SkillChannel,
): number {
  return getTaamChannelRetries(getOrCreateTaamState(state, tropeId))[channel];
}

export function resetSessionRetries(state: LearnerAdaptiveState): LearnerAdaptiveState {
  const nextTaamim: Record<string, LearnerTaamState> = {};
  for (const [tropeId, taam] of Object.entries(state.taamim)) {
    nextTaamim[tropeId] = {
      ...taam,
      expressive: {
        ...taam.expressive,
        lastPrimaryIssue: null,
      },
      consecutiveRetries: 0,
      channelRetries: createInitialChannelRetries(),
    };
  }
  return {
    ...state,
    taamim: nextTaamim,
  };
}

export type SessionCooldownMap = Record<string, SkillChannel[] | Set<SkillChannel>>;

export function normalizeSessionCooldowns(
  options?: Pick<AdaptiveSessionOptions, 'cooldownChannelsByTrope' | 'skippedInSession'>,
): Record<string, Set<SkillChannel>> {
  const normalized: Record<string, Set<SkillChannel>> = {};
  const add = (tropeId: string, channel: unknown) => {
    const key = typeof tropeId === 'string' ? tropeId.trim() : '';
    if (!key || !isValidSkillChannel(channel)) return;
    if (!normalized[key]) {
      normalized[key] = new Set<SkillChannel>();
    }
    normalized[key].add(channel);
  };

  if (options?.cooldownChannelsByTrope && typeof options.cooldownChannelsByTrope === 'object') {
    for (const [tropeId, channels] of Object.entries(options.cooldownChannelsByTrope)) {
      if (!Array.isArray(channels)) continue;
      for (const ch of channels) {
        add(tropeId, ch);
      }
    }
  }

  if (Array.isArray(options?.skippedInSession)) {
    for (const entry of options.skippedInSession) {
      if (!entry || typeof entry !== 'object') continue;
      add(entry.tropeId, entry.channel);
    }
  }

  return normalized;
}

export function getCooldownChannelsForTrope(
  tropeId: string,
  cooldowns?: SessionCooldownMap,
): SkillChannel[] {
  if (!cooldowns) return [];
  const entry = cooldowns[tropeId];
  if (!entry) return [];
  if (entry instanceof Set) {
    return SKILL_CHANNELS.filter((ch) => entry.has(ch));
  }
  if (Array.isArray(entry)) {
    const set = new Set(entry.filter(isValidSkillChannel));
    return SKILL_CHANNELS.filter((ch) => set.has(ch));
  }
  return [];
}

export function isChannelInCooldown(
  tropeId: string,
  channel: SkillChannel,
  cooldowns?: SessionCooldownMap,
): boolean {
  if (!cooldowns) return false;
  const entry = cooldowns[tropeId];
  if (!entry) return false;
  if (entry instanceof Set) {
    return entry.has(channel);
  }
  return Array.isArray(entry) && entry.includes(channel);
}

export function hasAnyChannelInCooldown(
  tropeId: string,
  cooldowns?: SessionCooldownMap,
): boolean {
  if (!cooldowns) return false;
  const entry = cooldowns[tropeId];
  if (!entry) return false;
  if (entry instanceof Set) {
    return entry.size > 0;
  }
  return Array.isArray(entry) && entry.some(isValidSkillChannel);
}

export function updateSessionCooldowns(
  prevCooldowns: Record<string, SkillChannel[]>,
  nextState: LearnerAdaptiveState,
  outcome: AdaptiveAttemptOutcome,
): Record<string, SkillChannel[]> {
  if (outcome.primaryIssue === 'too_short' || outcome.isTechnicalError) {
    return prevCooldowns;
  }
  const channel = getChannelForGameType(outcome.gameType);
  const retries = getChannelRetryCount(nextState, outcome.tropeId, channel);
  const currentSet = new Set(getCooldownChannelsForTrope(outcome.tropeId, prevCooldowns));
  const hadChannel = currentSet.has(channel);

  if (retries >= 3 && !hadChannel) {
    currentSet.add(channel);
    return {
      ...prevCooldowns,
      [outcome.tropeId]: SKILL_CHANNELS.filter((ch) => currentSet.has(ch)),
    };
  }
  if (retries === 0 && hadChannel) {
    currentSet.delete(channel);
    const next = { ...prevCooldowns };
    if (currentSet.size === 0) {
      delete next[outcome.tropeId];
    } else {
      next[outcome.tropeId] = SKILL_CHANNELS.filter((ch) => currentSet.has(ch));
    }
    return next;
  }
  return prevCooldowns;
}

export function createInitialTaamState(tropeId: string): LearnerTaamState {
  return {
    tropeId,
    visual: {
      bkt: createInitialBktState('visual'),
      fsrs: createInitialFsrsCard(),
    },
    auditory: {
      bkt: createInitialBktState('auditory'),
      fsrs: createInitialFsrsCard(),
    },
    expressive: {
      bkt: createInitialBktState('expressive'),
      fsrs: createInitialFsrsCard(),
      lastPrimaryIssue: null,
    },
    consecutiveRetries: 0,
    channelRetries: createInitialChannelRetries(),
  };
}

export function createInitialAdaptiveState(now: Date = new Date()): LearnerAdaptiveState {
  return {
    version: 1,
    taamim: {},
    confusionMatrix: {},
    visualConfusionMatrix: {},
    auditoryConfusionMatrix: {},
    updatedAt: now.toISOString(),
  };
}

export function getOrCreateTaamState(
  state: LearnerAdaptiveState,
  tropeId: string,
): LearnerTaamState {
  return state.taamim[tropeId] ?? createInitialTaamState(tropeId);
}

export function isFsrsCardReviewed(card: FsrsCardState): boolean {
  return Boolean(card.lastReviewAt && card.stability > 0 && card.reps > 0);
}

/** FSRS-4.5/5 power-law forgetting curve: R(t, S) = (1 + (19/81)*(t/S))^-0.5 */
export function fsrsRetrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return Math.pow(1 + FSRS_FACTOR * (elapsedDays / stability), FSRS_DECAY);
}

export function computeRetrievability(card: FsrsCardState, now: Date = new Date()): number {
  if (!isFsrsCardReviewed(card)) {
    return 0;
  }
  const reviewedAtMs = Date.parse(card.lastReviewAt as string);
  if (Number.isNaN(reviewedAtMs)) {
    return 0;
  }
  const elapsedDays = Math.max(0, (now.getTime() - reviewedAtMs) / MS_PER_DAY);
  return fsrsRetrievability(elapsedDays, card.stability);
}

export function updateBktMastery(
  prev: BktSkillState,
  isCorrect: boolean,
  options?: { pGuessOverride?: number; creditFactor?: number },
): BktSkillState {
  const L = clamp(prev.pKnown, 0.01, 0.995);
  const S = clamp(prev.pSlip, 0.01, 0.49);
  const G = clamp(options?.pGuessOverride ?? prev.pGuess, 0.01, 0.75);
  const T = clamp(prev.pTransit, 0.01, 0.5);
  const credit = clamp(options?.creditFactor ?? 1.0, 0, 1);

  const pPosterior = isCorrect
    ? (L * (1 - S)) / Math.max(1e-9, L * (1 - S) + (1 - L) * G)
    : (L * S) / Math.max(1e-9, L * S + (1 - L) * (1 - G));

  const effectivePost = L + credit * (pPosterior - L);
  const pKnown = clamp(effectivePost + (1 - effectivePost) * T, 0.01, 0.995);

  return {
    ...prev,
    pKnown,
    pGuess: G,
    attempts: prev.attempts + 1,
  };
}

export function updateFsrsCard(
  card: FsrsCardState,
  rating: FsrsRating,
  now: Date = new Date(),
  stabilityMultiplier: number = 1.0,
): FsrsCardState {
  // Mean-reverting difficulty update prevents "ease hell" across repeated lapses.
  const w6 = 0.85;
  const w7 = 0.08;
  const rawDifficulty = card.difficulty - w6 * (rating - 3);
  const nextDifficulty = clamp(w7 * FSRS_DEFAULT_DIFFICULTY + (1 - w7) * rawDifficulty, 1.0, 10.0);

  if (card.reps === 0 || !card.lastReviewAt || card.stability <= 0) {
    const initStability = clamp(FSRS_INIT_STABILITY[rating] * (rating >= 3 ? stabilityMultiplier : 1), 0.25, 365);
    return {
      stability: initStability,
      difficulty: nextDifficulty,
      lastReviewAt: now.toISOString(),
      reps: 1,
      lapses: rating === 1 ? 1 : 0,
    };
  }

  const r = computeRetrievability(card, now);
  let nextStability: number;
  let nextLapses = card.lapses;

  if (rating === 1) {
    nextLapses += 1;
    const forgetRetention = clamp(0.45 - 0.025 * nextDifficulty, 0.22, 0.45);
    nextStability = clamp(Math.max(0.25, card.stability * forgetRetention), 0.25, 365);
  } else {
    const gradePenalty = rating === 2 ? 0.55 : rating === 4 ? 1.4 : 1.0;
    const recallGain =
      Math.exp(1.05) *
      (11 - nextDifficulty) *
      Math.pow(card.stability, -0.18) *
      (Math.exp((1 - r) * 1.8) - 1) *
      gradePenalty;
    const floorGain = 0.08 * gradePenalty;
    nextStability = clamp(
      card.stability * (1 + Math.max(floorGain, recallGain)) * stabilityMultiplier,
      0.25,
      365,
    );
  }

  return {
    stability: nextStability,
    difficulty: nextDifficulty,
    lastReviewAt: now.toISOString(),
    reps: card.reps + 1,
    lapses: nextLapses,
  };
}

function lookupExistingTaamState(
  state: LearnerAdaptiveState,
  key: string,
): LearnerTaamState | undefined {
  if (state.taamim[key]) {
    return state.taamim[key];
  }
  const normalizedTarget = normalizePriorKey(key);
  if (!normalizedTarget) return undefined;
  for (const [storedKey, value] of Object.entries(state.taamim)) {
    if (normalizePriorKey(storedKey) === normalizedTarget) {
      return value;
    }
  }
  return undefined;
}

export function isComboItem(
  itemId: string,
  comboDefinitions?: Record<string, string[]>,
): boolean {
  if (!itemId) return false;
  if (itemId.startsWith('combo:')) return true;
  return Boolean(comboDefinitions && Object.prototype.hasOwnProperty.call(comboDefinitions, itemId));
}

export function resolveComboParts(
  itemId: string,
  comboDefinitions?: Record<string, string[]>,
): string[] | undefined {
  const configured = comboDefinitions?.[itemId];
  if (Array.isArray(configured) && configured.length > 0) {
    const cleaned = configured.map((p) => p.trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (itemId.startsWith('combo:')) {
    const parsed = itemId
      .slice('combo:'.length)
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  return undefined;
}

export function isComboEligible(
  state: LearnerAdaptiveState,
  itemId: string,
  comboDefinitions?: Record<string, string[]>,
): boolean {
  if (!isComboItem(itemId, comboDefinitions)) {
    return true;
  }
  const defined = comboDefinitions?.[itemId];
  if (!Array.isArray(defined) || defined.length === 0) {
    // Graceful fallback when comboDefinitions is omitted or has no explicit entry.
    return true;
  }
  return defined.every((part) => {
    const taam = lookupExistingTaamState(state, part);
    return Boolean(
      taam &&
        taam.visual.bkt.pKnown >= 0.65 &&
        taam.auditory.bkt.pKnown >= 0.65,
    );
  });
}

function getVisualMatrix(state: LearnerAdaptiveState): ConfusionMatrix {
  return state.visualConfusionMatrix ?? {};
}

function getAuditoryMatrix(state: LearnerAdaptiveState): ConfusionMatrix {
  return state.auditoryConfusionMatrix ?? state.confusionMatrix ?? {};
}

function getMinReviewedRetrievability(taam: LearnerTaamState, now: Date): number {
  const reviewedRs: number[] = [];
  if (isFsrsCardReviewed(taam.visual.fsrs)) {
    reviewedRs.push(computeRetrievability(taam.visual.fsrs, now));
  }
  if (isFsrsCardReviewed(taam.auditory.fsrs)) {
    reviewedRs.push(computeRetrievability(taam.auditory.fsrs, now));
  }
  if (isFsrsCardReviewed(taam.expressive.fsrs)) {
    reviewedRs.push(computeRetrievability(taam.expressive.fsrs, now));
  }
  return reviewedRs.length > 0 ? Math.min(...reviewedRs) : 0.5;
}

export function isInCooldown(
  state: LearnerAdaptiveState,
  tropeId: string,
  channel?: SkillChannel,
  sessionCooldowns?: SessionCooldownMap,
): boolean {
  if (sessionCooldowns !== undefined) {
    return channel
      ? isChannelInCooldown(tropeId, channel, sessionCooldowns)
      : hasAnyChannelInCooldown(tropeId, sessionCooldowns);
  }
  if (channel) {
    return getChannelRetryCount(state, tropeId, channel) >= 3;
  }
  return getOrCreateTaamState(state, tropeId).consecutiveRetries >= 3;
}

export function computeReviewPriority(
  state: LearnerAdaptiveState,
  itemId: string,
  poolIds: string[],
  now: Date = new Date(),
): number {
  const taam = getOrCreateTaamState(state, itemId);
  const r = getMinReviewedRetrievability(taam, now);
  const pL = Math.min(
    taam.visual.bkt.pKnown,
    taam.auditory.bkt.pKnown,
    taam.expressive.bkt.pKnown,
  );
  const visConf = getMaxConfusionForTrope(itemId, poolIds, getVisualMatrix(state)).score;
  const audConf = getMaxConfusionForTrope(itemId, poolIds, getAuditoryMatrix(state)).score;
  const confusionBoost = Math.min(0.4, Math.max(visConf, audConf) * 0.12);
  return (1 - r) * 0.6 + (1 - pL) * 0.4 + confusionBoost;
}

export function mapOutcomeToFsrsRating(outcome: AdaptiveAttemptOutcome): {
  rating: FsrsRating;
  isCorrect: boolean;
  creditFactor: number;
  stabilityMultiplier: number;
} {
  if (outcome.gameType === 'intro_card') {
    return { rating: 3, isCorrect: true, creditFactor: 0.5, stabilityMultiplier: 1.0 };
  }

  const channel = getChannelForGameType(outcome.gameType);
  if (channel === 'visual' || channel === 'auditory') {
    const isCorrect = outcome.isCorrect === true;
    if (!isCorrect) {
      return { rating: 1, isCorrect: false, creditFactor: 1.0, stabilityMultiplier: 1.0 };
    }
    const fast = typeof outcome.responseTimeMs === 'number' && outcome.responseTimeMs < 2500;
    return {
      rating: fast ? 4 : 3,
      isCorrect: true,
      creditFactor: 1.0,
      stabilityMultiplier: 1.0,
    };
  }

  const tier = outcome.feedbackTier ?? (outcome.isCorrect ? 'good' : 'retry');
  if (tier === 'excellent') {
    return {
      rating: 4,
      isCorrect: true,
      creditFactor: 1.0,
      stabilityMultiplier: outcome.gameType === 'free_word' ? 1.1 : 1.0,
    };
  }
  if (tier === 'good') {
    const hardThreshold =
      (outcome.gameType === 'guided_chant' || outcome.gameType === 'read_word') &&
      typeof outcome.accuracyScore === 'number' &&
      outcome.accuracyScore < 72;
    return {
      rating: hardThreshold ? 2 : 3,
      isCorrect: true,
      creditFactor: 0.7,
      stabilityMultiplier: 1.0,
    };
  }
  return { rating: 1, isCorrect: false, creditFactor: 1.0, stabilityMultiplier: 1.0 };
}

export function updateConfusionMatrix(
  matrix: ConfusionMatrix,
  targetTropeId: string,
  otherTropeId: string | undefined,
  delta: number,
  isCorrect: boolean,
): ConfusionMatrix {
  if (!otherTropeId || otherTropeId === targetTropeId) {
    return matrix;
  }

  const prevTargetRow = matrix[targetTropeId] ?? {};
  const prevValue = prevTargetRow[otherTropeId] ?? 0;
  const nextValue = isCorrect
    ? Math.max(0, Number((prevValue * 0.85 - 0.15).toFixed(4)))
    : Number((prevValue + delta).toFixed(4));

  if (nextValue === prevValue) {
    return matrix;
  }

  return {
    ...matrix,
    [targetTropeId]: {
      ...prevTargetRow,
      [otherTropeId]: nextValue,
    },
  };
}

export function pickDistractor(
  targetTropeId: string,
  candidateTropeIds: string[],
  confusionMatrix: ConfusionMatrix,
  priorAlpha: number = 1.5,
  rng: () => number = Math.random,
): string | null {
  const uniqueCandidates = Array.from(
    new Set(candidateTropeIds.filter((id) => id && id !== targetTropeId)),
  );
  if (uniqueCandidates.length === 0) {
    return null;
  }

  const targetRow = confusionMatrix[targetTropeId] ?? {};
  const weights = uniqueCandidates.map((candId) => {
    const observed = Math.max(0, targetRow[candId] ?? 0);
    const prior = getConfusionPrior(targetTropeId, candId);
    return observed + priorAlpha * prior + 0.15;
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) {
    return uniqueCandidates[0];
  }

  let threshold = clamp(rng(), 0, 0.999999) * totalWeight;
  for (let i = 0; i < uniqueCandidates.length; i += 1) {
    threshold -= weights[i];
    if (threshold <= 0) {
      return uniqueCandidates[i];
    }
  }
  return uniqueCandidates[uniqueCandidates.length - 1];
}

export function getMaxConfusionForTrope(
  tropeId: string,
  learnedTropeIds: string[],
  confusionMatrix: ConfusionMatrix,
): { partnerId?: string; score: number } {
  const row = confusionMatrix[tropeId] ?? {};
  let bestPartner: string | undefined;
  let bestScore = 0;
  for (const cand of learnedTropeIds) {
    if (!cand || cand === tropeId) continue;
    const score = row[cand] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestPartner = cand;
    }
  }
  return { partnerId: bestPartner, score: bestScore };
}

export function recordAdaptiveAttempt(
  state: LearnerAdaptiveState,
  outcome: AdaptiveAttemptOutcome,
  now: Date = new Date(),
): LearnerAdaptiveState {
  // Never penalize BKT, FSRS, or Confusion Matrices for technical/mic truncation issues.
  if (outcome.primaryIssue === 'too_short' || outcome.isTechnicalError) {
    return state;
  }

  const channel: SkillChannel = getChannelForGameType(outcome.gameType);
  const currentTaam = getOrCreateTaamState(state, outcome.tropeId);
  const { rating, isCorrect, creditFactor, stabilityMultiplier } = mapOutcomeToFsrsRating(outcome);

  const optionCount =
    outcome.optionCount ?? defaultOptionCountForGame(channel, outcome.gameType);
  const pGuessOverride =
    channel === 'visual' || channel === 'auditory'
      ? 1 / Math.max(2, optionCount)
      : outcome.gameType === 'free_word'
        ? 0.02
        : 0.05;

  let nextVisual: ChannelSkillState = currentTaam.visual;
  let nextAuditory: ChannelSkillState = currentTaam.auditory;
  let nextExpressive: ExpressiveSkillState = currentTaam.expressive;

  let nextVisualConfusion = getVisualMatrix(state);
  let nextAuditoryConfusion = getAuditoryMatrix(state);

  if (channel === 'visual') {
    nextVisual = {
      bkt: updateBktMastery(currentTaam.visual.bkt, isCorrect, {
        pGuessOverride,
        creditFactor,
      }),
      fsrs: updateFsrsCard(currentTaam.visual.fsrs, rating, now, stabilityMultiplier),
    };
    if (outcome.gameType !== 'intro_card') {
      nextVisualConfusion = updateConfusionMatrix(
        nextVisualConfusion,
        outcome.tropeId,
        outcome.chosenTropeId,
        1.0,
        isCorrect,
      );
    }
  } else if (channel === 'auditory') {
    nextAuditory = {
      bkt: updateBktMastery(currentTaam.auditory.bkt, isCorrect, {
        pGuessOverride,
        creditFactor,
      }),
      fsrs: updateFsrsCard(currentTaam.auditory.fsrs, rating, now, stabilityMultiplier),
    };
    if (outcome.gameType === 'trope_contrast') {
      const otherTrope = outcome.chosenTropeId ?? outcome.contrastTropeId;
      nextAuditoryConfusion = updateConfusionMatrix(
        nextAuditoryConfusion,
        outcome.tropeId,
        otherTrope,
        1.5,
        isCorrect,
      );
    } else {
      nextAuditoryConfusion = updateConfusionMatrix(
        nextAuditoryConfusion,
        outcome.tropeId,
        outcome.chosenTropeId,
        1.0,
        isCorrect,
      );
    }
  } else {
    nextExpressive = {
      bkt: updateBktMastery(currentTaam.expressive.bkt, isCorrect, {
        pGuessOverride,
        creditFactor,
      }),
      fsrs: updateFsrsCard(currentTaam.expressive.fsrs, rating, now, stabilityMultiplier),
      lastPrimaryIssue: isCorrect ? null : (outcome.primaryIssue ?? null),
    };

    // Successful free-word chanting provides a small positive auditory reinforcement bump.
    if (outcome.gameType === 'free_word' && isCorrect) {
      const auditoryBump = outcome.feedbackTier === 'excellent' ? 0.04 : 0.02;
      nextAuditory = {
        bkt: {
          ...currentTaam.auditory.bkt,
          pKnown: clamp(currentTaam.auditory.bkt.pKnown + auditoryBump, 0.01, 0.995),
        },
        fsrs:
          currentTaam.auditory.fsrs.reps > 0
            ? {
                ...currentTaam.auditory.fsrs,
                stability: clamp(currentTaam.auditory.fsrs.stability * 1.05, 0.25, 365),
              }
            : currentTaam.auditory.fsrs,
      };
    }
  }

  const prevChannelRetries = getTaamChannelRetries(currentTaam);
  const nextChannelRetries: ChannelRetryCounts = {
    ...prevChannelRetries,
    [channel]: isCorrect ? 0 : prevChannelRetries[channel] + 1,
  };
  const maxRetries = Math.max(
    nextChannelRetries.visual,
    nextChannelRetries.auditory,
    nextChannelRetries.expressive,
  );
  if (isCorrect && maxRetries === 0 && nextExpressive.lastPrimaryIssue) {
    nextExpressive = {
      ...nextExpressive,
      lastPrimaryIssue: null,
    };
  }

  const nextTaamState: LearnerTaamState = {
    tropeId: outcome.tropeId,
    visual: nextVisual,
    auditory: nextAuditory,
    expressive: nextExpressive,
    consecutiveRetries: maxRetries,
    channelRetries: nextChannelRetries,
  };

  return {
    version: 1,
    taamim: {
      ...state.taamim,
      [outcome.tropeId]: nextTaamState,
    },
    confusionMatrix: nextAuditoryConfusion,
    visualConfusionMatrix: nextVisualConfusion,
    auditoryConfusionMatrix: nextAuditoryConfusion,
    updatedAt: now.toISOString(),
  };
}

/**
 * 3-Channel Mastery Ladder:
 *   1. Visual first:    P(L_vis) < 0.65 -> symbol_tap / match_tropes / word_spotter
 *   2. Auditory next:   P(L_aud) < 0.70 -> ear_recognition / trope_contrast
 *   3. Expressive last: ONLY when P(L_aud) >= 0.70 -> guided_chant / read_word / free_word
 */
function selectFocusGameMode(
  taamState: LearnerTaamState,
  maxVisConfusion: number,
  maxAudConfusion: number,
  canContrast: boolean,
  freeWordUnlocked: boolean,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
): AdaptiveGameType {
  const pVis = taamState.visual.bkt.pKnown;
  const pAud = taamState.auditory.bkt.pKnown;
  const pExp = taamState.expressive.bkt.pKnown;
  const visCool = isChannelInCooldown(taamState.tropeId, 'visual', sessionCooldowns);
  const audCool = isChannelInCooldown(taamState.tropeId, 'auditory', sessionCooldowns);
  const expCool = isChannelInCooldown(taamState.tropeId, 'expressive', sessionCooldowns);

  if (pVis < 0.65 && !visCool) {
    if (pVis < 0.45) {
      return 'symbol_tap';
    }
    return canContrast && maxVisConfusion >= 1 ? 'match_tropes' : 'word_spotter';
  }
  if (pAud < 0.7 && !audCool) {
    return (pAud >= 0.45 || maxAudConfusion >= 2) && canContrast
      ? 'trope_contrast'
      : 'ear_recognition';
  }
  if (canRunExpressive(taamState) && !expCool) {
    if (pExp < 0.8 || needsExpressiveRampUp(taamState)) {
      return 'guided_chant';
    }
    if (freeWordUnlocked) {
      return 'free_word';
    }
    return 'read_word';
  }

  // Recovery selection when the primary channel is in session cooldown.
  if (!audCool) {
    return (pAud >= 0.45 || maxAudConfusion >= 1) && canContrast
      ? 'trope_contrast'
      : 'ear_recognition';
  }
  if (!visCool) {
    return canContrast && maxVisConfusion >= 1 ? 'match_tropes' : 'word_spotter';
  }
  return 'symbol_tap';
}

function resolveAllowedGameForItem(
  gameType: AdaptiveGameType,
  taam: LearnerTaamState,
  canContrast: boolean,
  isCombo: boolean,
  freeWordUnlocked: boolean,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  expressiveCapped: boolean = false,
): AdaptiveGameType {
  let candidate = gameType;
  const initialChannel = getChannelForGameType(candidate);

  if (initialChannel === 'expressive') {
    if (
      canRunExpressive(taam) &&
      !isChannelInCooldown(taam.tropeId, 'expressive', sessionCooldowns) &&
      !expressiveCapped
    ) {
      if (isCombo && candidate === 'free_word') {
        return 'guided_chant';
      }
      if (
        (candidate === 'read_word' || candidate === 'free_word') &&
        (taam.expressive.bkt.pKnown < 0.35 || needsExpressiveRampUp(taam))
      ) {
        return 'guided_chant';
      }
      return candidate;
    }
    // Blocked expressive (P(L_aud) < 0.70 gate, expressive cooldown, or ramp-up cap): recover via auditory/visual.
    const recoveryChannels: SkillChannel[] = ['auditory', 'visual'];
    for (const ch of recoveryChannels) {
      if (isChannelInCooldown(taam.tropeId, ch, sessionCooldowns)) continue;
      if (ch === 'auditory') {
        return !isCombo && canContrast && taam.auditory.bkt.pKnown >= 0.45
          ? 'trope_contrast'
          : 'ear_recognition';
      }
      return 'symbol_tap';
    }
    return 'symbol_tap';
  }

  if (
    isGameAllowedForItem(
      candidate,
      taam,
      isCombo,
      canContrast,
      freeWordUnlocked,
      sessionCooldowns,
      expressiveCapped,
    )
  ) {
    return candidate;
  }

  const fallbackOrder: SkillChannel[] =
    initialChannel === 'auditory'
      ? ['visual', 'expressive']
      : ['auditory', 'expressive'];
  for (const ch of fallbackOrder) {
    if (isChannelInCooldown(taam.tropeId, ch, sessionCooldowns)) continue;
    if (ch === 'expressive' && expressiveCapped) continue;
    for (const alt of getGamesForChannel(ch)) {
      if (
        isGameAllowedForItem(
          alt,
          taam,
          isCombo,
          canContrast,
          freeWordUnlocked,
          sessionCooldowns,
          expressiveCapped,
        )
      ) {
        return alt;
      }
    }
  }

  // Only reached when all unlocked channels are simultaneously in cooldown.
  return initialChannel === 'auditory' ? 'ear_recognition' : 'symbol_tap';
}

const VISUAL_GAMES: AdaptiveGameType[] = [
  'symbol_tap',
  'word_spotter',
  'match_tropes',
  'find_all_in_verse',
  'complete_sequence',
];
const AUDITORY_GAMES: AdaptiveGameType[] = [
  'ear_recognition',
  'listen_word',
  'trope_contrast',
];
const EXPRESSIVE_GAMES: AdaptiveGameType[] = [
  'guided_chant',
  'read_word',
  'free_word',
];

function getGamesForChannel(channel: SkillChannel): AdaptiveGameType[] {
  if (channel === 'visual') return VISUAL_GAMES;
  if (channel === 'auditory') return AUDITORY_GAMES;
  return EXPRESSIVE_GAMES;
}

function isGameAllowedForItem(
  gameType: AdaptiveGameType,
  taam: LearnerTaamState,
  isCombo: boolean,
  canContrast: boolean,
  freeWordUnlocked: boolean,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  expressiveCapped: boolean = false,
): boolean {
  const channel = getChannelForGameType(gameType);
  if (isChannelInCooldown(taam.tropeId, channel, sessionCooldowns)) {
    return false;
  }
  if (channel === 'expressive') {
    if (expressiveCapped || !canRunExpressive(taam)) {
      return false;
    }
    if (
      (gameType === 'read_word' || gameType === 'free_word') &&
      (taam.expressive.bkt.pKnown < 0.35 || needsExpressiveRampUp(taam))
    ) {
      return false;
    }
  }
  if (
    (gameType === 'trope_contrast' || gameType === 'match_tropes' || gameType === 'complete_sequence') &&
    (!canContrast || isCombo)
  ) {
    return false;
  }
  if (gameType === 'free_word' && (!freeWordUnlocked || isCombo || taam.expressive.bkt.pKnown < 0.8)) {
    return false;
  }
  return true;
}

function isSameContrastPair(
  aTrope: string,
  aContrast: string | undefined,
  bTrope: string,
  bContrast: string | undefined,
): boolean {
  if (!aContrast || !bContrast) return false;
  return (
    (aTrope === bTrope && aContrast === bContrast) ||
    (aTrope === bContrast && aContrast === bTrope)
  );
}

function pickClosingDistractor(
  state: LearnerAdaptiveState,
  targetTropeId: string,
  candidates: string[],
  confusionMatrix: ConfusionMatrix,
  rng: () => number,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
): string | null {
  const unique = Array.from(new Set(candidates.filter((id) => id && id !== targetTropeId)));
  if (unique.length === 0) return null;

  const nonCooldown = unique.filter((id) => !hasAnyChannelInCooldown(id, sessionCooldowns));
  const eligible = nonCooldown.length > 0 ? nonCooldown : unique;

  const calm = eligible.filter((id) => {
    const t = getOrCreateTaamState(state, id);
    return t.auditory.bkt.pKnown >= 0.5 || t.visual.bkt.pKnown >= 0.5;
  });
  const pool = calm.length > 0 ? calm : eligible;
  return pickDistractor(targetTropeId, pool, confusionMatrix, 0.25, rng);
}

function selectDueChannelGame(
  profile: ItemProfile,
  canContrast: boolean,
  freeWordUnlocked: boolean,
  usedGamesForTrope: Set<AdaptiveGameType>,
  phase: AdaptiveExercise['phase'],
  exercises: AdaptiveExercise[],
  sessionCooldowns: Record<string, Set<SkillChannel>>,
): AdaptiveGameType {
  const prevEx = exercises[exercises.length - 1];
  const visCool = isChannelInCooldown(profile.tropeId, 'visual', sessionCooldowns);
  const audCool = isChannelInCooldown(profile.tropeId, 'auditory', sessionCooldowns);
  const expCool = isChannelInCooldown(profile.tropeId, 'expressive', sessionCooldowns);
  const expCapped = isExpressiveCappedInSlot(profile.tropeId, profile.taam, phase, exercises);
  const expBlocked = expCool || expCapped;

  const dueChannels: Array<{ channel: SkillChannel; r: number }> = [];
  if (!visCool && profile.visReviewed && profile.rVis < 0.9) {
    dueChannels.push({ channel: 'visual', r: profile.rVis });
  }
  if (!audCool && profile.audReviewed && profile.rAud < 0.9) {
    dueChannels.push({ channel: 'auditory', r: profile.rAud });
  }
  if (!expBlocked && canRunExpressive(profile.taam) && profile.expReviewed && profile.rExp < 0.9) {
    dueChannels.push({ channel: 'expressive', r: profile.rExp });
  }

  let targetChannel: SkillChannel;
  if (dueChannels.length > 0) {
    dueChannels.sort((a, b) => a.r - b.r);
    targetChannel = dueChannels[0].channel;
  } else {
    const candidates: Array<{ channel: SkillChannel; p: number }> = [];
    if (!visCool) {
      candidates.push({ channel: 'visual', p: profile.taam.visual.bkt.pKnown });
    }
    if (!audCool) {
      candidates.push({ channel: 'auditory', p: profile.taam.auditory.bkt.pKnown });
    }
    if (!expBlocked && canRunExpressive(profile.taam)) {
      candidates.push({ channel: 'expressive', p: profile.taam.expressive.bkt.pKnown });
    }
    if (candidates.length === 0) {
      return 'ear_recognition';
    }
    candidates.sort((a, b) => a.p - b.p);
    targetChannel = candidates[0].channel;
  }

  const pickFrom = (games: AdaptiveGameType[]): AdaptiveGameType | undefined => {
    const allowed = games.filter((g) =>
      isGameAllowedForItem(
        g,
        profile.taam,
        profile.isCombo,
        canContrast,
        freeWordUnlocked,
        sessionCooldowns,
        expCapped,
      ),
    );
    const avoidsPrev = (g: AdaptiveGameType) =>
      !(prevEx && prevEx.tropeId === profile.tropeId && prevEx.gameType === g);
    return (
      allowed.find((g) => !usedGamesForTrope.has(g) && avoidsPrev(g)) ??
      allowed.find(avoidsPrev) ??
      allowed[0]
    );
  };

  const primary = pickFrom(getGamesForChannel(targetChannel));
  if (primary) return primary;
  const fallbackChannelOrder: SkillChannel[] = ['visual', 'auditory', 'expressive'];
  for (const ch of fallbackChannelOrder) {
    if (ch === targetChannel) continue;
    if (ch === 'expressive' && expBlocked) continue;
    const alt = pickFrom(getGamesForChannel(ch));
    if (alt) return alt;
  }
  return 'ear_recognition';
}

function deduplicateConsecutiveExercise(
  tropeId: string,
  desiredGame: AdaptiveGameType,
  initialContrast: string | undefined,
  taam: LearnerTaamState,
  isCombo: boolean,
  canContrast: boolean,
  freeWordUnlocked: boolean,
  contrastCandidates: string[],
  audMatrix: ConfusionMatrix,
  rng: () => number,
  exercises: AdaptiveExercise[],
  phase: AdaptiveExercise['phase'],
  state: LearnerAdaptiveState,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
): { gameType: AdaptiveGameType; contrastTropeId: string | undefined } {
  const expCapped = isExpressiveCappedInSlot(tropeId, taam, phase, exercises);
  const safeDesired = resolveAllowedGameForItem(
    desiredGame,
    taam,
    canContrast,
    isCombo,
    freeWordUnlocked,
    sessionCooldowns,
    expCapped,
  );
  let gameType = safeDesired;
  let contrastTropeId = initialContrast;

  const prev = exercises[exercises.length - 1];
  const resolveContrast = (excludeId?: string): string | undefined => {
    if (isCombo || !canContrast) return undefined;
    const pool = excludeId
      ? contrastCandidates.filter((id) => id !== tropeId && id !== excludeId)
      : contrastCandidates.filter((id) => id !== tropeId);
    if (pool.length === 0) return undefined;
    if (phase === 'closing') {
      const nonCooldown = pool.filter((id) => !hasAnyChannelInCooldown(id, sessionCooldowns));
      if (nonCooldown.length === 0) {
        return undefined;
      }
      return (
        pickClosingDistractor(state, tropeId, nonCooldown, audMatrix, rng, sessionCooldowns) ??
        undefined
      );
    }
    return pickDistractor(tropeId, pool, audMatrix, 1.5, rng) ?? undefined;
  };

  if (gameType === 'trope_contrast') {
    if (
      !contrastTropeId ||
      (phase === 'closing' && hasAnyChannelInCooldown(contrastTropeId, sessionCooldowns))
    ) {
      contrastTropeId = resolveContrast();
    }
    if (!contrastTropeId) {
      gameType = resolveAllowedGameForItem(
        'ear_recognition',
        taam,
        canContrast,
        isCombo,
        freeWordUnlocked,
        sessionCooldowns,
        expCapped,
      );
    }
  }

  const samePair =
    prev &&
    ((prev.tropeId === tropeId && prev.gameType === gameType) ||
      (prev.gameType === 'trope_contrast' &&
        gameType === 'trope_contrast' &&
        isSameContrastPair(prev.tropeId, prev.contrastTropeId, tropeId, contrastTropeId)));

  if (!samePair) {
    return { gameType, contrastTropeId };
  }

  // First try an alternate distractor for consecutive identical trope_contrast pairs.
  if (prev.gameType === 'trope_contrast' && gameType === 'trope_contrast') {
    const exclude = prev.tropeId === tropeId ? prev.contrastTropeId : prev.tropeId;
    const altDistractor = resolveContrast(exclude);
    if (altDistractor && !isSameContrastPair(prev.tropeId, prev.contrastTropeId, tropeId, altDistractor)) {
      return { gameType, contrastTropeId: altDistractor };
    }
  }

  // Otherwise rotate to another allowed game in the same channel, then complementary allowed channels.
  const currentChannel = getChannelForGameType(gameType);
  const channelOrder: SkillChannel[] = [
    currentChannel,
    ...(['visual', 'auditory', 'expressive'] as SkillChannel[]).filter((c) => c !== currentChannel),
  ];

  for (const ch of channelOrder) {
    for (const candidate of getGamesForChannel(ch)) {
      if (candidate === prev.gameType && prev.tropeId === tropeId) continue;
      if (
        !isGameAllowedForItem(
          candidate,
          taam,
          isCombo,
          canContrast,
          freeWordUnlocked,
          sessionCooldowns,
          expCapped,
        )
      ) {
        continue;
      }
      if (candidate === 'trope_contrast') {
        const exclude = prev.gameType === 'trope_contrast' && prev.tropeId === tropeId ? prev.contrastTropeId : undefined;
        const cId = resolveContrast(exclude);
        if (!cId) continue;
        if (prev.gameType === 'trope_contrast' && isSameContrastPair(prev.tropeId, prev.contrastTropeId, tropeId, cId)) {
          continue;
        }
        return { gameType: candidate, contrastTropeId: cId };
      }
      return { gameType: candidate, contrastTropeId: undefined };
    }
  }

  return { gameType, contrastTropeId };
}

interface ItemProfile {
  tropeId: string;
  taam: LearnerTaamState;
  rVis: number;
  rAud: number;
  rExp: number;
  visReviewed: boolean;
  audReviewed: boolean;
  expReviewed: boolean;
  minRetrievability: number;
  minMastery: number;
  maxVisConfusion: number;
  maxAudConfusion: number;
  maxConfusion: number;
  priority: number;
  isCombo: boolean;
  inCooldown: boolean;
}

function buildItemProfiles(
  state: LearnerAdaptiveState,
  itemIds: string[],
  comparisonPoolIds: string[],
  now: Date,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  comboDefinitions?: Record<string, string[]>,
): ItemProfile[] {
  const visMatrix = getVisualMatrix(state);
  const audMatrix = getAuditoryMatrix(state);

  return itemIds.map((tropeId) => {
    const taam = getOrCreateTaamState(state, tropeId);
    const visReviewed = isFsrsCardReviewed(taam.visual.fsrs);
    const audReviewed = isFsrsCardReviewed(taam.auditory.fsrs);
    const expReviewed = isFsrsCardReviewed(taam.expressive.fsrs);
    const rVis = computeRetrievability(taam.visual.fsrs, now);
    const rAud = computeRetrievability(taam.auditory.fsrs, now);
    const rExp = computeRetrievability(taam.expressive.fsrs, now);
    const minRetrievability = getMinReviewedRetrievability(taam, now);
    const minMastery = Math.min(
      taam.visual.bkt.pKnown,
      taam.auditory.bkt.pKnown,
      taam.expressive.bkt.pKnown,
    );
    const maxVisConfusion = getMaxConfusionForTrope(tropeId, comparisonPoolIds, visMatrix).score;
    const maxAudConfusion = getMaxConfusionForTrope(tropeId, comparisonPoolIds, audMatrix).score;
    const maxConfusion = Math.max(maxVisConfusion, maxAudConfusion);
    const confusionBoost = Math.min(0.4, maxConfusion * 0.12);
    const priority = (1 - minRetrievability) * 0.6 + (1 - minMastery) * 0.4 + confusionBoost;
    return {
      tropeId,
      taam,
      rVis,
      rAud,
      rExp,
      visReviewed,
      audReviewed,
      expReviewed,
      minRetrievability,
      minMastery,
      maxVisConfusion,
      maxAudConfusion,
      maxConfusion,
      priority,
      isCombo: isComboItem(tropeId, comboDefinitions),
      inCooldown: hasAnyChannelInCooldown(tropeId, sessionCooldowns),
    };
  });
}

function buildExerciseObject(
  id: string,
  tropeId: string,
  gameType: AdaptiveGameType,
  phase: AdaptiveExercise['phase'],
  extra?: {
    contrastTropeId?: string;
    sourcePool?: AdaptiveSourcePool;
    comboDefinitions?: Record<string, string[]>;
    optionCount?: number;
    distractorIds?: string[];
  },
): AdaptiveExercise {
  const combo = isComboItem(tropeId, extra?.comboDefinitions);
  const comboParts = combo ? resolveComboParts(tropeId, extra?.comboDefinitions) : undefined;
  return {
    id,
    tropeId,
    gameType,
    phase,
    ...(extra?.contrastTropeId ? { contrastTropeId: extra.contrastTropeId } : {}),
    ...(extra?.sourcePool ? { sourcePool: extra.sourcePool } : {}),
    ...(combo ? { isCombo: true, ...(comboParts ? { comboParts } : {}) } : {}),
    ...(typeof extra?.optionCount === 'number' ? { optionCount: extra.optionCount } : {}),
    ...(extra?.distractorIds && extra.distractorIds.length > 0
      ? { distractorIds: extra.distractorIds }
      : {}),
  };
}

function rankWarmupCandidates(profiles: ItemProfile[]): ItemProfile[] {
  return [...profiles].sort((a, b) => {
    const aSingle = a.isCombo ? 0 : 1;
    const bSingle = b.isCombo ? 0 : 1;
    if (aSingle !== bSingle) return bSingle - aSingle;
    const aCool = a.inCooldown ? 0 : 1;
    const bCool = b.inCooldown ? 0 : 1;
    if (aCool !== bCool) return bCool - aCool;
    const aReady = (a.visReviewed && a.rVis >= 0.85) || (a.audReviewed && a.rAud >= 0.85) ? 1 : 0;
    const bReady = (b.visReviewed && b.rVis >= 0.85) || (b.audReviewed && b.rAud >= 0.85) ? 1 : 0;
    if (aReady !== bReady) return bReady - aReady;
    if (Math.abs(b.minMastery - a.minMastery) > 0.02) return b.minMastery - a.minMastery;
    return Math.max(b.rVis, b.rAud) - Math.max(a.rVis, a.rAud);
  });
}

function generateIntroduceNewSession(
  state: LearnerAdaptiveState,
  uniqueLearned: string[],
  options: AdaptiveSessionOptions | undefined,
  rng: () => number,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  comboDefinitions?: Record<string, string[]>,
): AdaptiveExercise[] {
  const target = (options?.targetNewTropeId ?? uniqueLearned[uniqueLearned.length - 1] ?? '').trim();
  if (!target) {
    return [];
  }

  const targetTaam = getOrCreateTaamState(state, target);
  const visMatrix = getVisualMatrix(state);
  const audMatrix = getAuditoryMatrix(state);

  const rawPast = options?.pastItemIds ?? uniqueLearned;
  const pastSingles = Array.from(
    new Set(rawPast.filter((id) => id && id !== target && !isComboItem(id, comboDefinitions))),
  );

  const byVisualSimilarityAsc = [...pastSingles].sort((a, b) => {
    const scoreA = getConfusionPrior(target, a) + (visMatrix[target]?.[a] ?? 0);
    const scoreB = getConfusionPrior(target, b) + (visMatrix[target]?.[b] ?? 0);
    return scoreA - scoreB;
  });
  const distantDistractor = byVisualSimilarityAsc[0];

  const closerDistractors = [...pastSingles]
    .sort((a, b) => {
      const scoreA = (audMatrix[target]?.[a] ?? 0) + getConfusionPrior(target, a);
      const scoreB = (audMatrix[target]?.[b] ?? 0) + getConfusionPrior(target, b);
      return scoreB - scoreA;
    })
    .slice(0, 3);

  const contrastDistractor =
    pastSingles.length > 0
      ? pickDistractor(target, pastSingles, audMatrix, 1.5, rng) ?? undefined
      : undefined;

  const closingCanChant =
    pastSingles.length >= 2 &&
    canRunExpressive(targetTaam) &&
    !isChannelInCooldown(target, 'expressive', sessionCooldowns);

  return [
    buildExerciseObject(`adaptive-warmup-1-${target}`, target, 'intro_card', 'warmup', {
      sourcePool: 'new',
      comboDefinitions,
    }),
    buildExerciseObject(`adaptive-focus-2-${target}`, target, 'symbol_tap', 'focus', {
      sourcePool: 'new',
      comboDefinitions,
      optionCount: 2,
      distractorIds: distantDistractor ? [distantDistractor] : undefined,
    }),
    buildExerciseObject(`adaptive-focus-3-${target}`, target, 'word_spotter', 'focus', {
      sourcePool: 'new',
      comboDefinitions,
      optionCount: Math.min(3, Math.max(2, 1 + pastSingles.length)),
    }),
    buildExerciseObject(`adaptive-focus-4-${target}`, target, 'ear_recognition', 'focus', {
      sourcePool: 'new',
      comboDefinitions,
      optionCount: Math.min(4, Math.max(2, 1 + closerDistractors.length)),
      distractorIds: closerDistractors.length > 0 ? closerDistractors : undefined,
    }),
    buildExerciseObject(
      `adaptive-interleave-5-${target}`,
      target,
      contrastDistractor ? 'trope_contrast' : 'ear_recognition',
      'interleave',
      {
        sourcePool: 'new',
        comboDefinitions,
        contrastTropeId: contrastDistractor,
        optionCount: 2,
      },
    ),
    buildExerciseObject(
      `adaptive-closing-6-${target}`,
      target,
      closingCanChant ? 'guided_chant' : 'ear_recognition',
      'closing',
      {
        sourcePool: 'new',
        comboDefinitions,
        optionCount: closingCanChant ? undefined : Math.min(4, Math.max(2, 1 + closerDistractors.length)),
      },
    ),
  ];
}

function generateUnitFocusSession(
  state: LearnerAdaptiveState,
  uniqueLearned: string[],
  options: AdaptiveSessionOptions | undefined,
  now: Date,
  rng: () => number,
  targetLength: number,
  freeWordUnlocked: boolean,
  recentAccuracy: number,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  comboDefinitions?: Record<string, string[]>,
): AdaptiveExercise[] {
  const rawUnit = Array.from(new Set((options?.unitItemIds ?? uniqueLearned).filter(Boolean)));
  let unitPool = rawUnit.filter((id) => isComboEligible(state, id, comboDefinitions));
  if (unitPool.length === 0) {
    unitPool = rawUnit.filter((id) => !isComboItem(id, comboDefinitions));
  }
  const unitSet = new Set(unitPool);
  const rawPast = Array.from(new Set((options?.pastItemIds ?? []).filter((id) => id && !unitSet.has(id))));
  const pastPool = rawPast.filter((id) => isComboEligible(state, id, comboDefinitions));

  if (unitPool.length === 0 && pastPool.length === 0) {
    return [];
  }
  if (unitPool.length === 0) {
    return generateReviewPastSession(
      state,
      pastPool,
      { ...options, pastItemIds: pastPool },
      now,
      rng,
      targetLength,
      freeWordUnlocked,
      recentAccuracy,
      sessionCooldowns,
      comboDefinitions,
    );
  }

  const allActiveIds = Array.from(new Set([...unitPool, ...pastPool]));
  const unitProfiles = buildItemProfiles(
    state,
    unitPool,
    allActiveIds,
    now,
    sessionCooldowns,
    comboDefinitions,
  );
  const pastProfiles = buildItemProfiles(
    state,
    pastPool,
    allActiveIds,
    now,
    sessionCooldowns,
    comboDefinitions,
  );
  const singleUnitIds = unitPool.filter((id) => !isComboItem(id, comboDefinitions));
  const contrastCandidates = Array.from(
    new Set(allActiveIds.filter((id) => !isComboItem(id, comboDefinitions))),
  );
  const audMatrix = getAuditoryMatrix(state);
  const canContrast = contrastCandidates.length >= 2;

  const exercises: AdaptiveExercise[] = [];
  const usedByTrope = new Map<string, Set<AdaptiveGameType>>();
  const markUsed = (id: string, g: AdaptiveGameType) => {
    let set = usedByTrope.get(id);
    if (!set) {
      set = new Set();
      usedByTrope.set(id, set);
    }
    set.add(g);
  };
  let seq = 1;
  const push = (
    tropeId: string,
    gameType: AdaptiveGameType,
    phase: AdaptiveExercise['phase'],
    sourcePool: AdaptiveSourcePool,
    forcedContrast?: string,
  ) => {
    const isCombo = isComboItem(tropeId, comboDefinitions);
    const taam = getOrCreateTaamState(state, tropeId);
    const resolved = deduplicateConsecutiveExercise(
      tropeId,
      gameType,
      forcedContrast,
      taam,
      isCombo,
      canContrast,
      freeWordUnlocked,
      contrastCandidates,
      audMatrix,
      rng,
      exercises,
      phase,
      state,
      sessionCooldowns,
    );

    exercises.push(
      buildExerciseObject(`adaptive-${phase}-${seq}-${tropeId}`, tropeId, resolved.gameType, phase, {
        sourcePool,
        comboDefinitions,
        contrastTropeId: resolved.contrastTropeId,
      }),
    );
    markUsed(tropeId, resolved.gameType);
    seq += 1;
  };

  // 1. Warmup (1): strong past item (visual first), fallback to easy unit item
  if (pastProfiles.length > 0) {
    const warmupPast = rankWarmupCandidates(pastProfiles)[0];
    push(warmupPast.tropeId, 'symbol_tap', 'warmup', 'past');
  } else {
    const warmupUnit = rankWarmupCandidates(unitProfiles)[0];
    push(warmupUnit.tropeId, 'symbol_tap', 'warmup', 'unit');
  }

  // 2. First Focus block (3 items, or 2 when targetLength === 6): strictly from unitPool
  const firstFocusCount = targetLength === 6 ? 2 : 3;
  const unitFocusRanked = [...unitProfiles].sort((a, b) => b.priority - a.priority);
  const unitCombos = unitFocusRanked.filter((p) => p.isCombo);
  const primaryUnit = unitFocusRanked[0];

  for (let i = 0; i < firstFocusCount; i += 1) {
    let pick = primaryUnit;
    if (i === 1 && unitCombos.length > 0) {
      pick = unitCombos[0];
    } else if (i > 0 && unitFocusRanked.length > 1) {
      pick = unitFocusRanked[i % unitFocusRanked.length];
    }
    const mode: AdaptiveGameType =
      i === 0
        ? pick.isCombo
          ? canRunExpressive(pick.taam) && !isChannelInCooldown(pick.tropeId, 'expressive', sessionCooldowns)
            ? 'guided_chant'
            : 'ear_recognition'
          : selectFocusGameMode(
              pick.taam,
              pick.maxVisConfusion,
              pick.maxAudConfusion,
              canContrast,
              freeWordUnlocked,
              sessionCooldowns,
            )
        : pick.isCombo
          ? canRunExpressive(pick.taam) && !isChannelInCooldown(pick.tropeId, 'expressive', sessionCooldowns)
            ? 'guided_chant'
            : 'ear_recognition'
          : i === 1 && canContrast
            ? 'trope_contrast'
            : 'guided_chant';
    push(pick.tropeId, mode, 'focus', 'unit');
  }

  // 3. Interleave (1): 1 past refresh item (R < 0.90 preferred) or unit vs confused past contrast
  if (pastProfiles.length > 0) {
    const overduePast = [...pastProfiles].sort((a, b) => {
      const aDue = a.minRetrievability < 0.9 ? 1 : 0;
      const bDue = b.minRetrievability < 0.9 ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      return a.minRetrievability - b.minRetrievability;
    });

    let confusedUnitId: string | undefined;
    let confusedPastId: string | undefined;
    let bestConfusion = 0;
    for (const uId of singleUnitIds) {
      const row = audMatrix[uId] ?? {};
      for (const p of pastProfiles) {
        if (p.isCombo) continue;
        const val = row[p.tropeId] ?? 0;
        if (val > bestConfusion) {
          bestConfusion = val;
          confusedUnitId = uId;
          confusedPastId = p.tropeId;
        }
      }
    }

    if (overduePast[0].minRetrievability < 0.9) {
      const target = pickNextDiverseProfile(overduePast, exercises) ?? overduePast[0];
      const usedSet = usedByTrope.get(target.tropeId) ?? new Set<AdaptiveGameType>();
      const interleaveGame = target.isCombo
        ? 'ear_recognition'
        : selectDueChannelGame(
            target,
            canContrast,
            freeWordUnlocked,
            usedSet,
            'interleave',
            exercises,
            sessionCooldowns,
          );
      push(target.tropeId, interleaveGame, 'interleave', 'past');
    } else if (
      confusedUnitId &&
      confusedPastId &&
      confusedUnitId !== exercises[exercises.length - 1]?.tropeId
    ) {
      push(confusedUnitId, 'trope_contrast', 'interleave', 'unit', confusedPastId);
    } else {
      const target = pickNextDiverseProfile(overduePast, exercises) ?? overduePast[0];
      const usedSet = usedByTrope.get(target.tropeId) ?? new Set<AdaptiveGameType>();
      push(
        target.tropeId,
        target.isCombo
          ? 'ear_recognition'
          : selectDueChannelGame(
              target,
              canContrast,
              freeWordUnlocked,
              usedSet,
              'interleave',
              exercises,
              sessionCooldowns,
            ),
        'interleave',
        'past',
      );
    }
  } else {
    const extraUnit =
      pickNextDiverseProfile(unitFocusRanked, exercises) ??
      unitFocusRanked[1 % unitFocusRanked.length];
    const usedSet = usedByTrope.get(extraUnit.tropeId) ?? new Set<AdaptiveGameType>();
    push(
      extraUnit.tropeId,
      extraUnit.isCombo
        ? 'ear_recognition'
        : selectDueChannelGame(
            extraUnit,
            canContrast,
            freeWordUnlocked,
            usedSet,
            'interleave',
            exercises,
            sessionCooldowns,
          ),
      'interleave',
      'unit',
    );
  }

  // 4. Deeper unit focus block
  const secondFocusCount = targetLength >= 8 ? 2 : 1;
  for (let i = 0; i < secondFocusCount && exercises.length < targetLength - 1; i += 1) {
    const deepPool =
      unitCombos.length > 0 ? [...unitCombos, ...unitFocusRanked] : unitFocusRanked;
    const deepPick =
      pickNextDiverseProfile(deepPool, exercises) ??
      unitFocusRanked[(i + 1) % unitFocusRanked.length];
    push(deepPick.tropeId, 'guided_chant', 'focus', 'unit');
  }

  // 5. Closing (avoid cooldown tropes when calm alternatives exist)
  const calmUnitProfiles = unitProfiles.filter((p) => !p.inCooldown);
  const closingUnitPool = calmUnitProfiles.length > 0 ? calmUnitProfiles : unitProfiles;
  while (exercises.length < targetLength) {
    const prevTrope = exercises[exercises.length - 1]?.tropeId;
    if (
      unitCombos.length > 0 &&
      recentAccuracy >= 0.75 &&
      !unitCombos[0].inCooldown &&
      unitCombos[0].tropeId !== prevTrope
    ) {
      push(unitCombos[0].tropeId, 'guided_chant', 'closing', 'unit');
    } else if (freeWordUnlocked && recentAccuracy >= 0.75 && singleUnitIds.length > 0) {
      const readyFreeWordPool = closingUnitPool.filter(
        (p) =>
          !p.isCombo &&
          canRunExpressive(p.taam) &&
          !needsExpressiveRampUp(p.taam) &&
          p.taam.expressive.bkt.pKnown >= 0.35 &&
          !isChannelInCooldown(p.tropeId, 'expressive', sessionCooldowns),
      );
      const targetSingle =
        pickNextDiverseProfile(readyFreeWordPool, exercises)?.tropeId ??
        pickNextDiverseProfile(
          closingUnitPool.filter((p) => !p.isCombo),
          exercises,
        )?.tropeId ??
        singleUnitIds[0];
      push(targetSingle, 'free_word', 'closing', 'unit');
    } else {
      const rankedClosing = rankWarmupCandidates(closingUnitPool);
      const easyUnit = pickNextDiverseProfile(rankedClosing, exercises) ?? rankedClosing[0];
      push(easyUnit.tropeId, 'symbol_tap', 'closing', 'unit');
    }
  }

  return exercises;
}

function generateReviewPastSession(
  state: LearnerAdaptiveState,
  uniqueLearned: string[],
  options: AdaptiveSessionOptions | undefined,
  now: Date,
  rng: () => number,
  targetLength: number,
  freeWordUnlocked: boolean,
  recentAccuracy: number,
  sessionCooldowns: Record<string, Set<SkillChannel>>,
  comboDefinitions?: Record<string, string[]>,
): AdaptiveExercise[] {
  const rawPast = Array.from(new Set((options?.pastItemIds ?? uniqueLearned).filter(Boolean)));
  const pastPool = rawPast.filter((id) => isComboEligible(state, id, comboDefinitions));
  if (pastPool.length === 0) {
    return [];
  }

  const profiles = buildItemProfiles(
    state,
    pastPool,
    pastPool,
    now,
    sessionCooldowns,
    comboDefinitions,
  );
  const contrastCandidates = pastPool.filter((id) => !isComboItem(id, comboDefinitions));
  const canContrast = contrastCandidates.length >= 2;
  const pastCombos = profiles.filter((p) => p.isCombo);
  const audMatrix = getAuditoryMatrix(state);

  const exercises: AdaptiveExercise[] = [];
  const usedByTrope = new Map<string, Set<AdaptiveGameType>>();
  const markUsed = (id: string, g: AdaptiveGameType) => {
    let set = usedByTrope.get(id);
    if (!set) {
      set = new Set();
      usedByTrope.set(id, set);
    }
    set.add(g);
  };
  let seq = 1;
  const push = (
    tropeId: string,
    gameType: AdaptiveGameType,
    phase: AdaptiveExercise['phase'],
  ) => {
    const isCombo = isComboItem(tropeId, comboDefinitions);
    const taam = getOrCreateTaamState(state, tropeId);
    const resolved = deduplicateConsecutiveExercise(
      tropeId,
      gameType,
      undefined,
      taam,
      isCombo,
      canContrast,
      freeWordUnlocked,
      contrastCandidates,
      audMatrix,
      rng,
      exercises,
      phase,
      state,
      sessionCooldowns,
    );

    exercises.push(
      buildExerciseObject(`adaptive-${phase}-${seq}-${tropeId}`, tropeId, resolved.gameType, phase, {
        sourcePool: 'past',
        comboDefinitions,
        contrastTropeId: resolved.contrastTropeId,
      }),
    );
    markUsed(tropeId, resolved.gameType);
    seq += 1;
  };

  // 1. Warmup (1): strong past item (visual first)
  const warmupTrope = rankWarmupCandidates(profiles)[0];
  push(warmupTrope.tropeId, 'symbol_tap', 'warmup');

  // 2. Focus (3, or 2 if targetLength === 6): highest urgency ranked by priority (soft repetition cap)
  const focusRanked = [...profiles].sort((a, b) => b.priority - a.priority);
  const focusTrope =
    focusRanked.find((p) => pastPool.length === 1 || p.tropeId !== warmupTrope.tropeId) ??
    focusRanked[0];
  const secondaryFocusTrope = focusRanked.find(
    (p) => p.tropeId !== focusTrope.tropeId && p.tropeId !== warmupTrope.tropeId,
  );
  const focusCount = targetLength === 6 ? 2 : 3;

  const primaryFocusMode: AdaptiveGameType = focusTrope.isCombo
    ? canRunExpressive(focusTrope.taam) && !isChannelInCooldown(focusTrope.tropeId, 'expressive', sessionCooldowns)
      ? 'guided_chant'
      : 'ear_recognition'
    : selectFocusGameMode(
        focusTrope.taam,
        focusTrope.maxVisConfusion,
        focusTrope.maxAudConfusion,
        canContrast,
        freeWordUnlocked,
        sessionCooldowns,
      );

  push(focusTrope.tropeId, primaryFocusMode, 'focus');
  for (let i = 1; i < focusCount; i += 1) {
    const slotTarget = i === 2 && secondaryFocusTrope ? secondaryFocusTrope : focusTrope;
    const usedSet = usedByTrope.get(slotTarget.tropeId) ?? new Set<AdaptiveGameType>();
    const nextMode: AdaptiveGameType = slotTarget.isCombo
      ? i % 2 === 1 && !isChannelInCooldown(slotTarget.tropeId, 'expressive', sessionCooldowns)
        ? 'guided_chant'
        : 'ear_recognition'
      : selectDueChannelGame(
          slotTarget,
          canContrast,
          freeWordUnlocked,
          usedSet,
          'focus',
          exercises,
          sessionCooldowns,
        );
    push(slotTarget.tropeId, nextMode, 'focus');
  }

  // 3. Interleave (2): other past items with R < 0.90, strictly avoiding back-to-back same trope
  const otherProfiles = profiles
    .filter((p) => p.tropeId !== focusTrope.tropeId)
    .sort((a, b) => {
      const aDue = a.minRetrievability < 0.9 ? 1 : 0;
      const bDue = b.minRetrievability < 0.9 ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      return b.priority - a.priority;
    });

  const rankedInterleave: ItemProfile[] = [];
  const otherCombo = otherProfiles.find((p) => p.isCombo);
  if (otherCombo) {
    rankedInterleave.push(otherCombo);
  }
  for (const candidate of otherProfiles) {
    if (!rankedInterleave.some((p) => p.tropeId === candidate.tropeId)) {
      rankedInterleave.push(candidate);
    }
  }

  const pickedInterleaveIds = new Set<string>();
  for (let i = 0; i < 2 && exercises.length < targetLength; i += 1) {
    const prevTrope = exercises[exercises.length - 1]?.tropeId;
    const primaryPick =
      rankedInterleave.length > 0
        ? pickNextDiverseProfile(rankedInterleave, exercises, pickedInterleaveIds)
        : undefined;
    const pick =
      primaryPick && primaryPick.tropeId !== prevTrope
        ? primaryPick
        : pickNextDiverseProfile(profiles, exercises, pickedInterleaveIds) ??
          primaryPick ??
          profiles[i % profiles.length];
    pickedInterleaveIds.add(pick.tropeId);
    const usedSet = usedByTrope.get(pick.tropeId) ?? new Set<AdaptiveGameType>();
    const mode: AdaptiveGameType = pick.isCombo
      ? 'guided_chant'
      : selectDueChannelGame(
          pick,
          canContrast,
          freeWordUnlocked,
          usedSet,
          'interleave',
          exercises,
          sessionCooldowns,
        );
    push(pick.tropeId, mode, 'interleave');
  }

  // 4. Closing (exclude cooldown tropes when healthier alternatives exist; diversify tropes across closing slots)
  const calmPastProfiles = profiles.filter((p) => !p.inCooldown);
  const closingPool = calmPastProfiles.length > 0 ? calmPastProfiles : profiles;
  let closingSlot = 0;
  while (exercises.length < targetLength) {
    const prevTrope = exercises[exercises.length - 1]?.tropeId;
    if (recentAccuracy >= 0.75) {
      if (
        pastCombos.length > 0 &&
        !pastCombos[0].inCooldown &&
        exercises.length === targetLength - 1 &&
        pastCombos[0].tropeId !== prevTrope
      ) {
        push(pastCombos[0].tropeId, 'guided_chant', 'closing');
      } else {
        const closingCandidates =
          closingSlot === 0 && !focusTrope.inCooldown
            ? [focusTrope, ...closingPool.filter((p) => p.tropeId !== focusTrope.tropeId)]
            : closingPool;
        const readyFreeWordPool = freeWordUnlocked
          ? closingCandidates.filter(
              (p) =>
                !p.isCombo &&
                canRunExpressive(p.taam) &&
                !needsExpressiveRampUp(p.taam) &&
                p.taam.expressive.bkt.pKnown >= 0.35 &&
                !isChannelInCooldown(p.tropeId, 'expressive', sessionCooldowns),
            )
          : [];
        const closingTarget =
          (readyFreeWordPool.length > 0
            ? pickNextDiverseProfile(readyFreeWordPool, exercises)
            : undefined) ??
          pickNextDiverseProfile(closingCandidates, exercises) ??
          closingPool[0];
        const closingMode: AdaptiveGameType =
          freeWordUnlocked &&
          !closingTarget.isCombo &&
          canRunExpressive(closingTarget.taam) &&
          !needsExpressiveRampUp(closingTarget.taam) &&
          closingTarget.taam.expressive.bkt.pKnown >= 0.35 &&
          !isChannelInCooldown(closingTarget.tropeId, 'expressive', sessionCooldowns)
            ? 'free_word'
            : closingTarget.isCombo
              ? 'guided_chant'
              : canContrast && closingSlot === 0
                ? 'trope_contrast'
                : 'symbol_tap';
        push(closingTarget.tropeId, closingMode, 'closing');
      }
    } else {
      const calmWarmup = rankWarmupCandidates(closingPool);
      const target = pickNextDiverseProfile(calmWarmup, exercises) ?? calmWarmup[0];
      push(target.tropeId, 'symbol_tap', 'closing');
    }
    closingSlot += 1;
  }

  return exercises;
}

export function generateAdaptiveSession(
  state: LearnerAdaptiveState,
  learnedTropeIds: string[],
  options?: AdaptiveSessionOptions,
): AdaptiveExercise[] {
  const uniqueLearned = Array.from(new Set(learnedTropeIds.filter(Boolean)));
  const now = options?.now ?? new Date();
  const rng = options?.rng ?? Math.random;
  const freeWordUnlocked = options?.freeWordUnlocked ?? false;
  const recentAccuracy = options?.recentSessionAccuracy ?? 0.8;
  const targetLength = clamp(Math.round(options?.length ?? 7), 6, 8);
  const comboDefinitions = options?.comboDefinitions;
  const sessionMode = options?.sessionMode ?? 'mixed';
  // Strictly session-scoped: NEVER derive cooldowns from persisted consecutiveRetries.
  const sessionCooldowns = normalizeSessionCooldowns(options);

  if (sessionMode === 'introduce_new') {
    return generateIntroduceNewSession(
      state,
      uniqueLearned,
      options,
      rng,
      sessionCooldowns,
      comboDefinitions,
    );
  }
  if (sessionMode === 'unit_focus') {
    return generateUnitFocusSession(
      state,
      uniqueLearned,
      options,
      now,
      rng,
      targetLength,
      freeWordUnlocked,
      recentAccuracy,
      sessionCooldowns,
      comboDefinitions,
    );
  }
  if (sessionMode === 'review_past') {
    return generateReviewPastSession(
      state,
      uniqueLearned,
      options,
      now,
      rng,
      targetLength,
      freeWordUnlocked,
      recentAccuracy,
      sessionCooldowns,
      comboDefinitions,
    );
  }

  if (uniqueLearned.length === 0) {
    return [];
  }

  const canContrast = uniqueLearned.length >= 2;
  const audMatrix = getAuditoryMatrix(state);
  const profiles = buildItemProfiles(
    state,
    uniqueLearned,
    uniqueLearned,
    now,
    sessionCooldowns,
    comboDefinitions,
  );

  // 1. Warmup candidate: visual-first, prefer R_vis >= 0.85 and highest mastery.
  const warmupTrope = rankWarmupCandidates(profiles)[0];

  // 2. Focus candidate: weakest trope across the 3 channels.
  const focusRanked = [...profiles].sort((a, b) => b.priority - a.priority);
  const focusTrope =
    focusRanked.find((p) => uniqueLearned.length === 1 || p.tropeId !== warmupTrope.tropeId) ??
    focusRanked[0];
  const secondaryFocusTrope = focusRanked.find(
    (p) => p.tropeId !== focusTrope.tropeId && p.tropeId !== warmupTrope.tropeId,
  );

  const exercises: AdaptiveExercise[] = [];
  const usedByTrope = new Map<string, Set<AdaptiveGameType>>();
  const markUsed = (id: string, g: AdaptiveGameType) => {
    let set = usedByTrope.get(id);
    if (!set) {
      set = new Set();
      usedByTrope.set(id, set);
    }
    set.add(g);
  };
  let seq = 1;
  const pushExercise = (
    tropeId: string,
    gameType: AdaptiveGameType,
    phase: AdaptiveExercise['phase'],
  ) => {
    const isCombo = isComboItem(tropeId, comboDefinitions);
    const taam = getOrCreateTaamState(state, tropeId);
    const resolved = deduplicateConsecutiveExercise(
      tropeId,
      gameType,
      undefined,
      taam,
      isCombo,
      canContrast,
      freeWordUnlocked,
      uniqueLearned,
      audMatrix,
      rng,
      exercises,
      phase,
      state,
      sessionCooldowns,
    );
    exercises.push(
      buildExerciseObject(
        `adaptive-${phase}-${seq}-${tropeId}`,
        tropeId,
        resolved.gameType,
        phase,
        {
          contrastTropeId: resolved.contrastTropeId,
          comboDefinitions,
        },
      ),
    );
    markUsed(tropeId, resolved.gameType);
    seq += 1;
  };

  // Phase 1: Warmup (1 exercise)
  pushExercise(warmupTrope.tropeId, 'ear_recognition', 'warmup');

  // Phase 2: Focus (2–3 exercises with soft repetition cap)
  const focusCount = targetLength >= 7 ? 3 : 2;
  const primaryFocusMode = selectFocusGameMode(
    focusTrope.taam,
    focusTrope.maxVisConfusion,
    focusTrope.maxAudConfusion,
    canContrast,
    freeWordUnlocked,
    sessionCooldowns,
  );
  pushExercise(focusTrope.tropeId, primaryFocusMode, 'focus');
  for (let i = 1; i < focusCount; i += 1) {
    const slotTarget = i === 2 && secondaryFocusTrope ? secondaryFocusTrope : focusTrope;
    const usedSet = usedByTrope.get(slotTarget.tropeId) ?? new Set<AdaptiveGameType>();
    const nextMode = selectDueChannelGame(
      slotTarget,
      canContrast,
      freeWordUnlocked,
      usedSet,
      'focus',
      exercises,
      sessionCooldowns,
    );
    pushExercise(slotTarget.tropeId, nextMode, 'focus');
  }

  // Phase 3: Interleaved Spaced Review (2 exercises on OTHER learned tropes, strictly avoiding back-to-back same trope)
  const otherProfiles = profiles
    .filter((p) => p.tropeId !== focusTrope.tropeId)
    .sort((a, b) => {
      const aDue = a.minRetrievability < 0.9 ? 1 : 0;
      const bDue = b.minRetrievability < 0.9 ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      return a.minRetrievability - b.minRetrievability;
    });
  const pickedInterleaveIds = new Set<string>();

  for (let i = 0; i < 2; i += 1) {
    const prevTrope = exercises[exercises.length - 1]?.tropeId;
    const primaryPick =
      otherProfiles.length > 0
        ? pickNextDiverseProfile(otherProfiles, exercises, pickedInterleaveIds)
        : undefined;
    const pick =
      primaryPick && primaryPick.tropeId !== prevTrope
        ? primaryPick
        : pickNextDiverseProfile(profiles, exercises, pickedInterleaveIds) ??
          primaryPick ??
          profiles[i % profiles.length];
    pickedInterleaveIds.add(pick.tropeId);
    const usedSet = usedByTrope.get(pick.tropeId) ?? new Set<AdaptiveGameType>();
    const mode = selectDueChannelGame(
      pick,
      canContrast,
      freeWordUnlocked,
      usedSet,
      'interleave',
      exercises,
      sessionCooldowns,
    );
    pushExercise(pick.tropeId, mode, 'interleave');
  }

  // Phase 4: Closing confidence or challenge (1–2 exercises, excluding cooldown tropes when alternatives exist)
  const calmProfiles = profiles.filter((p) => !p.inCooldown);
  const closingPool = calmProfiles.length > 0 ? calmProfiles : profiles;
  let closingSlot = 0;
  while (exercises.length < targetLength) {
    const closingCandidates =
      recentAccuracy >= 0.75
        ? closingSlot === 0 && !focusTrope.inCooldown
          ? [focusTrope, ...closingPool.filter((p) => p.tropeId !== focusTrope.tropeId)]
          : closingPool
        : rankWarmupCandidates(closingPool);
    const readyFreeWordPool =
      recentAccuracy >= 0.75 && freeWordUnlocked
        ? closingCandidates.filter(
            (p) =>
              !p.isCombo &&
              canRunExpressive(p.taam) &&
              !needsExpressiveRampUp(p.taam) &&
              p.taam.expressive.bkt.pKnown >= 0.35 &&
              !isChannelInCooldown(p.tropeId, 'expressive', sessionCooldowns),
          )
        : [];
    const closingTrope =
      (readyFreeWordPool.length > 0
        ? pickNextDiverseProfile(readyFreeWordPool, exercises)
        : undefined) ??
      pickNextDiverseProfile(closingCandidates, exercises) ??
      closingPool[0];
    const closingMode: AdaptiveGameType =
      recentAccuracy >= 0.75
        ? freeWordUnlocked &&
          canRunExpressive(closingTrope.taam) &&
          !needsExpressiveRampUp(closingTrope.taam) &&
          closingTrope.taam.expressive.bkt.pKnown >= 0.35 &&
          !isChannelInCooldown(closingTrope.tropeId, 'expressive', sessionCooldowns) &&
          !closingTrope.isCombo
          ? 'free_word'
          : canContrast && closingSlot === 0
            ? 'trope_contrast'
            : 'symbol_tap'
        : 'symbol_tap';
    pushExercise(closingTrope.tropeId, closingMode, 'closing');
    closingSlot += 1;
  }

  return exercises;
}

export function getRetryAction(
  state: LearnerAdaptiveState,
  tropeId: string,
  primaryIssue?: string | null,
  isTechnicalError: boolean = false,
  comboParts?: string[],
  channel?: SkillChannel,
): AntiFrustrationAction {
  if (primaryIssue === 'too_short' || isTechnicalError) {
    return {
      action: 'technical_retry',
      penalize: false,
      messageHebrew: 'לא שמענו בבירור — התקרבו למיקרופון ונסו שוב',
    };
  }

  const retries = channel
    ? getChannelRetryCount(state, tropeId, channel)
    : getOrCreateTaamState(state, tropeId).consecutiveRetries;
  if (retries <= 1) {
    return {
      action: 'stay_with_hint',
      penalize: true,
      messageHebrew: 'שימו לב להכוונה ונסו שוב בקצב רגוע.',
    };
  }
  if (retries === 2) {
    const effectiveParts =
      comboParts && comboParts.length > 0
        ? comboParts.map((p) => p.trim()).filter(Boolean)
        : tropeId.startsWith('combo:')
          ? resolveComboParts(tropeId)
          : undefined;

    if (effectiveParts && effectiveParts.length > 0) {
      let weakestPart = effectiveParts[0];
      let weakestState = lookupExistingTaamState(state, weakestPart) ?? createInitialTaamState(weakestPart);
      let weakestScore = Math.min(
        weakestState.visual.bkt.pKnown,
        weakestState.auditory.bkt.pKnown,
        weakestState.expressive.bkt.pKnown,
      );

      for (let i = 1; i < effectiveParts.length; i += 1) {
        const cand = effectiveParts[i];
        const candState = lookupExistingTaamState(state, cand) ?? createInitialTaamState(cand);
        const candScore = Math.min(
          candState.visual.bkt.pKnown,
          candState.auditory.bkt.pKnown,
          candState.expressive.bkt.pKnown,
        );
        const betterWeak =
          candScore < weakestScore - 1e-9 ||
          (Math.abs(candScore - weakestScore) <= 1e-9 &&
            (candState.auditory.bkt.pKnown < weakestState.auditory.bkt.pKnown - 1e-9 ||
              (Math.abs(candState.auditory.bkt.pKnown - weakestState.auditory.bkt.pKnown) <= 1e-9 &&
                candState.visual.bkt.pKnown < weakestState.visual.bkt.pKnown)));
        if (betterWeak) {
          weakestPart = cand;
          weakestState = candState;
          weakestScore = candScore;
        }
      }

      const scaffoldGame: AdaptiveGameType =
        weakestState.visual.bkt.pKnown < 0.65
          ? 'symbol_tap'
          : weakestState.auditory.bkt.pKnown < 0.7
            ? 'trope_contrast'
            : 'guided_chant';

      return {
        action: 'offer_scaffold',
        penalize: false,
        scaffoldGame,
        scaffoldTropeId: weakestPart,
        comboParts: effectiveParts,
        messageHebrew: `נפרק את הצירוף — כדאי לתרגל קודם את "${weakestPart}" לבדו.`,
      };
    }

    if (channel === 'visual') {
      return {
        action: 'offer_scaffold',
        penalize: false,
        scaffoldGame: 'symbol_tap',
        messageHebrew: 'בואו נחזור לרגע לזיהוי הסימן בצורה פשוטה וברורה לפני הניסיון הבא.',
      };
    }
    if (channel === 'expressive') {
      return {
        action: 'offer_scaffold',
        penalize: false,
        scaffoldGame: 'trope_contrast',
        messageHebrew: 'בואו נקשיב שוב לדוגמה או נתרגל שלב שמיעתי קל לפני ההפקה הקולית הבאה.',
      };
    }

    return {
      action: 'offer_scaffold',
      penalize: false,
      scaffoldGame: 'trope_contrast',
      messageHebrew: 'בואו נקשיב שוב לדוגמה או נתרגל הבחנה קצרה לפני הניסיון הבא.',
    };
  }
  return {
    action: 'allow_skip_and_requeue',
    penalize: false,
    ...(channel ? { cooldownChannel: channel } : {}),
    messageHebrew: channel
      ? `ערוץ "${CHANNEL_LABELS_HE[channel]}" הושהה לסשן הנוכחי בלבד — שאר הערוצים זמינים להתאוששות ונחזור אליו בסשן הבא.`
      : 'אפשר להמשיך כעת — נחזור לטעם הזה שוב בהמשך.',
  };
}
