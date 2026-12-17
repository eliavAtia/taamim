import { Platform } from 'react-native';
import { API_BASE_URL } from '../config/api';
import {
  acquirePreloadedWebAudio,
  clearAudioPrefetchCache,
  collectUpcomingExerciseAudioUrls,
  fetchTaamimCatalogCached,
  getCachedTaamimCatalog,
  prefetchAudioUrls,
} from './audioPrefetcher';

describe('audioPrefetcher', () => {
  const originalFetch = global.fetch;
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    clearAudioPrefetchCache();
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    (Platform as { OS: string }).OS = originalPlatformOs;
    delete (global as { window?: unknown }).window;
    clearAudioPrefetchCache();
  });

  it('caches and deduplicates taamim catalog fetches while respecting forceRefresh', async () => {
    const payload = [{ nameHebrew: 'מאריך', taamSound: { id: 's1', audioUrl: '/audio/reference-recordings/s1/file' } }];
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => payload,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const url = `${API_BASE_URL}/taamim`;
    expect(getCachedTaamimCatalog(url)).toBeNull();

    const [first, second] = await Promise.all([
      fetchTaamimCatalogCached(url),
      fetchTaamimCatalogCached(url),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(payload);
    expect(second).toEqual(payload);
    expect(getCachedTaamimCatalog(url)).toEqual(payload);

    await fetchTaamimCatalogCached(url);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await fetchTaamimCatalogCached(url, { forceRefresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('collects deduplicated upcoming exercise audio URLs across lookahead exercises and game modes', () => {
    const urls = collectUpcomingExerciseAudioUrls({
      currentIndex: 0,
      introductoryCount: 1,
      lookahead: 3,
      sessionExercises: [
        { answer: 'מאריך' },
        { answer: 'טרחא' },
        { answer: 'מאריך' },
        { answer: 'סוף פסוק' },
        { answer: 'אתנח' },
      ],
      taamim: [
        { nameHebrew: 'מאריך', taamSound: { audioUrl: '/audio/maarich' } },
        { nameHebrew: 'טרחא', taamSound: { audioUrl: '/audio/tarha' } },
        { nameHebrew: 'סוף פסוק', taamSound: { audioUrl: '/audio/sof-pasuk' } },
        { nameHebrew: 'אתנח', taamSound: { audioUrl: '/audio/atnah' } },
      ],
      maarichGames: new Map([[0, { audioUrl: '/audio/maarich-sample' }]]),
      contrastGames: new Map([
        [
          1,
          {
            clips: [
              { audioUrl: '/audio/contrast-a' },
              { audioUrl: '/audio/contrast-b' },
            ],
          },
        ],
      ]),
    });

    expect(urls).toEqual([
      '/audio/maarich',
      '/audio/tarha',
      '/audio/maarich-sample',
      '/audio/contrast-a',
      '/audio/contrast-b',
      '/audio/sof-pasuk',
    ]);
  });

  it('preloads Web HTMLAudioElement instances and reuses them on acquirePreloadedWebAudio', () => {
    (Platform as { OS: string }).OS = 'web';

    const createdAudios: Array<{
      src: string;
      preload: string;
      currentTime: number;
      load: jest.Mock;
      pause: jest.Mock;
    }> = [];

    const MockAudio = jest.fn().mockImplementation(() => {
      const instance = {
        src: '',
        preload: '',
        currentTime: 1.5,
        load: jest.fn(),
        pause: jest.fn(),
      };
      createdAudios.push(instance);
      return instance;
    });

    (global as { window?: unknown }).window = { Audio: MockAudio };

    const prefetched = prefetchAudioUrls([
      '/audio/reference-recordings/taam-sound-maarich/file',
      '/audio/reference-recordings/taam-sound-maarich/file',
    ]);

    expect(prefetched).toEqual([
      `${API_BASE_URL}/audio/reference-recordings/taam-sound-maarich/file.mp3`,
    ]);
    expect(MockAudio).toHaveBeenCalledTimes(1);
    expect(createdAudios[0].preload).toBe('auto');
    expect(createdAudios[0].load).toHaveBeenCalledTimes(1);

    const acquired = acquirePreloadedWebAudio(prefetched[0]);
    expect(MockAudio).toHaveBeenCalledTimes(1);
    expect(acquired).toBe(createdAudios[0]);
    expect(createdAudios[0].pause).toHaveBeenCalledTimes(1);
    expect(createdAudios[0].currentTime).toBe(0);
  });
});
