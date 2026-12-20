import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import type { LearnerAdaptiveState, LearnerTaamState } from '@taamim/shared-types';
import { createInitialAdaptiveState, createInitialTaamState } from './adaptiveEngine';

const STORAGE_KEY_PREFIX = 'taamim-adaptive-v1-';

function migrateTaamRecord(tropeId: string, raw: any): LearnerTaamState {
  const base = createInitialTaamState(tropeId);
  if (!raw || typeof raw !== 'object') {
    return base;
  }

  // Legacy 2-channel migration: map old `receptive` into `auditory` and initialize `visual` cleanly.
  const visual = raw.visual && raw.visual.bkt && raw.visual.fsrs ? raw.visual : base.visual;
  const auditory =
    raw.auditory && raw.auditory.bkt && raw.auditory.fsrs
      ? raw.auditory
      : raw.receptive && raw.receptive.bkt && raw.receptive.fsrs
        ? raw.receptive
        : base.auditory;
  const expressive =
    raw.expressive && raw.expressive.bkt && raw.expressive.fsrs
      ? raw.expressive
      : base.expressive;

  return {
    tropeId: typeof raw.tropeId === 'string' && raw.tropeId ? raw.tropeId : tropeId,
    visual,
    auditory,
    expressive: {
      ...expressive,
      lastPrimaryIssue: null,
    },
    // Session-transient retry counters always start fresh on reload to prevent cross-session lock-in.
    consecutiveRetries: 0,
    channelRetries: { visual: 0, auditory: 0, expressive: 0 },
  };
}

function sanitizeLoadedState(raw: string): LearnerAdaptiveState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<LearnerAdaptiveState>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.taamim !== 'object' ||
      parsed.taamim === null ||
      Array.isArray(parsed.taamim)
    ) {
      return null;
    }

    const legacyMatrix =
      parsed.confusionMatrix &&
      typeof parsed.confusionMatrix === 'object' &&
      !Array.isArray(parsed.confusionMatrix)
        ? parsed.confusionMatrix
        : {};
    const visualConfusionMatrix =
      parsed.visualConfusionMatrix &&
      typeof parsed.visualConfusionMatrix === 'object' &&
      !Array.isArray(parsed.visualConfusionMatrix)
        ? parsed.visualConfusionMatrix
        : {};
    const auditoryConfusionMatrix =
      parsed.auditoryConfusionMatrix &&
      typeof parsed.auditoryConfusionMatrix === 'object' &&
      !Array.isArray(parsed.auditoryConfusionMatrix)
        ? parsed.auditoryConfusionMatrix
        : legacyMatrix;

    const migratedTaamim: Record<string, LearnerTaamState> = {};
    for (const [key, entry] of Object.entries(parsed.taamim)) {
      migratedTaamim[key] = migrateTaamRecord(key, entry);
    }

    return {
      version: 1,
      taamim: migratedTaamim,
      confusionMatrix: auditoryConfusionMatrix,
      visualConfusionMatrix,
      auditoryConfusionMatrix,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function readAdaptiveState(userId: string = 'guest-local'): LearnerAdaptiveState {
  const key = `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId || 'guest-local')}`;
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(key)
        : new File(Paths.document, `${key}.json`).textSync();
    if (raw) {
      const sanitized = sanitizeLoadedState(raw);
      if (sanitized) return sanitized;
    }
  } catch {
    // Missing, mocked, or corrupted storage safely resets to clean initial adaptive state.
  }
  return createInitialAdaptiveState();
}

export function writeAdaptiveState(
  userId: string = 'guest-local',
  state: LearnerAdaptiveState,
): void {
  const key = `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId || 'guest-local')}`;
  try {
    const serialized = JSON.stringify(state);
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(key, serialized);
    } else {
      const file = new File(Paths.document, `${key}.json`);
      if (!file.exists) file.create();
      file.writeSync(serialized);
    }
  } catch {
    // Offline/Jest environment fallback: ignore write failure without interrupting exercise flow.
  }
}

export function clearAdaptiveState(userId: string = 'guest-local'): void {
  const key = `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId || 'guest-local')}`;
  try {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(key);
    } else {
      const file = new File(Paths.document, `${key}.json`);
      if (file.exists) file.writeSync('');
    }
  } catch {
    // Safe no-op on unavailable storage.
  }
}
