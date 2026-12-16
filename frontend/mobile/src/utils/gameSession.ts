export type Difficulty = 1 | 2 | 3;

export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

interface PracticeCandidate {
  id: string;
  kind: string;
  difficulty: Difficulty;
}

export function pickPracticeRounds<T extends PracticeCandidate>(
  pool: T[],
  count: number,
  difficulty: Difficulty,
  first?: T,
  random = Math.random,
): T[] {
  if (count <= 0) return [];
  const eligible = pool.filter((game) => game.difficulty <= difficulty);
  const candidates = eligible.length ? eligible : pool;
  if (!candidates.length) return [];

  const rounds = first ? [first] : [];
  const unused = new Set(candidates.map(({ id }) => id));
  if (first) unused.delete(first.id);
  while (rounds.length < count) {
    if (!unused.size) candidates.forEach(({ id }) => unused.add(id));
    const remaining = candidates.filter(({ id }) => unused.has(id));
    const previous = rounds[rounds.length - 1];
    const different = remaining.filter(({ kind }) => kind !== previous?.kind);
    const available = different.length ? different : remaining;
    const onLevel = available.filter((game) => game.difficulty === difficulty);
    const draw = [...available, ...onLevel];
    const selected = draw[Math.floor(random() * draw.length)];
    rounds.push(selected);
    unused.delete(selected.id);
  }
  return rounds;
}
