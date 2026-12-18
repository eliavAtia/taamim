import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';

const CATALOG_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED_AUDIO = 32;

interface CachedCatalogEntry {
  url: string;
  data: unknown;
  fetchedAt: number;
  fetchImpl: typeof fetch;
}

interface InFlightCatalogEntry {
  url: string;
  promise: Promise<unknown>;
  fetchImpl: typeof fetch;
}

let cachedCatalog: CachedCatalogEntry | null = null;
let inFlightCatalog: InFlightCatalogEntry | null = null;

const webAudioCache = new Map<string, HTMLAudioElement>();
const prefetchedNativeUrls = new Set<string>();

/**
 * Converts a relative API audio path into an absolute playable URL (appending `.mp3` for raw `/file` endpoints).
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

/**
 * Returns synchronously cached catalog data if valid for the active `fetch` implementation and TTL.
 */
export function getCachedTaamimCatalog<T>(url: string): T | null {
  if (
    !cachedCatalog ||
    cachedCatalog.url !== url ||
    Date.now() - cachedCatalog.fetchedAt >= CATALOG_TTL_MS ||
    typeof fetch !== 'function' ||
    cachedCatalog.fetchImpl !== fetch
  ) {
    return null;
  }
  return cachedCatalog.data as T;
}

/**
 * Fetches and caches the taamim catalog, deduplicating concurrent requests and never caching failures.
 */
export async function fetchTaamimCatalogCached<T>(
  url: string,
  options?: { forceRefresh?: boolean },
): Promise<T> {
  const forceRefresh = options?.forceRefresh ?? false;

  if (!forceRefresh) {
    const cached = getCachedTaamimCatalog<T>(url);
    if (cached !== null) {
      return cached;
    }

    if (
      inFlightCatalog &&
      inFlightCatalog.url === url &&
      typeof fetch === 'function' &&
      inFlightCatalog.fetchImpl === fetch
    ) {
      return inFlightCatalog.promise as Promise<T>;
    }
  }

  const currentFetch = fetch;
  const promise = (async () => {
    const response = await currentFetch(url);
    if (!response.ok) {
      throw new Error('Failed to load taamim');
    }
    const data = (await response.json()) as T;
    if (typeof fetch === 'function' && fetch === currentFetch) {
      cachedCatalog = {
        url,
        data,
        fetchedAt: Date.now(),
        fetchImpl: currentFetch,
      };
    }
    return data;
  })();

  inFlightCatalog = { url, promise, fetchImpl: currentFetch };
  try {
    return await promise;
  } finally {
    if (inFlightCatalog?.promise === promise) {
      inFlightCatalog = null;
    }
  }
}

/**
 * Warms the taamim catalog quietly in the background.
 */
export function prefetchTaamimCatalog(url: string): void {
  if (typeof fetch !== 'function') return;
  void fetchTaamimCatalogCached(url).catch(() => {});
}

function evictOldestMapEntry<K, V>(cache: Map<K, V>, maxEntries: number): void {
  while (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

function evictOldestSetEntry<T>(cache: Set<T>, maxEntries: number): void {
  while (cache.size >= maxEntries) {
    const oldestKey = cache.values().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

function createWarmedWebAudio(resolvedUrl: string): HTMLAudioElement {
  evictOldestMapEntry(webAudioCache, MAX_CACHED_AUDIO);
  const audio: HTMLAudioElement = new (window as any).Audio();
  audio.preload = 'auto';
  audio.onerror = () => {
    // Passive prefetch failures are cleaned up on demand when the user actually taps Play
  };
  audio.src = resolvedUrl;
  try {
    audio.load?.();
  } catch {
    // Ignore mock/browser load errors during passive warm-up
  }
  webAudioCache.set(resolvedUrl, audio);
  return audio;
}

/**
 * Preloads resolved audio URLs into the Web audio element pool or native HTTP cache.
 */
export function prefetchAudioUrls(
  urls: Array<string | null | undefined>,
  options?: { allowInTest?: boolean },
): string[] {
  const seen = new Set<string>();
  const resolvedUrls: string[] = [];

  for (const rawUrl of urls) {
    if (!rawUrl || !rawUrl.trim()) continue;
    const resolved = resolveAudioUrl(rawUrl.trim());
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    resolvedUrls.push(resolved);

    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Audio' in window) {
      if (!webAudioCache.has(resolved)) {
        createWarmedWebAudio(resolved);
      }
    } else if (!prefetchedNativeUrls.has(resolved)) {
      evictOldestSetEntry(prefetchedNativeUrls, MAX_CACHED_AUDIO);
      prefetchedNativeUrls.add(resolved);
      const canBackgroundFetch =
        typeof fetch === 'function' &&
        /^https?:\/\//i.test(resolved) &&
        (options?.allowInTest || !process.env.JEST_WORKER_ID);
      if (canBackgroundFetch) {
        void fetch(resolved, { method: 'GET' }).catch(() => {});
      }
    }
  }

  return resolvedUrls;
}

/**
 * Returns a preloaded HTMLAudioElement ready for instant playback on Web, rewound to 0s.
 */
export function acquirePreloadedWebAudio(resolvedUrl: string): HTMLAudioElement | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Audio' in window)) {
    return null;
  }

  let audio = webAudioCache.get(resolvedUrl);
  if (!audio || (audio as any).error) {
    if (audio) {
      webAudioCache.delete(resolvedUrl);
    }
    audio = createWarmedWebAudio(resolvedUrl);
  }

  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Ignore read-only/mocked currentTime setters
  }

  return audio;
}

export interface CollectAudioInput {
  sessionExercises: Array<{ answer: string; audioUrl?: string }>;
  currentIndex: number;
  introductoryCount: number;
  taamim?: Array<{ nameHebrew: string; taamSound?: { audioUrl?: string } | null }> | null;
  maarichGames?: Map<number, { audioUrl?: string }>;
  contrastGames?: Map<number, { clips: Array<{ audioUrl: string }> }>;
  lookahead?: number;
}

/**
 * Collects deduplicated audio URLs for the active exercise plus the next `lookahead` exercises.
 */
export function collectUpcomingExerciseAudioUrls({
  sessionExercises,
  currentIndex,
  introductoryCount,
  taamim,
  maarichGames,
  contrastGames,
  lookahead = 3,
}: CollectAudioInput): string[] {
  if (!sessionExercises.length || currentIndex < 0 || currentIndex >= sessionExercises.length) {
    return [];
  }

  const urls: string[] = [];
  const seen = new Set<string>();
  const addUrl = (url?: string | null) => {
    if (!url || !url.trim() || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };

  const endIndex = Math.min(sessionExercises.length - 1, currentIndex + lookahead);
  for (let idx = currentIndex; idx <= endIndex; idx += 1) {
    const exercise = sessionExercises[idx];
    if (!exercise) continue;

    addUrl(exercise.audioUrl);

    const normalizedAnswer = exercise.answer.normalize('NFC');
    const matchingTaam = taamim?.find(
      (taam) => taam.nameHebrew.normalize('NFC') === normalizedAnswer,
    );
    addUrl(matchingTaam?.taamSound?.audioUrl);

    const practiceSlot = idx - introductoryCount;
    const maarichGame = maarichGames?.get(practiceSlot);
    addUrl(maarichGame?.audioUrl);

    const contrastRound = contrastGames?.get(practiceSlot);
    contrastRound?.clips.forEach((clip) => addUrl(clip.audioUrl));
  }

  return urls;
}

/**
 * Clears in-memory catalog and audio prefetch caches (primarily for test isolation).
 */
export function clearAudioPrefetchCache(): void {
  cachedCatalog = null;
  inFlightCatalog = null;
  webAudioCache.forEach((audio) => {
    try {
      audio.pause();
      audio.onended = null;
      audio.onerror = null;
    } catch {
      // Ignore mock cleanup errors
    }
  });
  webAudioCache.clear();
  prefetchedNativeUrls.clear();
}
