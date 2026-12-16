import { pickPracticeRounds } from './gameSession';

const pool = [
  { id: 'a', kind: 'symbol', difficulty: 1 },
  { id: 'b', kind: 'listen', difficulty: 1 },
  { id: 'c', kind: 'match', difficulty: 2 },
  { id: 'd', kind: 'sequence', difficulty: 3 },
] as const;

it('respects difficulty and draws unique candidates before repeating them', () => {
  const rounds = pickPracticeRounds([...pool], 4, 2, pool[0], () => 0);
  expect(rounds[0]).toBe(pool[0]);
  expect(new Set(rounds.slice(0, 3).map(({ id }) => id)).size).toBe(3);
  expect(rounds.every(({ difficulty }) => difficulty <= 2)).toBe(true);
});
