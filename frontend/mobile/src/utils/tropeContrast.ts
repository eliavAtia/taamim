import { shuffle } from './gameSession';
import type { SampleContext } from './maarichGames';

interface ContrastSample {
  id: string;
  audioUrl?: string;
  sampleContext?: SampleContext | null;
}

export interface ContrastClip {
  id: string;
  audioUrl: string;
  trope: string;
  word: string;
}

export interface ContrastRound {
  target: string;
  clips: ContrastClip[];
  correctId: string;
}

export function scheduleTropeContrast(
  maarich: ContrastSample[], tarha: ContrastSample[], slots: number, random = Math.random,
): Map<number, ContrastRound> {
  const clipsFor = (samples: ContrastSample[], trope: string, accent: string) =>
    shuffle(samples.flatMap(({ id, audioUrl, sampleContext }) =>
      audioUrl && sampleContext?.word.includes(accent)
        ? [{ id, audioUrl, trope, word: sampleContext.word }]
        : [],
    ), random);
  const left = clipsFor(maarich, 'מאריך', '\u05A5');
  const right = clipsFor(tarha, 'טרחא', '\u0596');
  const count = Math.min(2, slots, left.length, right.length);
  if (!count) return new Map();

  const targets = shuffle(['מאריך', 'טרחא'], random);
  return new Map(Array.from({ length: count }, (_, index) => {
    const target = targets[index];
    const clips = shuffle([left[index], right[index]], random);
    const correctId = target === 'מאריך' ? left[index].id : right[index].id;
    const position = index === 0 ? Math.min(1, slots - count) : slots - 1;
    return [position, { target, clips, correctId }];
  }));
}
