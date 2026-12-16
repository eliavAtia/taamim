import { buildMaarichGames, isMaarichGameCorrect, scheduleMaarichGames } from './maarichGames';

const sample = (verse: number, word: string, verseText: string) => ({
  id: `sample-${verse}`,
  audioUrl: `/audio/sample-${verse}`,
  sampleContext: { book: 'בראשית', chapter: 1, verse, word, verseText },
});

const samples = [
  sample(2, 'הָיְתָ֥ה', 'וְהָאָ֗רֶץ הָיְתָ֥ה תֹ֙הוּ֙ וָבֹ֔הוּ'),
  sample(3, 'וַיֹּ֥אמֶר', 'וַיֹּ֥אמֶר אֱלֹהִ֖ים יְהִ֣י א֑וֹר'),
  sample(5, 'וַֽיְהִי־עֶ֥רֶב', 'וַֽיְהִי־עֶ֥רֶב וַֽיְהִי־בֹ֖קֶר י֥וֹם אֶחָֽד׃'),
];

it('uses the recording of the answer and offers distinct words without accent hints', () => {
  const game = buildMaarichGames(samples)[0];
  expect(game.audioUrl).toBe('/audio/sample-2');
  expect(game.words).toHaveLength(3);
  expect(new Set(game.words).size).toBe(3);
  expect(game.words[game.matches[0]]).toBe('היתה');
  expect(isMaarichGameCorrect(game, game.matches)).toBe(true);
});

it('requires selecting all and only the words with Maarich, in any order', () => {
  const game = buildMaarichGames(samples)[2];
  expect(game.kind).toBe('find-all');
  expect(game.matches).toEqual([0, 2]);
  expect(isMaarichGameCorrect(game, [2, 0])).toBe(true);
  expect(isMaarichGameCorrect(game, [0])).toBe(false);
  expect(isMaarichGameCorrect(game, [0, 2, 3])).toBe(false);
});

it('leaves the regular exercises available when sample data is unusable', () => {
  const missingAudio = { ...samples[0], audioUrl: undefined };
  const wrongTarget = sample(4, 'אֶחָֽד', 'וַֽיְהִי־עֶ֥רֶב י֥וֹם אֶחָֽד׃');
  expect(buildMaarichGames([missingAudio, wrongTarget])).toEqual([]);
});

it('schedules a blind reading round last and reserves its exact recording for that round', () => {
  const games = scheduleMaarichGames(samples, 7, () => 0.99);
  const reading = games.get(6);
  expect(reading).toMatchObject({
    kind: 'read-word', referenceId: 'sample-2', target: 'הָיְתָ֥ה', audioUrl: '/audio/sample-2',
  });
  expect([...games.values()].filter((game) => game.kind !== 'read-word')
    .every((game) => game.audioUrl !== reading?.audioUrl)).toBe(true);
  expect(scheduleMaarichGames([], 7).size).toBe(0);
});
