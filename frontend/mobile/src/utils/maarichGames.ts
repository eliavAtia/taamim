import { shuffle } from './gameSession';

export interface SampleContext {
  book: string;
  chapter: number;
  verse: number;
  word: string;
  verseText?: string;
}

interface VerseSample {
  id: string;
  audioUrl?: string;
  sampleContext?: SampleContext | null;
}

export interface MaarichGame {
  kind: 'listen-word' | 'find-all';
  audioUrl: string;
  source: string;
  target: string;
  words: string[];
  matches: number[];
}

export interface MaarichReadingGame {
  kind: 'read-word';
  referenceId: string;
  audioUrl: string;
  target: string;
  source: string;
}

const MAARICH = '\u05A5';
const stripMarks = (word: string) => word.normalize('NFD').replace(/[\p{M}׃]/gu, '');
const splitWords = (verse: string) => verse.normalize('NFC').split(/\s+/).filter((word) => /[א-ת]/u.test(word));

export function buildMaarichGames(samples: VerseSample[]): MaarichGame[] {
  const listening: MaarichGame[] = [];
  let findAll: MaarichGame | undefined;

  for (const { audioUrl, sampleContext } of samples) {
    if (!audioUrl || !sampleContext?.verseText) continue;
    const { book, chapter, verse, word } = sampleContext;
    const target = word.normalize('NFC');
    const words = splitWords(sampleContext.verseText);
    if (!target.includes(MAARICH) || !words.includes(target)) continue;
    const source = `${book} ${chapter}:${verse}`;

    const plainTarget = stripMarks(target);
    const options = [...new Set([plainTarget, ...words.map(stripMarks)])].slice(0, 3);
    if (listening.length < 2 && options.length === 3) {
      // Put the target in different positions without changing choices during a retry.
      const targetIndex = (verse + listening.length) % options.length;
      [options[0], options[targetIndex]] = [options[targetIndex], options[0]];
      listening.push({ kind: 'listen-word', audioUrl, source, target, words: options, matches: [targetIndex] });
      continue;
    }

    const matches = words.flatMap((token, index) => token.includes(MAARICH) ? [index] : []);
    if (!findAll && matches.length > 1) {
      findAll = { kind: 'find-all', audioUrl, source, target, words, matches };
    }
  }

  return findAll ? [...listening, findAll] : listening;
}

export function scheduleMaarichGames(samples: VerseSample[], slots: number, random = Math.random) {
  const randomized = shuffle(samples, random);
  const reference = randomized.find(({ id, audioUrl, sampleContext }) =>
    id && audioUrl && sampleContext?.word.includes(MAARICH),
  );
  const games: (MaarichGame | MaarichReadingGame)[] = [];
  if (!reference?.audioUrl || !reference.sampleContext || slots < 1) return new Map<number, (typeof games)[number]>();

  const { book, chapter, verse, word } = reference.sampleContext;
  const target = word.normalize('NFC');
  games.push(...buildMaarichGames(randomized.filter((sample) =>
    sample.id !== reference.id && sample.sampleContext?.word.normalize('NFC') !== target,
  )).slice(0, Math.max(0, slots - 1)));
  games.push({ kind: 'read-word', referenceId: reference.id, audioUrl: reference.audioUrl, target, source: `${book} ${chapter}:${verse}` });

  // Keep the unfamiliar reading task at the end and spread recognition rounds across the available slots.
  return new Map(games.map((game, index) => [
    games.length === 1 ? slots - 1 : Math.floor(index * (slots - 1) / (games.length - 1)),
    game,
  ]));
}

export function isMaarichGameCorrect(game: MaarichGame, selected: number[]): boolean {
  return selected.length === game.matches.length && game.matches.every((index) => selected.includes(index));
}

