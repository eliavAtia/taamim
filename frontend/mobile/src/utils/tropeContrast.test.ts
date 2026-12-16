import { scheduleTropeContrast } from './tropeContrast';

const sample = (id: string, word: string) => ({
  id, audioUrl: `/audio/${id}`, sampleContext: { book: 'בראשית', chapter: 1, verse: 2, word },
});

const maarich = [sample('m1', 'הָיְתָ֥ה'), sample('m2', 'וַיֹּ֥אמֶר')];
const tarha = [sample('t1', 'בְּרֵאשִׁ֖ית'), sample('t2', 'וְחֹ֖שֶׁךְ')];

it('makes two different pairs and asks for both tropes without relying on clip order', () => {
  const rounds = [...scheduleTropeContrast(maarich, tarha, 7, () => 0.99).values()];
  expect(rounds).toHaveLength(2);
  expect(new Set(rounds.map(({ target }) => target))).toEqual(new Set(['מאריך', 'טרחא']));
  expect(new Set(rounds.flatMap(({ clips }) => clips.map(({ id }) => id))).size).toBe(4);
  for (const { clips, target, correctId } of rounds) {
    expect(clips.find(({ id }) => id === correctId)?.trope).toBe(target);
  }
  const reversed = [...scheduleTropeContrast(maarich, tarha, 7, () => 0).values()][0];
  expect(reversed.clips[0].trope).toBe('טרחא');
  expect(reversed.correctId).toBe(reversed.clips[0].id);
});

it('leaves regular exercises in place when either trope has no playable sample', () => {
  expect(scheduleTropeContrast(maarich, [], 7).size).toBe(0);
  expect(scheduleTropeContrast(maarich, [sample('wrong', 'הָיְתָ֥ה')], 7).size).toBe(0);
});
