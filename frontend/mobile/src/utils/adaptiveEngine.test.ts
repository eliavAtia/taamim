import { Platform } from 'react-native';
import {
  canRunExpressive,
  computeRetrievability,
  computeReviewPriority,
  createInitialAdaptiveState,
  createInitialBktState,
  createInitialFsrsCard,
  fsrsRetrievability,
  GAME_TYPE_CHANNEL,
  generateAdaptiveSession,
  getChannelForGameType,
  getChannelRetryCount,
  getCooldownChannelsForTrope,
  getRetryAction,
  isChannelInCooldown,
  isComboEligible,
  isFsrsCardReviewed,
  isInCooldown,
  needsExpressiveRampUp,
  pickDistractor,
  recordAdaptiveAttempt,
  resetSessionRetries,
  updateBktMastery,
  updateFsrsCard,
  updateSessionCooldowns,
} from './adaptiveEngine';
import { clearAdaptiveState, readAdaptiveState, writeAdaptiveState } from './adaptiveStorage';

jest.mock('expo-file-system', () => ({
  Paths: { document: 'document' },
  File: class {
    exists = false;
    create() {}
    textSync() {
      return '';
    }
    writeSync() {}
  },
}));

describe('Adaptive Learning Engine (3-Channel: visual / auditory / expressive)', () => {
  const fixedNow = new Date('2026-12-18T12:00:00.000Z');

  it('maps all 12 discovered mini-games accurately across visual, auditory, and expressive channels', () => {
    expect(Object.keys(GAME_TYPE_CHANNEL)).toHaveLength(12);
    expect(getChannelForGameType('intro_card')).toBe('visual');
    expect(getChannelForGameType('symbol_tap')).toBe('visual');
    expect(getChannelForGameType('match_tropes')).toBe('visual');
    expect(getChannelForGameType('word_spotter')).toBe('visual');
    expect(getChannelForGameType('find_all_in_verse')).toBe('visual');
    expect(getChannelForGameType('complete_sequence')).toBe('visual');
    expect(getChannelForGameType('ear_recognition')).toBe('auditory');
    expect(getChannelForGameType('listen_word')).toBe('auditory');
    expect(getChannelForGameType('trope_contrast')).toBe('auditory');
    expect(getChannelForGameType('guided_chant')).toBe('expressive');
    expect(getChannelForGameType('read_word')).toBe('expressive');
    expect(getChannelForGameType('free_word')).toBe('expressive');
  });

  it('updates visual, auditory, and expressive BKT independently with strict confusion isolation', () => {
    const visInit = createInitialBktState('visual', { optionCount: 4 });
    const audInit = createInitialBktState('auditory', { optionCount: 2, gameType: 'trope_contrast' });
    const expInit = createInitialBktState('expressive', { gameType: 'free_word' });

    expect(visInit.pGuess).toBeCloseTo(0.25, 4);
    expect(audInit.pGuess).toBeCloseTo(0.5, 4);
    expect(expInit.pGuess).toBeCloseTo(0.02, 4);

    // Expressive jumps faster per correct attempt than 2-option auditory contrast
    const expGain = updateBktMastery(expInit, true).pKnown - expInit.pKnown;
    const contrastGain = updateBktMastery(audInit, true).pKnown - audInit.pKnown;
    expect(expGain).toBeGreaterThan(contrastGain * 2);

    // Visual mistake must NOT penalize auditory, expressive, or auditory confusion matrices
    let state = createInitialAdaptiveState(fixedNow);
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 },
      fixedNow,
    );
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'מאריך', gameType: 'guided_chant', feedbackTier: 'good', accuracyScore: 76 },
      fixedNow,
    );

    const audBefore = { ...state.taamim['מאריך'].auditory.bkt };
    const expBefore = { ...state.taamim['מאריך'].expressive.bkt };
    const audMatrixBefore = JSON.stringify(state.auditoryConfusionMatrix);

    state = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'מאריך',
        gameType: 'symbol_tap',
        isCorrect: false,
        chosenTropeId: 'רביע',
        optionCount: 4,
      },
      fixedNow,
    );

    expect(state.taamim['מאריך'].visual.bkt.attempts).toBe(1);
    expect(state.taamim['מאריך'].visual.bkt.pKnown).toBeLessThan(0.25);
    expect(state.visualConfusionMatrix['מאריך']['רביע']).toBeCloseTo(1.0, 2);

    // Untouched auditory & expressive state and auditory matrices
    expect(state.taamim['מאריך'].auditory.bkt).toEqual(audBefore);
    expect(state.taamim['מאריך'].expressive.bkt).toEqual(expBefore);
    expect(JSON.stringify(state.auditoryConfusionMatrix)).toBe(audMatrixBefore);
    expect(JSON.stringify(state.confusionMatrix)).toBe(audMatrixBefore);
  });

  it('never unlocks expressive exercises when visual mastery is high (>=0.90) but auditory mastery is low', () => {
    let state = createInitialAdaptiveState(fixedNow);
    // Push visual mastery >= 0.90 while keeping auditory mastery low (~0.30)
    for (let i = 0; i < 6; i += 1) {
      state = recordAdaptiveAttempt(
        state,
        { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1100 },
        fixedNow,
      );
      state = recordAdaptiveAttempt(
        state,
        { tropeId: 'טרחא', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1100 },
        fixedNow,
      );
    }
    expect(state.taamim['מאריך'].visual.bkt.pKnown).toBeGreaterThanOrEqual(0.9);
    expect(state.taamim['מאריך'].auditory.bkt.pKnown).toBeLessThan(0.4);
    expect(canRunExpressive(state.taamim['מאריך'])).toBe(false);

    const isExpressive = (gameType: string) =>
      gameType === 'guided_chant' || gameType === 'read_word' || gameType === 'free_word';

    for (const mode of ['mixed', 'unit_focus', 'review_past'] as const) {
      const session = generateAdaptiveSession(state, ['מאריך', 'טרחא'], {
        sessionMode: mode,
        unitItemIds: ['מאריך', 'טרחא'],
        pastItemIds: ['מאריך', 'טרחא'],
        freeWordUnlocked: true,
        recentSessionAccuracy: 0.95,
        length: 8,
        now: fixedNow,
        rng: () => 0.3,
      });
      expect(session.length).toBeGreaterThanOrEqual(6);
      expect(session.some((ex) => isExpressive(ex.gameType))).toBe(false);
    }
  });

  it('satisfies FSRS R(S, S) ≈ 0.90, awards 1.1x stability on free_word excellent, and avoids ease hell', () => {
    expect(fsrsRetrievability(5, 5)).toBeCloseTo(0.9, 5);
    expect(fsrsRetrievability(12.5, 12.5)).toBeCloseTo(0.9, 5);

    const card = createInitialFsrsCard();
    const firstGood = updateFsrsCard(card, 3, fixedNow);
    expect(firstGood.reps).toBe(1);
    expect(firstGood.stability).toBeCloseTo(3.1, 3);
    const threePointOneDaysLater = new Date(fixedNow.getTime() + 3.1 * 86400 * 1000);
    expect(computeRetrievability(firstGood, threePointOneDaysLater)).toBeCloseTo(0.9, 4);

    let struggled = firstGood;
    for (let i = 0; i < 10; i += 1) {
      struggled = updateFsrsCard(struggled, 1, new Date(fixedNow.getTime() + (i + 1) * 86400 * 1000));
    }
    expect(struggled.stability).toBeGreaterThanOrEqual(0.25);
    expect(struggled.difficulty).toBeLessThanOrEqual(10.0);

    const recovered = updateFsrsCard(struggled, 4, new Date(fixedNow.getTime() + 12 * 86400 * 1000));
    expect(recovered.stability).toBeGreaterThan(struggled.stability);
    expect(recovered.difficulty).toBeLessThan(struggled.difficulty);

    let s1 = createInitialAdaptiveState(fixedNow);
    s1 = recordAdaptiveAttempt(
      s1,
      { tropeId: 'מאריך', gameType: 'guided_chant', feedbackTier: 'excellent' },
      fixedNow,
    );
    let s2 = createInitialAdaptiveState(fixedNow);
    s2 = recordAdaptiveAttempt(
      s2,
      { tropeId: 'מאריך', gameType: 'free_word', feedbackTier: 'excellent' },
      fixedNow,
    );
    expect(s2.taamim['מאריך'].expressive.fsrs.stability).toBeCloseTo(
      s1.taamim['מאריך'].expressive.fsrs.stability * 1.1,
      5,
    );
    expect(s2.taamim['מאריך'].auditory.bkt.pKnown).toBeGreaterThan(0.2);
  });

  it('never penalizes BKT, FSRS, confusion matrices, or retry streak on too_short / technical errors', () => {
    let state = createInitialAdaptiveState(fixedNow);
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'טרחא', gameType: 'guided_chant', feedbackTier: 'excellent' },
      fixedNow,
    );
    const snapshot = JSON.stringify(state);

    const afterTooShort = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'טרחא',
        gameType: 'guided_chant',
        feedbackTier: 'retry',
        primaryIssue: 'too_short',
      },
      fixedNow,
    );
    expect(afterTooShort).toBe(state);
    expect(JSON.stringify(afterTooShort)).toBe(snapshot);

    const afterTechErr = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'טרחא',
        gameType: 'guided_chant',
        feedbackTier: 'retry',
        isTechnicalError: true,
      },
      fixedNow,
    );
    expect(afterTechErr).toBe(state);
  });

  it('updates auditory confusion matrix and prioritizes confused pairs like SHENEY_GERISHIN <-> TALSHA', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const candidates = ['TALSHA', 'REVIA', 'SOF_PASUK'];

    let talshaPicks = 0;
    for (let i = 0; i < 40; i += 1) {
      const picked = pickDistractor(
        'SHENEY_GERISHIN',
        candidates,
        state.auditoryConfusionMatrix,
        1.5,
        () => (i + 0.5) / 40,
      );
      if (picked === 'TALSHA') talshaPicks += 1;
    }
    expect(talshaPicks).toBeGreaterThan(20);

    for (let i = 0; i < 3; i += 1) {
      state = recordAdaptiveAttempt(
        state,
        {
          tropeId: 'SHENEY_GERISHIN',
          chosenTropeId: 'TALSHA',
          gameType: 'trope_contrast',
          isCorrect: false,
        },
        fixedNow,
      );
    }
    expect(state.auditoryConfusionMatrix.SHENEY_GERISHIN.TALSHA).toBeCloseTo(4.5, 2);
    expect(state.confusionMatrix.SHENEY_GERISHIN.TALSHA).toBeCloseTo(4.5, 2);
    expect(state.visualConfusionMatrix.SHENEY_GERISHIN).toBeUndefined();

    state = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'SHENEY_GERISHIN',
        contrastTropeId: 'TALSHA',
        gameType: 'trope_contrast',
        isCorrect: true,
        responseTimeMs: 1800,
      },
      fixedNow,
    );
    expect(state.auditoryConfusionMatrix.SHENEY_GERISHIN.TALSHA).toBeLessThan(4.5);
  });

  it('builds the visual-first 6-exercise introduce_new sequence and respects expressive gate', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const past = ['טרחא', 'סוף פסוק', 'רביע'];
    for (const trope of past) {
      state = recordAdaptiveAttempt(
        state,
        { tropeId: trope, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 },
        fixedNow,
      );
      state = recordAdaptiveAttempt(
        state,
        { tropeId: trope, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1600 },
        fixedNow,
      );
    }

    const start = performance.now();
    const intro = generateAdaptiveSession(state, past, {
      sessionMode: 'introduce_new',
      targetNewTropeId: 'מאריך',
      pastItemIds: past,
      now: fixedNow,
      rng: () => 0.3,
    });
    expect(performance.now() - start).toBeLessThan(5);

    expect(intro).toHaveLength(6);
    expect(intro.every((e) => e.tropeId === 'מאריך' && e.sourcePool === 'new')).toBe(true);
    expect(intro[0].gameType).toBe('intro_card');
    expect(intro[1].gameType).toBe('symbol_tap');
    expect(intro[1].distractorIds?.[0]).not.toBe('טרחא'); // distant visual distractor
    expect(intro[2].gameType).toBe('word_spotter');
    expect(intro[3].gameType).toBe('ear_recognition');
    expect(intro[4].gameType).toBe('trope_contrast');
    // Since מאריך auditory mastery is still low (< 0.70), closing must stay auditory
    expect(intro[5].gameType).toBe('ear_recognition');
  });

  it('supports unit_focus, review_past, mixed, and 3-channel combo gating/scaffolding in <5ms', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const combos = { 'combo:MAARICH+TARHA': ['מאריך', 'טרחא'] };
    const tenDaysAgo = new Date(fixedNow.getTime() - 10 * 86400 * 1000);

    // Master only visual first -> combo MUST remain locked until auditory >= 0.65 too
    for (let i = 0; i < 4; i += 1) {
      state = recordAdaptiveAttempt(state, { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      state = recordAdaptiveAttempt(state, { tropeId: 'טרחא', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
    }
    expect(isComboEligible(state, 'combo:MAARICH+TARHA', combos)).toBe(false);
    expect(isComboEligible(state, 'combo:MAARICH+TARHA')).toBe(true);

    // Master auditory too -> combo unlocks & expressive gate opens
    for (let i = 0; i < 5; i += 1) {
      state = recordAdaptiveAttempt(state, { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      state = recordAdaptiveAttempt(state, { tropeId: 'טרחא', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
    }
    expect(isComboEligible(state, 'combo:MAARICH+TARHA', combos)).toBe(true);

    // Add overdue past trope + weak expressive trope
    state = recordAdaptiveAttempt(state, { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'אתנח' }, tenDaysAgo);
    state = recordAdaptiveAttempt(state, { tropeId: 'אתנח', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1500 }, fixedNow);
    state = recordAdaptiveAttempt(state, { tropeId: 'סוף פסוק', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 }, tenDaysAgo);

    const tUnit = performance.now();
    const unitSession = generateAdaptiveSession(state, ['מאריך', 'טרחא', 'סוף פסוק', 'אתנח'], {
      sessionMode: 'unit_focus',
      unitItemIds: ['מאריך', 'טרחא', 'combo:MAARICH+TARHA'],
      pastItemIds: ['סוף פסוק', 'אתנח'],
      comboDefinitions: combos,
      length: 7,
      now: fixedNow,
      rng: () => 0.25,
    });
    expect(performance.now() - tUnit).toBeLessThan(5);
    expect(unitSession.filter((e) => e.sourcePool === 'unit').length).toBe(5);
    expect(unitSession.filter((e) => e.sourcePool === 'past').length).toBe(2);
    expect(unitSession.some((e) => e.isCombo && e.tropeId === 'combo:MAARICH+TARHA')).toBe(true);

    const pastItems = ['מאריך', 'טרחא', 'אתנח', 'רביע', 'combo:MAARICH+TARHA'];
    expect(computeReviewPriority(state, 'רביע', pastItems, fixedNow)).toBeGreaterThan(
      computeReviewPriority(state, 'מאריך', pastItems, fixedNow),
    );
    const tReview = performance.now();
    const reviewSession = generateAdaptiveSession(state, [...pastItems, 'זקף קטון'], {
      sessionMode: 'review_past',
      pastItemIds: pastItems,
      comboDefinitions: combos,
      length: 7,
      now: fixedNow,
      rng: () => 0.35,
    });
    expect(performance.now() - tReview).toBeLessThan(5);
    expect(reviewSession.every((e) => e.sourcePool === 'past' && pastItems.includes(e.tropeId))).toBe(true);
    expect(reviewSession.find((e) => e.phase === 'focus')?.tropeId).toBe('רביע');

    // Mixed mode default with mastered free_word
    for (let i = 0; i < 6; i += 1) {
      state = recordAdaptiveAttempt(state, { tropeId: 'מאריך', gameType: 'guided_chant', feedbackTier: 'excellent' }, fixedNow);
    }
    const mixedSession = generateAdaptiveSession(state, ['מאריך', 'טרחא'], {
      length: 7,
      freeWordUnlocked: true,
      recentSessionAccuracy: 0.9,
      now: fixedNow,
      rng: () => 0.4,
    });
    expect(mixedSession).toHaveLength(7);
    expect(mixedSession.some((e) => e.gameType === 'free_word')).toBe(true);

    // 2 consecutive real retries on combo -> scaffold points to weakest constituent
    state = recordAdaptiveAttempt(state, { tropeId: 'combo:MAARICH+TARHA', gameType: 'guided_chant', feedbackTier: 'retry', primaryIssue: 'direction' }, fixedNow);
    state = recordAdaptiveAttempt(state, { tropeId: 'combo:MAARICH+TARHA', gameType: 'guided_chant', feedbackTier: 'retry', primaryIssue: 'direction' }, fixedNow);
    const scaffold = getRetryAction(state, 'combo:MAARICH+TARHA', 'direction', false, combos['combo:MAARICH+TARHA']);
    expect(scaffold.action).toBe('offer_scaffold');
    expect(scaffold.penalize).toBe(false);
    expect(scaffold.scaffoldTropeId).toBeTruthy();
    expect(scaffold.comboParts).toEqual(['מאריך', 'טרחא']);
  });

  it('enforces Anti-Frustration retry progression (technical -> hint -> scaffold -> skip)', () => {
    let state = createInitialAdaptiveState(fixedNow);
    expect(getRetryAction(state, 'טרחא', 'too_short').action).toBe('technical_retry');

    state = recordAdaptiveAttempt(state, { tropeId: 'טרחא', gameType: 'guided_chant', feedbackTier: 'retry', primaryIssue: 'direction' }, fixedNow);
    expect(getRetryAction(state, 'טרחא', 'direction').action).toBe('stay_with_hint');

    state = recordAdaptiveAttempt(state, { tropeId: 'טרחא', gameType: 'guided_chant', feedbackTier: 'retry', primaryIssue: 'direction' }, fixedNow);
    expect(getRetryAction(state, 'טרחא', 'direction').action).toBe('offer_scaffold');

    state = recordAdaptiveAttempt(state, { tropeId: 'טרחא', gameType: 'guided_chant', feedbackTier: 'retry', primaryIssue: 'direction' }, fixedNow);
    expect(getRetryAction(state, 'טרחא', 'direction').action).toBe('allow_skip_and_requeue');
  });

  it('persists 3-channel state and migrates legacy 2-channel JSON safely', () => {
    const store = new Map<string, string>();
    const prevOs = Platform.OS;
    const prevStorage = (globalThis as any).localStorage;

    (Platform as any).OS = 'web';
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };

    try {
      const legacyPayload = JSON.stringify({
        version: 1,
        taamim: {
          מאריך: {
            tropeId: 'מאריך',
            receptive: {
              bkt: createInitialBktState('auditory'),
              fsrs: createInitialFsrsCard(),
            },
            expressive: {
              bkt: createInitialBktState('expressive'),
              fsrs: createInitialFsrsCard(),
              lastPrimaryIssue: null,
            },
            consecutiveRetries: 3,
          },
        },
        confusionMatrix: { מאריך: { טרחא: 2 } },
        updatedAt: fixedNow.toISOString(),
      });
      store.set('taamim-adaptive-v1-legacy-user', legacyPayload);

      const migrated = readAdaptiveState('legacy-user');
      expect(migrated.taamim['מאריך'].visual.bkt.pInit).toBe(0.2);
      expect(migrated.taamim['מאריך'].auditory.bkt.pInit).toBe(0.2);
      expect(migrated.auditoryConfusionMatrix['מאריך']['טרחא']).toBe(2);
      expect(migrated.visualConfusionMatrix).toEqual({});
      expect(migrated.taamim['מאריך'].consecutiveRetries).toBe(0);
      expect(migrated.taamim['מאריך'].channelRetries).toEqual({
        visual: 0,
        auditory: 0,
        expressive: 0,
      });

      const updated = recordAdaptiveAttempt(
        migrated,
        { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 },
        fixedNow,
      );
      writeAdaptiveState('legacy-user', updated);
      expect(readAdaptiveState('legacy-user').taamim['מאריך'].visual.bkt.attempts).toBe(1);

      store.set('taamim-adaptive-v1-user-corrupt', '{not-valid-json');
      expect(readAdaptiveState('user-corrupt').visualConfusionMatrix).toEqual({});

      clearAdaptiveState('legacy-user');
      expect(readAdaptiveState('legacy-user').taamim).toEqual({});
    } finally {
      (Platform as any).OS = prevOs;
      (globalThis as any).localStorage = prevStorage;
    }
  });

  it('prevents identical consecutive (tropeId, gameType) or contrast pairs across session modes', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const tropes = ['מאריך', 'טרחא', 'אתנח', 'סוף פסוק', 'רביע'];
    for (const trope of tropes) {
      state = recordAdaptiveAttempt(
        state,
        { tropeId: trope, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1300 },
        new Date(fixedNow.getTime() - 2 * 86400 * 1000),
      );
      state = recordAdaptiveAttempt(
        state,
        { tropeId: trope, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1500 },
        fixedNow,
      );
    }
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'אתנח' },
      new Date(fixedNow.getTime() - 5 * 86400 * 1000),
    );

    const samePair = (a: any, b: any) =>
      (a.tropeId === b.tropeId && a.gameType === b.gameType) ||
      (a.gameType === 'trope_contrast' &&
        b.gameType === 'trope_contrast' &&
        a.contrastTropeId &&
        b.contrastTropeId &&
        ((a.tropeId === b.tropeId && a.contrastTropeId === b.contrastTropeId) ||
          (a.tropeId === b.contrastTropeId && a.contrastTropeId === b.tropeId)));

    for (const mode of ['mixed', 'unit_focus', 'review_past'] as const) {
      const session = generateAdaptiveSession(state, tropes, {
        sessionMode: mode,
        unitItemIds: ['אתנח', 'רביע'],
        pastItemIds: ['מאריך', 'טרחא', 'סוף פסוק'],
        length: 8,
        now: fixedNow,
        rng: () => 0.3,
      });
      expect(session).toHaveLength(8);
      for (let i = 1; i < session.length; i += 1) {
        expect(samePair(session[i - 1], session[i])).toBe(false);
      }
    }
  });

  it('excludes session-cooldown tropes from closing targets and distractors, and re-enables them in a new session', () => {
    let state = createInitialAdaptiveState(fixedNow);
    let sessionCooldowns: Record<string, ('visual' | 'auditory' | 'expressive')[]> = {};
    const tropes = ['מאריך', 'טרחא', 'אתנח', 'רביע'];
    for (const trope of ['מאריך', 'טרחא', 'אתנח']) {
      state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 }, fixedNow);
    }
    // Put רביע auditory channel into session cooldown (3 consecutive retries)
    for (let i = 0; i < 3; i += 1) {
      const outcome = {
        tropeId: 'רביע',
        gameType: 'ear_recognition' as const,
        isCorrect: false,
        chosenTropeId: 'אתנח',
      };
      state = recordAdaptiveAttempt(state, outcome, fixedNow);
      sessionCooldowns = updateSessionCooldowns(sessionCooldowns, state, outcome);
    }
    expect(getCooldownChannelsForTrope('רביע', sessionCooldowns)).toEqual(['auditory']);
    expect(isChannelInCooldown('רביע', 'auditory', sessionCooldowns)).toBe(true);
    expect(isChannelInCooldown('רביע', 'visual', sessionCooldowns)).toBe(false);
    expect(isInCooldown(state, 'רביע', 'auditory', sessionCooldowns)).toBe(true);

    const activeSession = generateAdaptiveSession(state, tropes, {
      sessionMode: 'mixed',
      length: 8,
      now: fixedNow,
      rng: () => 0.25,
      cooldownChannelsByTrope: sessionCooldowns,
    });
    const closingItems = activeSession.filter((ex) => ex.phase === 'closing');
    expect(closingItems.length).toBeGreaterThanOrEqual(1);
    for (const ex of closingItems) {
      expect(ex.tropeId).not.toBe('רביע');
      expect(ex.contrastTropeId).not.toBe('רביע');
    }

    // Fresh session without sessionCooldowns removes any cross-session lockout immediately.
    const freshSession = generateAdaptiveSession(state, tropes, {
      sessionMode: 'review_past',
      pastItemIds: ['רביע', 'מאריך'],
      length: 6,
      now: fixedNow,
      rng: () => 0.25,
    });
    expect(freshSession.some((ex) => ex.tropeId === 'רביע' && getChannelForGameType(ex.gameType) === 'auditory')).toBe(true);
  });

  it('isolates 3+ expressive failures to the expressive channel only and allows visual/auditory recovery', () => {
    let state = createInitialAdaptiveState(fixedNow);
    let sessionCooldowns: Record<string, ('visual' | 'auditory' | 'expressive')[]> = {};
    const tropes = ['מאריך', 'טרחא', 'אתנח'];

    // Master visual & auditory on מאריך so expressive gate P(L_aud) >= 0.70 is open.
    for (let i = 0; i < 4; i += 1) {
      state = recordAdaptiveAttempt(state, { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      state = recordAdaptiveAttempt(state, { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1300 }, fixedNow);
    }
    for (const other of ['טרחא', 'אתנח']) {
      state = recordAdaptiveAttempt(state, { tropeId: other, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      state = recordAdaptiveAttempt(state, { tropeId: other, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1300 }, fixedNow);
    }
    expect(canRunExpressive(state.taamim['מאריך'])).toBe(true);

    // Trigger 3 consecutive expressive pitch failures on מאריך.
    for (let i = 0; i < 3; i += 1) {
      const outcome = {
        tropeId: 'מאריך',
        gameType: 'guided_chant' as const,
        isCorrect: false,
        feedbackTier: 'retry' as const,
        primaryIssue: 'pitch',
        accuracyScore: 48,
      };
      state = recordAdaptiveAttempt(state, outcome, fixedNow);
      sessionCooldowns = updateSessionCooldowns(sessionCooldowns, state, outcome);
    }

    expect(getChannelRetryCount(state, 'מאריך', 'expressive')).toBe(3);
    expect(getChannelRetryCount(state, 'מאריך', 'visual')).toBe(0);
    expect(getChannelRetryCount(state, 'מאריך', 'auditory')).toBe(0);
    expect(getCooldownChannelsForTrope('מאריך', sessionCooldowns)).toEqual(['expressive']);

    const expRetry = getRetryAction(state, 'מאריך', 'pitch', false, undefined, 'expressive');
    expect(expRetry.action).toBe('allow_skip_and_requeue');
    expect(expRetry.cooldownChannel).toBe('expressive');
    expect(getRetryAction(state, 'מאריך', null, false, undefined, 'visual').action).toBe('stay_with_hint');

    for (const mode of ['mixed', 'unit_focus', 'review_past'] as const) {
      const session = generateAdaptiveSession(state, tropes, {
        sessionMode: mode,
        unitItemIds: ['מאריך', 'טרחא'],
        pastItemIds: ['מאריך', 'טרחא', 'אתנח'],
        freeWordUnlocked: true,
        length: 8,
        now: fixedNow,
        rng: () => 0.3,
        cooldownChannelsByTrope: sessionCooldowns,
      });

      const maarichExpressive = session.filter(
        (ex) => ex.tropeId === 'מאריך' && getChannelForGameType(ex.gameType) === 'expressive',
      );
      expect(maarichExpressive).toHaveLength(0);

      const maarichRecovery = session.filter(
        (ex) =>
          ex.tropeId === 'מאריך' &&
          (getChannelForGameType(ex.gameType) === 'visual' ||
            getChannelForGameType(ex.gameType) === 'auditory'),
      );
      expect(maarichRecovery.length).toBeGreaterThanOrEqual(1);

      const closingItems = session.filter((ex) => ex.phase === 'closing');
      for (const ex of closingItems) {
        expect(ex.tropeId).not.toBe('מאריך');
        expect(ex.contrastTropeId).not.toBe('מאריך');
      }
    }

    // New session: clear cooldowns & resetSessionRetries keeps BKT/FSRS/matrices intact and unlocks expressive again.
    const pVisBefore = state.taamim['מאריך'].visual.bkt.pKnown;
    const pAudBefore = state.taamim['מאריך'].auditory.bkt.pKnown;
    const sAudBefore = state.taamim['מאריך'].auditory.fsrs.stability;
    const resetState = resetSessionRetries(state);
    expect(resetState.taamim['מאריך'].consecutiveRetries).toBe(0);
    expect(resetState.taamim['מאריך'].channelRetries).toEqual({ visual: 0, auditory: 0, expressive: 0 });
    expect(resetState.taamim['מאריך'].visual.bkt.pKnown).toBe(pVisBefore);
    expect(resetState.taamim['מאריך'].auditory.bkt.pKnown).toBe(pAudBefore);
    expect(resetState.taamim['מאריך'].auditory.fsrs.stability).toBe(sAudBefore);

    const unlockedSession = generateAdaptiveSession(resetState, tropes, {
      sessionMode: 'mixed',
      length: 8,
      now: fixedNow,
      rng: () => 0.3,
    });
    expect(
      unlockedSession.some(
        (ex) => ex.tropeId === 'מאריך' && getChannelForGameType(ex.gameType) === 'expressive',
      ),
    ).toBe(true);
  });

  it('picks a visual exercise for an interleaved trope whose visual channel is due while auditory is healthy', () => {
    let state = createInitialAdaptiveState(fixedNow);
    // Strong recent tropes so טרחא lands in interleave (with R_vis < 0.90 and R_aud >= 0.94)
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 },
      fixedNow,
    );
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1200 },
      fixedNow,
    );
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'אתנח', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'רביע' },
      new Date(fixedNow.getTime() - 10 * 86400 * 1000),
    );
    // טרחא: visual reviewed 4 days ago (stability=3.1 -> R_vis < 0.90), auditory reviewed today (R_aud = 1.0)
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'טרחא', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 3000 },
      new Date(fixedNow.getTime() - 4 * 86400 * 1000),
    );
    state = recordAdaptiveAttempt(
      state,
      { tropeId: 'טרחא', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1200 },
      fixedNow,
    );

    const rVis = computeRetrievability(state.taamim['טרחא'].visual.fsrs, fixedNow);
    const rAud = computeRetrievability(state.taamim['טרחא'].auditory.fsrs, fixedNow);
    expect(rVis).toBeLessThan(0.9);
    expect(rAud).toBeGreaterThanOrEqual(0.94);

    const session = generateAdaptiveSession(state, ['מאריך', 'טרחא', 'אתנח'], {
      sessionMode: 'review_past',
      pastItemIds: ['מאריך', 'טרחא', 'אתנח'],
      length: 7,
      now: fixedNow,
      rng: () => 0.3,
    });
    const tarhaInterleave = session.find((ex) => ex.phase === 'interleave' && ex.tropeId === 'טרחא');
    expect(tarhaInterleave).toBeDefined();
    expect(getChannelForGameType(tarhaInterleave!.gameType)).toBe('visual');
  });

  it('keeps initial S and R consistent (S=0 never produces R=0.82)', () => {
    const freshCard = createInitialFsrsCard();
    expect(freshCard.stability).toBe(0);
    expect(isFsrsCardReviewed(freshCard)).toBe(false);
    expect(computeRetrievability(freshCard, fixedNow)).toBe(0);

    const reviewed = updateFsrsCard(freshCard, 3, fixedNow);
    expect(isFsrsCardReviewed(reviewed)).toBe(true);
    expect(reviewed.stability).toBeGreaterThan(0);
    expect(computeRetrievability(reviewed, fixedNow)).toBeCloseTo(1.0, 5);
  });

  it('guarantees true interleaving with no back-to-back same-trope across focus -> interleave -> closing', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const tropes = ['מאריך', 'טרחא', 'אתנח', 'סוף פסוק', 'רביע'];
    const twoDaysAgo = new Date(fixedNow.getTime() - 2 * 86400 * 1000);
    const fiveDaysAgo = new Date(fixedNow.getTime() - 5 * 86400 * 1000);

    for (const trope of ['מאריך', 'טרחא', 'סוף פסוק']) {
      state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, twoDaysAgo);
      state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 }, twoDaysAgo);
    }
    state = recordAdaptiveAttempt(state, { tropeId: 'אתנח', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'רביע' }, fiveDaysAgo);
    state = recordAdaptiveAttempt(state, { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'אתנח' }, fiveDaysAgo);

    for (const mode of ['mixed', 'unit_focus', 'review_past'] as const) {
      for (const length of [6, 7, 8] as const) {
        const pastPool = mode === 'review_past' ? tropes : ['מאריך', 'טרחא', 'סוף פסוק'];
        const session = generateAdaptiveSession(state, tropes, {
          sessionMode: mode,
          unitItemIds: ['אתנח', 'רביע'],
          pastItemIds: pastPool,
          length,
          now: fixedNow,
          rng: () => 0.35,
        });
        expect(session).toHaveLength(length);
        for (let i = 1; i < session.length; i += 1) {
          const prev = session[i - 1];
          const curr = session[i];
          if (
            (prev.phase === 'focus' && curr.phase === 'interleave') ||
            (prev.phase === 'interleave' && curr.phase === 'interleave') ||
            (prev.phase === 'interleave' && curr.phase === 'closing')
          ) {
            expect(curr.tropeId).not.toBe(prev.tropeId);
          }
          if (curr.phase === 'interleave' && i >= 2 && (mode === 'mixed' || mode === 'review_past')) {
            const prev2 = session[i - 2];
            // With >= 4 distinct tropes in the active pool, interleave avoids the previous 2 slots too.
            expect(curr.tropeId).not.toBe(prev2.tropeId);
          }
        }
      }
    }
  });

  it('guards low-P(L_exp) tropes with safe expressive ramp-up (no read_word/free_word and max 1 expressive in focus)', () => {
    let state = createInitialAdaptiveState(fixedNow);
    const tropes = ['מאריך', 'טרחא', 'רביע'];

    for (const trope of tropes) {
      for (let i = 0; i < 4; i += 1) {
        state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
        state = recordAdaptiveAttempt(state, { tropeId: trope, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1200 }, fixedNow);
      }
    }
    // Give רביע open auditory gate (P(L_aud) >= 0.90) but very weak expressive state with pitch issue.
    state = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'רביע',
        gameType: 'guided_chant',
        isCorrect: false,
        feedbackTier: 'retry',
        primaryIssue: 'pitch',
        accuracyScore: 45,
      },
      fixedNow,
    );
    state = {
      ...state,
      taamim: {
        ...state.taamim,
        רביע: {
          ...state.taamim['רביע'],
          expressive: {
            ...state.taamim['רביע'].expressive,
            bkt: { ...state.taamim['רביע'].expressive.bkt, pKnown: 0.13 },
            fsrs: { ...state.taamim['רביע'].expressive.fsrs, stability: 0.25 },
            lastPrimaryIssue: 'pitch',
          },
        },
      },
    };

    expect(state.taamim['רביע'].auditory.bkt.pKnown).toBeGreaterThanOrEqual(0.9);
    expect(needsExpressiveRampUp(state.taamim['רביע'])).toBe(true);

    for (const mode of ['mixed', 'unit_focus', 'review_past'] as const) {
      const session = generateAdaptiveSession(state, tropes, {
        sessionMode: mode,
        unitItemIds: ['רביע', 'מאריך'],
        pastItemIds: ['רביע', 'מאריך', 'טרחא'],
        freeWordUnlocked: true,
        recentSessionAccuracy: 0.9,
        length: 8,
        now: fixedNow,
        rng: () => 0.3,
      });

      const reviaExercises = session.filter((ex) => ex.tropeId === 'רביע');
      for (const ex of reviaExercises) {
        expect(ex.gameType).not.toBe('read_word');
        expect(ex.gameType).not.toBe('free_word');
      }

      const reviaFocusExpressive = session.filter(
        (ex) =>
          ex.phase === 'focus' &&
          ex.tropeId === 'רביע' &&
          getChannelForGameType(ex.gameType) === 'expressive',
      );
      expect(reviaFocusExpressive.length).toBeLessThanOrEqual(1);

      for (let i = 1; i < session.length; i += 1) {
        const prev = session[i - 1];
        const curr = session[i];
        const bothReviaExpressive =
          prev.tropeId === 'רביע' &&
          curr.tropeId === 'רביע' &&
          getChannelForGameType(prev.gameType) === 'expressive' &&
          getChannelForGameType(curr.gameType) === 'expressive';
        expect(bothReviaExpressive).toBe(false);
      }
    }
  });

  it('clears stale lastPrimaryIssue on success, resetSessionRetries, and storage reload', () => {
    let state = createInitialAdaptiveState(fixedNow);
    state = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'רביע',
        gameType: 'guided_chant',
        isCorrect: false,
        feedbackTier: 'retry',
        primaryIssue: 'pitch',
        accuracyScore: 48,
      },
      fixedNow,
    );
    expect(state.taamim['רביע'].expressive.lastPrimaryIssue).toBe('pitch');
    expect(getChannelRetryCount(state, 'רביע', 'expressive')).toBe(1);

    // Path A: success resets retry streak to 0 and clears lastPrimaryIssue.
    const afterSuccess = recordAdaptiveAttempt(
      state,
      {
        tropeId: 'רביע',
        gameType: 'guided_chant',
        isCorrect: true,
        feedbackTier: 'good',
        accuracyScore: 76,
      },
      fixedNow,
    );
    expect(getChannelRetryCount(afterSuccess, 'רביע', 'expressive')).toBe(0);
    expect(afterSuccess.taamim['רביע'].expressive.lastPrimaryIssue).toBeNull();

    // Path B: resetSessionRetries zeroes all counters and clears stale issue tag.
    const afterReset = resetSessionRetries(state);
    expect(afterReset.taamim['רביע'].consecutiveRetries).toBe(0);
    expect(afterReset.taamim['רביע'].channelRetries).toEqual({
      visual: 0,
      auditory: 0,
      expressive: 0,
    });
    expect(afterReset.taamim['רביע'].expressive.lastPrimaryIssue).toBeNull();

    // Path C: storage reload clears stale lastPrimaryIssue along with session retries.
    const store = new Map<string, string>();
    const prevOs = Platform.OS;
    const prevStorage = (globalThis as any).localStorage;
    (Platform as any).OS = 'web';
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    try {
      writeAdaptiveState('stale-issue-user', state);
      const reloaded = readAdaptiveState('stale-issue-user');
      expect(reloaded.taamim['רביע'].consecutiveRetries).toBe(0);
      expect(reloaded.taamim['רביע'].channelRetries).toEqual({
        visual: 0,
        auditory: 0,
        expressive: 0,
      });
      expect(reloaded.taamim['רביע'].expressive.lastPrimaryIssue).toBeNull();
    } finally {
      (Platform as any).OS = prevOs;
      (globalThis as any).localStorage = prevStorage;
    }
  });
});
