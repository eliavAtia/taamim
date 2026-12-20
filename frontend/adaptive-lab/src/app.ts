import type {
  AdaptiveAttemptOutcome,
  AdaptiveExercise,
  AdaptiveExercisePhase,
  AdaptiveGameType,
  AdaptiveSourcePool,
  AntiFrustrationAction,
  ConfusionMatrix,
  LearnerAdaptiveState,
  LearnerTaamState,
  SessionMode,
  SkillChannel,
} from '@taamim/shared-types';
import {
  computeRetrievability,
  createInitialAdaptiveState,
  fsrsRetrievability,
  generateAdaptiveSession,
  getChannelForGameType,
  getChannelRetryCount,
  getConfusionPrior,
  getCooldownChannelsForTrope,
  getOrCreateTaamState,
  getRetryAction,
  isComboEligible,
  isComboItem,
  isFsrsCardReviewed,
  pickDistractor,
  recordAdaptiveAttempt,
  resetSessionRetries,
  updateSessionCooldowns,
} from '../../mobile/src/utils/adaptiveEngine';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const BASE_ANCHOR_TIME_MS = Date.UTC(2026, 11, 18, 12, 0, 0);

const ALL_TROPE_CATALOG: string[] = [
  'מאריך',
  'טרחא',
  'אתנח',
  'סוף פסוק',
  'רביע',
  'זקף קטון',
  'שני גרישין',
  'תלישא',
];

const SAMPLE_COMBO_DEFINITIONS: Record<string, string[]> = {
  'combo:MAARICH+TARHA': ['מאריך', 'טרחא'],
  'combo:SHENEY_GERISHIN+TALSHA': ['שני גרישין', 'תלישא'],
};

const SOURCE_POOL_LABELS: Record<AdaptiveSourcePool, { label: string; className: string }> = {
  new: { label: 'חדש', className: 'badge-new' },
  unit: { label: 'יחידה', className: 'badge-unit' },
  past: { label: 'עבר', className: 'badge-past' },
};

const PHASE_LABELS: Record<AdaptiveExercisePhase, string> = {
  warmup: 'חימום',
  focus: 'מיקוד',
  interleave: 'שזירה',
  closing: 'סגירה',
};

const CHANNEL_LABELS: Record<SkillChannel, string> = {
  visual: 'עין',
  auditory: 'אוזן',
  expressive: 'פה',
};

const GAME_TYPE_LABELS: Record<AdaptiveGameType, string> = {
  intro_card: 'כרטיס היכרות',
  symbol_tap: 'זיהוי סימן',
  match_tropes: 'התאמת סימנים',
  word_spotter: 'איתור טעם במילה',
  find_all_in_verse: 'סימון כל המילים בפסוק',
  complete_sequence: 'השלמת רצף',
  ear_recognition: 'זיהוי שמיעתי',
  listen_word: 'איזו מילה שמעת',
  trope_contrast: 'הבחנת זוגות',
  guided_chant: 'קריאה מודרכת',
  read_word: 'קריאת מילה בפסוק',
  free_word: 'המילה החופשית',
};

const HEADER_HELP_TEXTS: Record<string, { title: string; body: string }> = {
  p_vis: {
    title: 'P(L_vis) · שליטה חזותית (עין · BKT)',
    body: 'הסתברות שהתלמיד מזהה את צורת הטעם או מוצא אותו במילה/פסוק (pInit=20%, pTransit=0.14, pSlip=0.10, pGuess=1/k).',
  },
  s_vis: {
    title: 'S_vis · יציבות הזיכרון החזותי (ימים)',
    body: 'כמה ימים עד ש-R_vis יורד מ-100% ל-90%. אחרי טעות חזותית S_vis נחתך חדות בלי לפגוע באוזן או בפה.',
  },
  r_vis: {
    title: 'R_vis · הסתברות שליפה חזותית כרגע',
    body: 'מחושב לפי R(t,S) = (1 + (19/81)·(t/S))^-0.5 (טרם תורגל: S=0, R=0 ומוצג כ-"—"). מיד אחרי תרגול t=0 ולכן R=100%.',
  },
  p_aud: {
    title: 'P(L_aud) · שליטה שמיעתית (אוזן · BKT)',
    body: 'הסתברות שהתלמיד מזהה את צליל הטעם ומבחין בינו לבין טעמים דומים (pInit=20%, pTransit=0.12). חובה להגיע ל-P(L_aud) >= 70% כדי לפתוח תרגילי פה!',
  },
  s_aud: {
    title: 'S_aud · יציבות הזיכרון השמיעתי (ימים)',
    body: 'מספר הימים עד ש-R_aud יורד ל-90%. טעות שמיעתית חותכת את S_aud ומעדכנת רק את auditoryConfusionMatrix.',
  },
  r_aud: {
    title: 'R_aud · הסתברות שליפה שמיעתית כרגע',
    body: 'מיד בסיום תרגול t=0 ולכן R מתאפס ל-100% (גם בטעות); קו היעד לחזרה מרווחת הוא R = 90%.',
  },
  p_exp: {
    title: 'P(L_exp) · שליטה בהפקה קולית (פה · BKT)',
    body: 'הסתברות שהתלמיד מפיק את הטעם בקולו (pInit=10%, pGuess=0.05/0.02). בציון good (65–79) ניתן קרדיט חלקי 0.7x.',
  },
  s_exp: {
    title: 'S_exp · יציבות הזיכרון בפה (ימים)',
    body: 'מספר הימים עד ש-R_exp יורד ל-90%. בשגיאה (Again / <65) היציבות נחתכת (retention 0.22–0.45).',
  },
  r_exp: {
    title: 'R_exp · הסתברות שליפה בפה כרגע',
    body: 'זמינות הביצוע הקולי כרגע לפי FSRS. מיד בסיום תרגול t=0 ולכן R=100%.',
  },
  retries: {
    title: 'channelRetries & cooldownChannelsByTrope · אנטי-תסכול לפי ערוץ',
    body: 'מונה נפרד לכל ערוץ (עין/אוזן/פה) ומוגבל לסשן הנוכחי בלבד: 0–1 = רגיל, 2 = פיגום (לצירוף: פירוק לטעם החלש), 3+ = השהיה לאותו ערוץ בלבד בסשן (שאר הערוצים זמינים להתאוששות). פתיחת "סשן חדש" מאפסת התקררות בלי למחוק P(L), S או R. תקלת too_short אינה מענישה אף ערוץ.',
  },
};

type PresetId = 'new_user' | 'advanced_5' | 'confused_learner' | 'reset';
type OutcomeActionId =
  | 'vis_easy'
  | 'vis_good'
  | 'vis_again'
  | 'aud_easy'
  | 'aud_good'
  | 'aud_again'
  | 'aud_contrast_wrong'
  | 'exp_easy'
  | 'exp_good'
  | 'exp_again'
  | 'exp_technical';

interface DeltaLogEntry {
  id: number;
  dayOffset: number;
  tropeId: string;
  label: string;
  channel: SkillChannel;
  pKnownBefore: number;
  pKnownAfter: number;
  stabilityBefore: number;
  stabilityAfter: number;
  rBefore: number;
  rAfter: number;
  retryAction: AntiFrustrationAction;
}

interface LabStore {
  adaptiveState: LearnerAdaptiveState;
  cooldownChannelsByTrope: Record<string, SkillChannel[]>;
  learnedTropes: string[];
  selectedTrope: string;
  selectedDistractor: string;
  activeMatrixChannel: 'auditory' | 'visual';
  simulatedDayOffset: number;
  deltaLog: DeltaLogEntry[];
  nextLogId: number;
  latestSession: AdaptiveExercise[];
  latestSessionDurationMs: number;
  lastSamplerHtml: string;
  sessionMode: SessionMode;
  targetNewTropeId: string;
  unitItemIds: string[];
  pastItemIds: string[];
  comboDefinitions: Record<string, string[]>;
}

const store: LabStore = {
  adaptiveState: createInitialAdaptiveState(new Date(BASE_ANCHOR_TIME_MS)),
  cooldownChannelsByTrope: {},
  learnedTropes: ['מאריך', 'טרחא'],
  selectedTrope: 'מאריך',
  selectedDistractor: '',
  activeMatrixChannel: 'auditory',
  simulatedDayOffset: 0,
  deltaLog: [],
  nextLogId: 1,
  latestSession: [],
  latestSessionDurationMs: 0,
  lastSamplerHtml: '',
  sessionMode: 'mixed',
  targetNewTropeId: 'אתנח',
  unitItemIds: ['מאריך', 'טרחא', 'combo:MAARICH+TARHA'],
  pastItemIds: [],
  comboDefinitions: { ...SAMPLE_COMBO_DEFINITIONS },
};

function getSimulatedNow(dayOffset: number = store.simulatedDayOffset): Date {
  return new Date(BASE_ANCHOR_TIME_MS + dayOffset * MS_PER_DAY);
}

function getActiveMatrix(): ConfusionMatrix {
  return store.activeMatrixChannel === 'visual'
    ? store.adaptiveState.visualConfusionMatrix
    : store.adaptiveState.auditoryConfusionMatrix;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPct(prob: number): string {
  return `${Math.round(prob * 100)}%`;
}

function formatDays(days: number): string {
  if (days <= 0) return '0.0';
  return days < 10 ? days.toFixed(2) : days.toFixed(1);
}

function formatDeltaPct(before: number, after: number): string {
  const diff = Math.round((after - before) * 100);
  const sign = diff > 0 ? '+' : '';
  return `${Math.round(before * 100)}% → ${Math.round(after * 100)}% (${sign}${diff}%)`;
}

function formatDeltaNum(before: number, after: number, suffix = ''): string {
  const diff = after - before;
  const sign = diff > 0 ? '+' : '';
  return `${before.toFixed(2)}${suffix} → ${after.toFixed(2)}${suffix} (${sign}${diff.toFixed(2)})`;
}

function getRetrievabilityTone(r: number): 'pill-emerald' | 'pill-amber' | 'pill-rose' {
  if (r >= 0.9) return 'pill-emerald';
  if (r >= 0.75) return 'pill-amber';
  return 'pill-rose';
}

const CHANNEL_SHORT_LABELS: Record<SkillChannel, string> = {
  visual: 'ע',
  auditory: 'א',
  expressive: 'פ',
};

function getAntiFrustrationBadgesHtml(tropeId: string): string {
  const channels: SkillChannel[] = ['visual', 'auditory', 'expressive'];
  const cooldownSet = new Set(
    getCooldownChannelsForTrope(tropeId, store.cooldownChannelsByTrope),
  );
  const counts = channels.map((ch) => ({
    ch,
    retries: getChannelRetryCount(store.adaptiveState, tropeId, ch),
    inCooldown: cooldownSet.has(ch),
  }));

  const summary = counts
    .map((c) => `${CHANNEL_SHORT_LABELS[c.ch]}:${c.retries}`)
    .join(' ');
  const badges: string[] = [];

  for (const c of counts) {
    if (c.inCooldown || c.retries >= 3) {
      badges.push(
        `<span class="pill pill-rose">דילוג (3+) [${CHANNEL_LABELS[c.ch]}]</span>`,
      );
    } else if (c.retries === 2) {
      badges.push(
        `<span class="pill pill-amber">פיגום (2) [${CHANNEL_LABELS[c.ch]}]</span>`,
      );
    } else if (c.retries === 1) {
      badges.push(
        `<span class="pill pill-slate">רמז (1) [${CHANNEL_LABELS[c.ch]}]</span>`,
      );
    }
  }

  if (badges.length === 0) {
    badges.push('<span class="pill pill-emerald">רגיל</span>');
  }

  return `<span class="muted-note" title="מונה ניסיונות לפי ערוץ בסשן הנוכחי">${summary}</span> ${badges.join(' ')}`;
}

function ensureSelectedTropeValid(): void {
  if (store.learnedTropes.length === 0) {
    store.learnedTropes = ['מאריך', 'טרחא'];
  }
  const selectableIds = [...store.learnedTropes, ...Object.keys(store.comboDefinitions)];
  if (!selectableIds.includes(store.selectedTrope)) {
    store.selectedTrope = store.learnedTropes[0];
  }
  if (store.selectedDistractor && store.selectedDistractor === store.selectedTrope) {
    store.selectedDistractor = '';
  }
}

function applyOutcome(
  outcome: AdaptiveAttemptOutcome,
  label: string,
  dayOffset: number = store.simulatedDayOffset,
): void {
  const simNow = getSimulatedNow(dayOffset);
  const beforeTaam = getOrCreateTaamState(store.adaptiveState, outcome.tropeId);
  const channel: SkillChannel = getChannelForGameType(outcome.gameType);

  const pKnownBefore = beforeTaam[channel].bkt.pKnown;
  const stabilityBefore = beforeTaam[channel].fsrs.stability;
  const rBefore = computeRetrievability(beforeTaam[channel].fsrs, simNow);

  const nextState = recordAdaptiveAttempt(store.adaptiveState, outcome, simNow);
  store.adaptiveState = nextState;
  store.cooldownChannelsByTrope = updateSessionCooldowns(
    store.cooldownChannelsByTrope,
    nextState,
    outcome,
  );

  const afterTaam = getOrCreateTaamState(nextState, outcome.tropeId);
  const pKnownAfter = afterTaam[channel].bkt.pKnown;
  const stabilityAfter = afterTaam[channel].fsrs.stability;
  const rAfter = computeRetrievability(afterTaam[channel].fsrs, simNow);

  const retryAction =
    outcome.primaryIssue === 'too_short' || outcome.isTechnicalError || !outcome.isCorrect
      ? getRetryAction(
          nextState,
          outcome.tropeId,
          outcome.primaryIssue,
          outcome.isTechnicalError,
          store.comboDefinitions[outcome.tropeId],
          channel,
        )
      : {
          action: 'stay_with_hint' as const,
          penalize: false,
          messageHebrew: 'ביצוע תקין — ההתקדמות נשמרה.',
        };

  store.deltaLog.unshift({
    id: store.nextLogId++,
    dayOffset,
    tropeId: outcome.tropeId,
    label,
    channel,
    pKnownBefore,
    pKnownAfter,
    stabilityBefore,
    stabilityAfter,
    rBefore,
    rAfter,
    retryAction,
  });

  if (store.deltaLog.length > 10) {
    store.deltaLog.length = 10;
  }
}

function startNewLabSession(): void {
  store.cooldownChannelsByTrope = {};
  store.adaptiveState = resetSessionRetries(store.adaptiveState);
  refreshSessionPreview();
  renderAll();
}

function loadPreset(preset: PresetId): void {
  store.simulatedDayOffset = 0;
  store.deltaLog = [];
  store.lastSamplerHtml = '';
  store.selectedDistractor = '';
  store.cooldownChannelsByTrope = {};

  const anchor = getSimulatedNow(0);
  let state = createInitialAdaptiveState(anchor);

  if (preset === 'new_user' || preset === 'reset') {
    store.learnedTropes = ['מאריך', 'טרחא'];
    store.selectedTrope = 'מאריך';
    store.targetNewTropeId = 'אתנח';
    store.unitItemIds = ['מאריך', 'טרחא', 'combo:MAARICH+TARHA'];
    store.pastItemIds = [];
    store.adaptiveState = state;
    refreshSessionPreview();
    renderAll();
    return;
  }

  if (preset === 'advanced_5') {
    const tropes = ['מאריך', 'טרחא', 'אתנח', 'סוף פסוק', 'רביע'];
    store.learnedTropes = tropes;
    store.selectedTrope = 'אתנח';
    store.targetNewTropeId = 'זקף קטון';
    store.unitItemIds = ['אתנח', 'רביע'];
    store.pastItemIds = ['מאריך', 'טרחא', 'סוף פסוק', 'combo:MAARICH+TARHA'];

    const historyEvents: Array<{ day: number; outcome: AdaptiveAttemptOutcome }> = [
      // Visual + Auditory mastered on מאריך & טרחא so combo:MAARICH+TARHA is unlocked
      { day: -10, outcome: { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 } },
      { day: -10, outcome: { tropeId: 'מאריך', gameType: 'word_spotter', isCorrect: true, responseTimeMs: 1500 } },
      { day: -10, outcome: { tropeId: 'מאריך', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1300 } },
      { day: -10, outcome: { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -9, outcome: { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1500 } },
      { day: -9, outcome: { tropeId: 'מאריך', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -8, outcome: { tropeId: 'מאריך', gameType: 'guided_chant', isCorrect: true, feedbackTier: 'excellent', accuracyScore: 88 } },
      // טרחא: visual last reviewed slightly earlier than auditory so R_vis < 90% while R_aud >= 90%
      { day: -11, outcome: { tropeId: 'טרחא', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 2800 } },
      { day: -10, outcome: { tropeId: 'טרחא', gameType: 'word_spotter', isCorrect: true, responseTimeMs: 2900 } },
      { day: -4, outcome: { tropeId: 'טרחא', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -3, outcome: { tropeId: 'טרחא', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -2, outcome: { tropeId: 'טרחא', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -1, outcome: { tropeId: 'טרחא', gameType: 'guided_chant', isCorrect: true, feedbackTier: 'good', accuracyScore: 76 } },
      // אתנח: visual ready, auditory below expressive gate (no expressive attempts)
      { day: -6, outcome: { tropeId: 'אתנח', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1300 } },
      { day: -6, outcome: { tropeId: 'אתנח', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1400 } },
      { day: -6, outcome: { tropeId: 'אתנח', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 2900 } },
      // סוף פסוק: master visual AND auditory (>= 0.70) BEFORE guided_chant so gate invariant always holds
      { day: -7, outcome: { tropeId: 'סוף פסוק', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200 } },
      { day: -6, outcome: { tropeId: 'סוף פסוק', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1300 } },
      { day: -6, outcome: { tropeId: 'סוף פסוק', gameType: 'word_spotter', isCorrect: true, responseTimeMs: 1400 } },
      { day: -5, outcome: { tropeId: 'סוף פסוק', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -5, outcome: { tropeId: 'סוף פסוק', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1300 } },
      { day: -5, outcome: { tropeId: 'סוף פסוק', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400 } },
      { day: -4, outcome: { tropeId: 'סוף פסוק', gameType: 'guided_chant', isCorrect: true, feedbackTier: 'excellent', accuracyScore: 86 } },
      // רביע: weak visual & auditory, NO expressive attempt yet
      { day: -3, outcome: { tropeId: 'רביע', gameType: 'symbol_tap', isCorrect: false, chosenTropeId: 'זקף קטון' } },
      { day: -3, outcome: { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'אתנח' } },
      { day: -2, outcome: { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 3100 } },
    ];

    for (const ev of historyEvents) {
      state = recordAdaptiveAttempt(state, ev.outcome, getSimulatedNow(ev.day));
    }

    store.adaptiveState = state;
    refreshSessionPreview();
    renderAll();
    return;
  }

  // preset === 'confused_learner'
  store.learnedTropes = ['שני גרישין', 'תלישא', 'זקף קטון', 'רביע'];
  store.selectedTrope = 'שני גרישין';
  store.selectedDistractor = 'תלישא';
  store.targetNewTropeId = 'סוף פסוק';
  store.unitItemIds = ['שני גרישין', 'תלישא', 'combo:SHENEY_GERISHIN+TALSHA'];
  store.pastItemIds = ['זקף קטון', 'רביע'];

  const confusedEvents: Array<{ day: number; outcome: AdaptiveAttemptOutcome }> = [
    { day: -4, outcome: { tropeId: 'זקף קטון', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1500 } },
    { day: -4, outcome: { tropeId: 'זקף קטון', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1800 } },
    { day: -3, outcome: { tropeId: 'רביע', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1600 } },
    { day: -3, outcome: { tropeId: 'רביע', gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 2200 } },
    // High visual mastery but low auditory + confusion on שני גרישין
    { day: -2, outcome: { tropeId: 'שני גרישין', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1100 } },
    { day: -2, outcome: { tropeId: 'שני גרישין', gameType: 'word_spotter', isCorrect: true, responseTimeMs: 1400 } },
    { day: -2, outcome: { tropeId: 'שני גרישין', gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1300 } },
    { day: -1, outcome: { tropeId: 'שני גרישין', gameType: 'symbol_tap', isCorrect: false, chosenTropeId: 'רביע' } },
    // Auditory retries preserve the P(L_aud) >= 0.70 expressive gate while showcasing scaffold (2)
    { day: -1, outcome: { tropeId: 'שני גרישין', gameType: 'trope_contrast', isCorrect: false, chosenTropeId: 'תלישא', contrastTropeId: 'תלישא' } },
    { day: -1, outcome: { tropeId: 'תלישא', gameType: 'trope_contrast', isCorrect: false, chosenTropeId: 'שני גרישין', contrastTropeId: 'שני גרישין' } },
    { day: 0, outcome: { tropeId: 'שני גרישין', gameType: 'ear_recognition', isCorrect: false, chosenTropeId: 'תלישא', optionCount: 4 } },
    { day: 0, outcome: { tropeId: 'שני גרישין', gameType: 'trope_contrast', isCorrect: false, chosenTropeId: 'תלישא', contrastTropeId: 'תלישא' } },
  ];

  let enteredToday = false;
  for (const ev of confusedEvents) {
    if (!enteredToday && ev.day === 0) {
      // Simulate starting a fresh session on day 0 so past-day retries never bleed in.
      state = resetSessionRetries(state);
      store.cooldownChannelsByTrope = {};
      enteredToday = true;
    }
    state = recordAdaptiveAttempt(state, ev.outcome, getSimulatedNow(ev.day));
    if (enteredToday) {
      store.cooldownChannelsByTrope = updateSessionCooldowns(
        store.cooldownChannelsByTrope,
        state,
        ev.outcome,
      );
    }
  }

  store.adaptiveState = state;
  refreshSessionPreview();
  renderAll();
}

function handleSimulatorAction(action: OutcomeActionId): void {
  ensureSelectedTropeValid();
  const tropeId = store.selectedTrope;
  const fallbackAudDistractor =
    store.selectedDistractor ||
    pickDistractor(tropeId, store.learnedTropes, store.adaptiveState.auditoryConfusionMatrix) ||
    store.learnedTropes.find((t) => t !== tropeId);
  const fallbackVisDistractor =
    store.selectedDistractor ||
    pickDistractor(tropeId, store.learnedTropes, store.adaptiveState.visualConfusionMatrix) ||
    store.learnedTropes.find((t) => t !== tropeId);

  switch (action) {
    case 'vis_easy':
      applyOutcome(
        { tropeId, gameType: 'symbol_tap', isCorrect: true, responseTimeMs: 1200, optionCount: 4 },
        'עין: זיהוי חזותי מהיר (Easy)',
      );
      break;
    case 'vis_good':
      applyOutcome(
        { tropeId, gameType: 'word_spotter', isCorrect: true, responseTimeMs: 3400, optionCount: 3 },
        'עין: זיהוי חזותי איטי (Good)',
      );
      break;
    case 'vis_again':
      applyOutcome(
        {
          tropeId,
          gameType: 'symbol_tap',
          isCorrect: false,
          chosenTropeId: fallbackVisDistractor,
          optionCount: 4,
        },
        `עין: טעות חזותית${fallbackVisDistractor ? ` (נבחר ${fallbackVisDistractor})` : ''}`,
      );
      break;
    case 'aud_easy':
      applyOutcome(
        { tropeId, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 1400, optionCount: 4 },
        'אוזן: זיהוי מהיר (Easy)',
      );
      break;
    case 'aud_good':
      applyOutcome(
        { tropeId, gameType: 'ear_recognition', isCorrect: true, responseTimeMs: 3600, optionCount: 4 },
        'אוזן: זיהוי איטי (Good)',
      );
      break;
    case 'aud_again':
      applyOutcome(
        {
          tropeId,
          gameType: 'ear_recognition',
          isCorrect: false,
          chosenTropeId: fallbackAudDistractor,
          optionCount: 4,
        },
        `אוזן: טעות זיהוי${fallbackAudDistractor ? ` (נבחר ${fallbackAudDistractor})` : ''}`,
      );
      break;
    case 'aud_contrast_wrong':
      applyOutcome(
        {
          tropeId,
          gameType: 'trope_contrast',
          isCorrect: false,
          chosenTropeId: fallbackAudDistractor,
          contrastTropeId: fallbackAudDistractor,
          optionCount: 2,
        },
        `אוזן: בלבול ניגודיות${fallbackAudDistractor ? ` (מול ${fallbackAudDistractor})` : ''}`,
      );
      break;
    case 'exp_easy':
      applyOutcome(
        {
          tropeId,
          gameType: 'guided_chant',
          isCorrect: true,
          feedbackTier: 'excellent',
          accuracyScore: 88,
        },
        'פה: מצוין 80+ (Easy)',
      );
      break;
    case 'exp_good':
      applyOutcome(
        {
          tropeId,
          gameType: 'guided_chant',
          isCorrect: true,
          feedbackTier: 'good',
          accuracyScore: 73,
        },
        'פה: טוב 65–79 (Good)',
      );
      break;
    case 'exp_again':
      applyOutcome(
        {
          tropeId,
          gameType: 'guided_chant',
          isCorrect: false,
          feedbackTier: 'retry',
          primaryIssue: 'pitch',
          accuracyScore: 52,
        },
        'פה: נסה שוב <65 (Again)',
      );
      break;
    case 'exp_technical':
      applyOutcome(
        {
          tropeId,
          gameType: 'guided_chant',
          isCorrect: false,
          feedbackTier: 'retry',
          primaryIssue: 'too_short',
          isTechnicalError: true,
          accuracyScore: 0,
        },
        'פה: תקלה טכנית / too_short (ללא קנס)',
      );
      break;
  }

  refreshSessionPreview();
  renderAll();
}

function run50ExerciseSimulation(): void {
  ensureSelectedTropeValid();
  const freeWordToggle = document.getElementById('toggle-free-word') as HTMLInputElement | null;
  const freeWordUnlocked = freeWordToggle?.checked ?? false;

  let cursor = 0;
  let queue: AdaptiveExercise[] = [];

  for (let step = 0; step < 50; step += 1) {
    if (cursor >= queue.length) {
      if (step > 0) {
        store.cooldownChannelsByTrope = {};
        store.adaptiveState = resetSessionRetries(store.adaptiveState);
      }
      queue = generateAdaptiveSession(store.adaptiveState, store.learnedTropes, {
        length: 7,
        freeWordUnlocked,
        now: getSimulatedNow(),
        sessionMode: store.sessionMode,
        targetNewTropeId: store.targetNewTropeId,
        unitItemIds: store.unitItemIds,
        pastItemIds: store.pastItemIds,
        comboDefinitions: store.comboDefinitions,
        cooldownChannelsByTrope: store.cooldownChannelsByTrope,
      });
      cursor = 0;
    }

    const exercise = queue[cursor] ?? {
      id: `sim-${step}`,
      tropeId: store.learnedTropes[step % store.learnedTropes.length],
      gameType: 'symbol_tap' as AdaptiveGameType,
      phase: 'focus' as AdaptiveExercisePhase,
    };
    cursor += 1;

    const taam = getOrCreateTaamState(store.adaptiveState, exercise.tropeId);
    const channel = getChannelForGameType(exercise.gameType);
    const baseProb = taam[channel].bkt.pKnown;
    const successChance = Math.min(0.95, Math.max(0.35, 0.42 + baseProb * 0.56));
    const isCorrect = Math.random() < successChance;

    let outcome: AdaptiveAttemptOutcome;
    if (channel === 'visual' || channel === 'auditory') {
      const mat =
        channel === 'visual'
          ? store.adaptiveState.visualConfusionMatrix
          : store.adaptiveState.auditoryConfusionMatrix;
      const distractor =
        exercise.contrastTropeId ||
        pickDistractor(exercise.tropeId, store.learnedTropes, mat) ||
        undefined;
      outcome = {
        tropeId: exercise.tropeId,
        gameType: exercise.gameType,
        isCorrect,
        responseTimeMs: isCorrect ? (Math.random() < 0.6 ? 1500 : 3200) : 4500,
        chosenTropeId: isCorrect ? exercise.tropeId : distractor,
        contrastTropeId: exercise.contrastTropeId ?? distractor,
      };
    } else {
      const excellent = isCorrect && (baseProb > 0.55 || Math.random() < 0.45);
      outcome = {
        tropeId: exercise.tropeId,
        gameType: exercise.gameType,
        isCorrect,
        feedbackTier: !isCorrect ? 'retry' : excellent ? 'excellent' : 'good',
        primaryIssue: isCorrect ? null : 'pitch',
        accuracyScore: !isCorrect ? 55 : excellent ? 86 : 74,
      };
    }

    if (step > 0 && step % 7 === 0) {
      store.simulatedDayOffset += 1;
    }

    applyOutcome(outcome, `סימולציה #${step + 1} · ${GAME_TYPE_LABELS[exercise.gameType]}`);
  }

  refreshSessionPreview();
  renderAll();
}

function refreshSessionPreview(): void {
  ensureSelectedTropeValid();
  const freeWordToggle = document.getElementById('toggle-free-word') as HTMLInputElement | null;
  const lengthSelect = document.getElementById('session-length-select') as HTMLSelectElement | null;
  const modeSelect = document.getElementById('session-mode-select') as HTMLSelectElement | null;
  const freeWordUnlocked = freeWordToggle?.checked ?? false;
  const length = Number(lengthSelect?.value ?? 7);
  if (modeSelect) {
    store.sessionMode = (modeSelect.value as SessionMode) || 'mixed';
  }

  const t0 = performance.now();
  const exercises = generateAdaptiveSession(store.adaptiveState, store.learnedTropes, {
    length,
    freeWordUnlocked,
    now: getSimulatedNow(),
    sessionMode: store.sessionMode,
    targetNewTropeId: store.targetNewTropeId,
    unitItemIds: store.unitItemIds,
    pastItemIds: store.pastItemIds,
    comboDefinitions: store.comboDefinitions,
    cooldownChannelsByTrope: store.cooldownChannelsByTrope,
  });
  const t1 = performance.now();

  store.latestSession = exercises;
  store.latestSessionDurationMs = Math.max(0.01, t1 - t0);
}

function runDistractorSampler(): void {
  ensureSelectedTropeValid();
  const target = store.selectedTrope;
  const candidates = store.learnedTropes.filter((t) => t !== target);
  const box = document.getElementById('distractor-sampler-output');
  if (!box) return;

  if (candidates.length === 0) {
    store.lastSamplerHtml =
      '<div class="empty-state">נדרשים לפחות 2 טעמים במסלול כדי לדגום מסיחים.</div>';
    box.innerHTML = store.lastSamplerHtml;
    return;
  }

  const matrix = getActiveMatrix();
  const counts: Record<string, number> = {};
  for (const cand of candidates) {
    counts[cand] = 0;
  }

  const iterations = 100;
  for (let i = 0; i < iterations; i += 1) {
    const picked = pickDistractor(target, store.learnedTropes, matrix);
    if (picked) {
      counts[picked] = (counts[picked] ?? 0) + 1;
    }
  }

  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const rowsHtml = sorted
    .map(([cand, count]) => {
      const pct = Math.round((count / iterations) * 100);
      const prior = getConfusionPrior(target, cand);
      return `
        <div class="sampler-row">
          <span>${escapeHtml(cand)} <small class="muted-note">(prior ${prior.toFixed(2)})</small></span>
          <div class="sampler-track"><div class="sampler-fill" style="width:${pct}%"></div></div>
          <span>${pct}% (${count})</span>
        </div>
      `;
    })
    .join('');

  store.lastSamplerHtml = `
    <div class="subpanel-header">
      <h3>תוצאות דגימת מסיחים (${CHANNEL_LABELS[store.activeMatrixChannel]}) עבור "${escapeHtml(target)}" (100 ריצות)</h3>
    </div>
    <div class="sampler-bars">${rowsHtml}</div>
  `;
  box.innerHTML = store.lastSamplerHtml;
}

function renderTopBar(): void {
  const dayBadge = document.getElementById('sim-day-badge');
  const dateLabel = document.getElementById('sim-date-label');
  const cooldownBadge = document.getElementById('session-cooldown-badge');
  const simNow = getSimulatedNow();

  if (dayBadge) dayBadge.textContent = `יום מדומה: +${store.simulatedDayOffset}`;
  if (dateLabel) dateLabel.textContent = simNow.toISOString().slice(0, 10);
  if (cooldownBadge) {
    const entries = Object.keys(store.cooldownChannelsByTrope)
      .map((tropeId) => {
        const clean = getCooldownChannelsForTrope(tropeId, store.cooldownChannelsByTrope);
        return clean.length > 0
          ? `${tropeId} [${clean.map((c) => CHANNEL_LABELS[c]).join('·')}]`
          : '';
      })
      .filter(Boolean);
    if (entries.length === 0) {
      cooldownBadge.textContent = 'התקררות בסשן: 0';
      cooldownBadge.className = 'pill pill-slate';
    } else {
      cooldownBadge.textContent = `התקררות בסשן: ${entries.join(' · ')}`;
      cooldownBadge.className = 'pill pill-rose';
    }
  }
}

function renderSelectorsAndCount(): void {
  const countPill = document.getElementById('active-trope-count');
  if (countPill) countPill.textContent = `${store.learnedTropes.length} טעמים`;

  const addSelect = document.getElementById('add-trope-select') as HTMLSelectElement | null;
  if (addSelect) {
    const remaining = ALL_TROPE_CATALOG.filter((t) => !store.learnedTropes.includes(t));
    addSelect.innerHTML =
      '<option value="">הוסף טעם מהמאגר...</option>' +
      remaining.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  }

  const simTropeSelect = document.getElementById('sim-trope-select') as HTMLSelectElement | null;
  if (simTropeSelect) {
    const comboIds = Object.keys(store.comboDefinitions);
    const singleOpts = store.learnedTropes
      .map(
        (t) =>
          `<option value="${escapeHtml(t)}" ${t === store.selectedTrope ? 'selected' : ''}>${escapeHtml(t)}</option>`,
      )
      .join('');
    const comboOpts = comboIds
      .map(
        (c) =>
          `<option value="${escapeHtml(c)}" ${c === store.selectedTrope ? 'selected' : ''}>🧩 ${escapeHtml(c)}</option>`,
      )
      .join('');
    simTropeSelect.innerHTML = `${singleOpts}<optgroup label="צירופים (Combos)">${comboOpts}</optgroup>`;
  }

  const simDistractorSelect = document.getElementById(
    'sim-distractor-select',
  ) as HTMLSelectElement | null;
  if (simDistractorSelect) {
    const others = store.learnedTropes.filter((t) => t !== store.selectedTrope);
    simDistractorSelect.innerHTML =
      `<option value="">אוטומטי (pickDistractor)</option>` +
      others
        .map(
          (t) =>
            `<option value="${escapeHtml(t)}" ${t === store.selectedDistractor ? 'selected' : ''}>${escapeHtml(t)}</option>`,
        )
        .join('');
  }
}

function renderStateTable(): void {
  const tbody = document.getElementById('state-table-body');
  if (!tbody) return;

  const simNow = getSimulatedNow();

  tbody.innerHTML = store.learnedTropes
    .map((tropeId) => {
      const taam = getOrCreateTaamState(store.adaptiveState, tropeId);
      const visReviewed = isFsrsCardReviewed(taam.visual.fsrs);
      const audReviewed = isFsrsCardReviewed(taam.auditory.fsrs);
      const expReviewed = isFsrsCardReviewed(taam.expressive.fsrs);
      const rVis = computeRetrievability(taam.visual.fsrs, simNow);
      const rAud = computeRetrievability(taam.auditory.fsrs, simNow);
      const rExp = computeRetrievability(taam.expressive.fsrs, simNow);
      const antiHtml = getAntiFrustrationBadgesHtml(tropeId);
      const selectedClass = tropeId === store.selectedTrope ? 'row-selected' : '';
      const hasActiveErrorStreak =
        getChannelRetryCount(store.adaptiveState, tropeId, 'visual') > 0 ||
        getChannelRetryCount(store.adaptiveState, tropeId, 'auditory') > 0 ||
        getChannelRetryCount(store.adaptiveState, tropeId, 'expressive') > 0 ||
        getCooldownChannelsForTrope(tropeId, store.cooldownChannelsByTrope).length > 0;
      const issueBadge =
        hasActiveErrorStreak && taam.expressive.lastPrimaryIssue
          ? ` <span class="pill pill-slate">${escapeHtml(taam.expressive.lastPrimaryIssue)}</span>`
          : '';

      const renderSCell = (reviewed: boolean, stability: number) =>
        reviewed ? formatDays(stability) : '<span class="muted-note" title="טרם תורגל">—</span>';
      const renderRCell = (reviewed: boolean, r: number) =>
        reviewed
          ? `<span class="pill ${getRetrievabilityTone(r)}">${formatPct(r)}</span>`
          : '<span class="pill pill-slate" title="טרם תורגל">—</span>';

      return `
        <tr class="${selectedClass}" data-select-trope="${escapeHtml(tropeId)}">
          <td class="trope-name-cell">${escapeHtml(tropeId)}</td>
          <td>
            <div class="meter-cell">
              <div class="meter-bar"><div class="meter-fill-violet" style="width:${Math.round(taam.visual.bkt.pKnown * 100)}%"></div></div>
              <span>${formatPct(taam.visual.bkt.pKnown)}</span>
            </div>
          </td>
          <td>${renderSCell(visReviewed, taam.visual.fsrs.stability)}</td>
          <td>${renderRCell(visReviewed, rVis)}</td>
          <td>
            <div class="meter-cell">
              <div class="meter-bar"><div class="meter-fill-sky" style="width:${Math.round(taam.auditory.bkt.pKnown * 100)}%"></div></div>
              <span>${formatPct(taam.auditory.bkt.pKnown)}</span>
            </div>
          </td>
          <td>${renderSCell(audReviewed, taam.auditory.fsrs.stability)}</td>
          <td>${renderRCell(audReviewed, rAud)}</td>
          <td>
            <div class="meter-cell">
              <div class="meter-bar"><div class="meter-fill-emerald" style="width:${Math.round(taam.expressive.bkt.pKnown * 100)}%"></div></div>
              <span>${formatPct(taam.expressive.bkt.pKnown)}</span>
            </div>
          </td>
          <td>${renderSCell(expReviewed, taam.expressive.fsrs.stability)}</td>
          <td>${renderRCell(expReviewed, rExp)}</td>
          <td>
            ${antiHtml}
            ${issueBadge}
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll<HTMLTableRowElement>('tr[data-select-trope]').forEach((row) => {
    row.addEventListener('click', () => {
      const target = row.dataset.selectTrope;
      if (!target) return;
      store.selectedTrope = target;
      store.selectedDistractor = '';
      store.lastSamplerHtml = '';
      renderAll();
    });
  });
}

function renderDeltaLog(): void {
  const listEl = document.getElementById('delta-log-list');
  const retrySummary = document.getElementById('retry-action-summary');

  if (retrySummary) {
    const activeChannels: SkillChannel[] = ['expressive', 'auditory', 'visual'];
    const selectedCooldowns = getCooldownChannelsForTrope(
      store.selectedTrope,
      store.cooldownChannelsByTrope,
    );
    let summaryChannel: SkillChannel = 'auditory';
    if (selectedCooldowns.length > 0) {
      summaryChannel = selectedCooldowns[0];
    } else {
      let bestRetries = -1;
      for (const ch of activeChannels) {
        const count = getChannelRetryCount(store.adaptiveState, store.selectedTrope, ch);
        if (count > bestRetries) {
          bestRetries = count;
          summaryChannel = ch;
        }
      }
    }
    const selectedRetry = getRetryAction(
      store.adaptiveState,
      store.selectedTrope,
      null,
      false,
      store.comboDefinitions[store.selectedTrope],
      summaryChannel,
    );
    retrySummary.textContent = `${store.selectedTrope} [${CHANNEL_LABELS[summaryChannel]}]: ${selectedRetry.action} — ${selectedRetry.messageHebrew}`;
  }

  if (!listEl) return;
  if (store.deltaLog.length === 0) {
    listEl.innerHTML =
      '<div class="empty-state">בחר פעולה בסימולטור כדי לראות שינויים בזמן אמת.</div>';
    return;
  }

  listEl.innerHTML = store.deltaLog
    .map((entry) => {
      const actionTone =
        entry.retryAction.action === 'allow_skip_and_requeue'
          ? 'pill-rose'
          : entry.retryAction.action === 'offer_scaffold'
            ? 'pill-amber'
            : entry.retryAction.action === 'technical_retry'
              ? 'pill-slate'
              : 'pill-sky';
      const channelTone =
        entry.channel === 'visual'
          ? 'badge-new'
          : entry.channel === 'auditory'
            ? 'pill-sky'
            : 'pill-emerald';

      return `
        <div class="delta-item">
          <div class="delta-item-top">
            <span>
              <span class="pill ${channelTone}">${CHANNEL_LABELS[entry.channel]}</span>
              ${escapeHtml(entry.tropeId)} · ${escapeHtml(entry.label)}
            </span>
            <span class="pill ${actionTone}">יום +${entry.dayOffset} · ${escapeHtml(entry.retryAction.action)}</span>
          </div>
          <div class="delta-metrics">
            <span class="math-ltr" dir="ltr">P(L): ${formatDeltaPct(entry.pKnownBefore, entry.pKnownAfter)}</span> |
            <span class="math-ltr" dir="ltr">S: ${entry.stabilityBefore <= 0 ? '—' : `${entry.stabilityBefore.toFixed(2)}d`} → ${entry.stabilityAfter <= 0 ? '—' : `${entry.stabilityAfter.toFixed(2)}d`}</span> |
            <span class="math-ltr" dir="ltr">R: ${entry.stabilityBefore <= 0 ? '—' : formatPct(entry.rBefore)} → ${entry.stabilityAfter <= 0 ? '—' : formatPct(entry.rAfter)}</span>
          </div>
          <div class="delta-retry">${escapeHtml(entry.retryAction.messageHebrew)}</div>
        </div>
      `;
    })
    .join('');
}

function renderForgettingChart(): void {
  const titleEl = document.getElementById('chart-trope-title');
  const svg = document.getElementById('forgetting-curve-svg');
  const statsBar = document.getElementById('chart-stats-bar');
  if (!svg) return;

  const tropeId = store.selectedTrope;
  if (titleEl) titleEl.textContent = tropeId;

  const taam = getOrCreateTaamState(store.adaptiveState, tropeId);
  const simNow = getSimulatedNow();

  const w = 640;
  const h = 280;
  const padL = 48;
  const padR = 20;
  const padT = 20;
  const padB = 36;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxDays = 30;

  const xForDay = (d: number) => padL + (Math.min(maxDays, Math.max(0, d)) / maxDays) * plotW;
  const yForR = (r: number) => padT + (1 - Math.min(1, Math.max(0, r))) * plotH;

  const parseMs = (iso: string | null) => {
    if (!iso) return null;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : ms;
  };

  const visReviewed = isFsrsCardReviewed(taam.visual.fsrs);
  const audReviewed = isFsrsCardReviewed(taam.auditory.fsrs);
  const expReviewed = isFsrsCardReviewed(taam.expressive.fsrs);

  const buildPoints = (stability: number, lastMs: number | null): string => {
    const pts: string[] = [];
    for (let day = 0; day <= maxDays; day += 0.5) {
      const r = fsrsRetrievability(
        Math.max(0, (BASE_ANCHOR_TIME_MS + day * MS_PER_DAY - (lastMs ?? BASE_ANCHOR_TIME_MS)) / MS_PER_DAY),
        stability,
      );
      pts.push(`${xForDay(day).toFixed(1)},${yForR(r).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const visPoints = visReviewed ? buildPoints(taam.visual.fsrs.stability, parseMs(taam.visual.fsrs.lastReviewAt)) : '';
  const audPoints = audReviewed ? buildPoints(taam.auditory.fsrs.stability, parseMs(taam.auditory.fsrs.lastReviewAt)) : '';
  const expPoints = expReviewed ? buildPoints(taam.expressive.fsrs.stability, parseMs(taam.expressive.fsrs.lastReviewAt)) : '';

  const curRVis = computeRetrievability(taam.visual.fsrs, simNow);
  const curRAud = computeRetrievability(taam.auditory.fsrs, simNow);
  const curRExp = computeRetrievability(taam.expressive.fsrs, simNow);
  const markerX = xForDay(Math.min(maxDays, store.simulatedDayOffset));
  const y90 = yForR(0.9);

  const yTicks = [0, 0.25, 0.5, 0.75, 0.9, 1.0];
  const xTicks = [0, 5, 10, 15, 20, 25, 30];

  const gridLines = yTicks
    .map((tick) => {
      const y = yForR(tick).toFixed(1);
      const isThreshold = tick === 0.9;
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}"
          stroke="${isThreshold ? '#F43F5E' : '#E2E8F0'}"
          stroke-width="${isThreshold ? 1.5 : 1}"
          stroke-dasharray="${isThreshold ? '6 4' : 'none'}" />
        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end"
          font-size="11" fill="${isThreshold ? '#BE123C' : '#52647A'}" font-weight="${isThreshold ? '700' : '400'}">
          ${Math.round(tick * 100)}%
        </text>
      `;
    })
    .join('');

  const xGrid = xTicks
    .map((day) => {
      const x = xForDay(day).toFixed(1);
      return `
        <line x1="${x}" y1="${padT}" x2="${x}" y2="${h - padB}" stroke="#F1F5F9" stroke-width="1" />
        <text x="${x}" y="${h - 14}" text-anchor="middle" font-size="11" fill="#52647A">${day}d</text>
      `;
    })
    .join('');

  svg.innerHTML = `
    <rect x="0" y="0" width="${w}" height="${h}" fill="#F8FAFC" rx="12" />
    ${gridLines}
    ${xGrid}
    <text x="${w - padR - 4}" y="${y90 - 5}" text-anchor="end" font-size="11" font-weight="700" fill="#BE123C">R = 90%</text>
    <line x1="${markerX.toFixed(1)}" y1="${padT}" x2="${markerX.toFixed(1)}" y2="${h - padB}"
      stroke="#334155" stroke-width="1.5" stroke-dasharray="4 3" />
    <text x="${Math.min(w - 65, markerX + 5).toFixed(1)}" y="${padT + 12}" font-size="11" font-weight="700" fill="#334155">
      Day +${store.simulatedDayOffset}
    </text>
    ${visReviewed ? `<polyline fill="none" stroke="#8B5CF6" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 3" points="${visPoints}" />` : ''}
    ${audReviewed ? `<polyline fill="none" stroke="#0EA5E9" stroke-width="3" stroke-linecap="round" points="${audPoints}" />` : ''}
    ${expReviewed ? `<polyline fill="none" stroke="#10B981" stroke-width="3" stroke-linecap="round" points="${expPoints}" />` : ''}
    ${visReviewed ? `<circle cx="${markerX.toFixed(1)}" cy="${yForR(curRVis).toFixed(1)}" r="4.5" fill="#8B5CF6" stroke="#FFFFFF" stroke-width="2" />` : ''}
    ${audReviewed ? `<circle cx="${markerX.toFixed(1)}" cy="${yForR(curRAud).toFixed(1)}" r="5" fill="#0EA5E9" stroke="#FFFFFF" stroke-width="2" />` : ''}
    ${expReviewed ? `<circle cx="${markerX.toFixed(1)}" cy="${yForR(curRExp).toFixed(1)}" r="5" fill="#10B981" stroke="#FFFFFF" stroke-width="2" />` : ''}
  `;

  if (statsBar) {
    const statLabel = (reviewed: boolean, stability: number, r: number) =>
      reviewed ? `<strong>${formatDays(stability)}d</strong> (${formatPct(r)})` : '<strong>—</strong> (טרם תורגל)';
    statsBar.innerHTML = `
      <span class="stat-chip">עין <span class="math-ltr" dir="ltr">S_vis</span>: ${statLabel(visReviewed, taam.visual.fsrs.stability, curRVis)}</span>
      <span class="stat-chip">אוזן <span class="math-ltr" dir="ltr">S_aud</span>: ${statLabel(audReviewed, taam.auditory.fsrs.stability, curRAud)}</span>
      <span class="stat-chip">פה <span class="math-ltr" dir="ltr">S_exp</span>: ${statLabel(expReviewed, taam.expressive.fsrs.stability, curRExp)}</span>
      <span class="stat-chip">שער פה (<span class="math-ltr" dir="ltr">P(L_aud) &ge; 70%</span>): <strong>${taam.auditory.bkt.pKnown >= 0.7 ? 'פתוח ✓' : 'סגור 🔒'}</strong></span>
    `;
  }
}

function renderConfusionMatrix(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-matrix-channel]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.matrixChannel === store.activeMatrixChannel);
  });

  const table = document.getElementById('confusion-matrix-table');
  const samplerBox = document.getElementById('distractor-sampler-output');
  if (samplerBox && store.lastSamplerHtml) {
    samplerBox.innerHTML = store.lastSamplerHtml;
  }
  if (!table) return;

  const matrix = getActiveMatrix();
  const tropes = store.learnedTropes;
  const headerCols = tropes.map((t) => `<th>${escapeHtml(t)}</th>`).join('');
  const rows = tropes
    .map((target) => {
      const rowMap = matrix[target] ?? {};
      const cells = tropes
        .map((chosen) => {
          if (target === chosen) return '<td class="confusion-cell-diag">—</td>';
          const val = rowMap[chosen] ?? 0;
          const prior = getConfusionPrior(target, chosen);
          const priorSub = prior > 0 ? `<span class="confusion-prior">prior ${prior.toFixed(2)}</span>` : '';
          if (val > 0) {
            const alpha = Math.min(0.9, 0.25 + val * 0.18).toFixed(2);
            return `<td class="confusion-cell-hot" style="background: rgba(244, 63, 94, ${alpha});">${val.toFixed(2)}${priorSub}</td>`;
          }
          return `<td class="confusion-cell-zero">0${priorSub}</td>`;
        })
        .join('');
      return `<tr><th>${escapeHtml(target)}</th>${cells}</tr>`;
    })
    .join('');

  table.innerHTML = `
    <thead>
      <tr>
        <th>יעד \\ נבחר (${CHANNEL_LABELS[store.activeMatrixChannel]})</th>
        ${headerCols}
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  `;
}

function renderPoolControls(): void {
  const modeSelect = document.getElementById('session-mode-select') as HTMLSelectElement | null;
  if (modeSelect && modeSelect.value !== store.sessionMode) {
    modeSelect.value = store.sessionMode;
  }

  const newSelect = document.getElementById('new-trope-select') as HTMLSelectElement | null;
  if (newSelect) {
    const allNewOptions = Array.from(new Set([...ALL_TROPE_CATALOG, store.targetNewTropeId]));
    newSelect.innerHTML = allNewOptions
      .map(
        (t) =>
          `<option value="${escapeHtml(t)}" ${t === store.targetNewTropeId ? 'selected' : ''}>${escapeHtml(t)}</option>`,
      )
      .join('');
  }

  const poolCandidates = Array.from(
    new Set([...store.learnedTropes, ...Object.keys(store.comboDefinitions)]),
  );

  const renderChipRow = (
    containerId: string,
    activeList: string[],
    activeClass: string,
    poolKind: 'unit' | 'past',
  ) => {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = poolCandidates
      .map((itemId) => {
        const isActive = activeList.includes(itemId);
        const isCombo = isComboItem(itemId, store.comboDefinitions);
        const eligible = isComboEligible(store.adaptiveState, itemId, store.comboDefinitions);
        const lockLabel = isCombo && !eligible ? ' 🔒' : isCombo ? ' ✓' : '';
        const classes = [
          'pool-chip',
          isActive ? activeClass : '',
          isCombo ? 'is-combo' : '',
          isCombo && !eligible ? 'is-locked' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const title = isCombo
          ? `רכיבים: ${(store.comboDefinitions[itemId] ?? []).join(' + ')} · ${eligible ? 'כשיר (עין≥65% ואוזן≥65%)' : 'נעול (נדרש עין≥65% ואוזן≥65%)'}`
          : '';
        return `<button type="button" class="${classes}" data-pool-kind="${poolKind}" data-pool-item="${escapeHtml(itemId)}" title="${escapeHtml(title)}">${escapeHtml(itemId)}${lockLabel}</button>`;
      })
      .join('');

    container.querySelectorAll<HTMLButtonElement>('button[data-pool-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.dataset.poolItem;
        if (!item) return;
        const targetArr = poolKind === 'unit' ? store.unitItemIds : store.pastItemIds;
        const idx = targetArr.indexOf(item);
        if (idx >= 0) targetArr.splice(idx, 1);
        else targetArr.push(item);
        refreshSessionPreview();
        renderPoolControls();
        renderSessionPreview();
      });
    });
  };

  renderChipRow('unit-pool-chips', store.unitItemIds, 'is-active-unit', 'unit');
  renderChipRow('past-pool-chips', store.pastItemIds, 'is-active-past', 'past');
}

function renderSessionPreview(): void {
  const perfBadge = document.getElementById('session-perf-badge');
  const strip = document.getElementById('session-strip');

  if (perfBadge) perfBadge.textContent = `${store.latestSessionDurationMs.toFixed(2)} ms`;
  if (!strip) return;

  if (store.latestSession.length === 0) {
    strip.innerHTML = '<div class="empty-state">אין פריטים כשירים במאגר שנבחר עבור מצב השיעור הנוכחי.</div>';
    return;
  }

  strip.innerHTML = store.latestSession
    .map((ex, idx) => {
      const ch = getChannelForGameType(ex.gameType);
      const channelBadgeClass = ch === 'visual' ? 'badge-new' : ch === 'auditory' ? 'pill-sky' : 'pill-emerald';
      const sourceMeta = ex.sourcePool ? SOURCE_POOL_LABELS[ex.sourcePool] : null;
      const sourceBadge = sourceMeta ? `<span class="pill ${sourceMeta.className}">${sourceMeta.label}</span>` : '';
      const comboBadge = ex.isCombo ? '<span class="pill badge-combo">צירוף</span>' : '';
      const comboPartsLine =
        ex.isCombo && ex.comboParts && ex.comboParts.length > 0
          ? `<div class="exercise-combo-parts">רכיבים: ${escapeHtml(ex.comboParts.join(' + '))}</div>`
          : '';
      const contrastPill = ex.contrastTropeId
        ? `<div class="exercise-contrast">מול: ${escapeHtml(ex.contrastTropeId)}</div>`
        : '';
      const optionHint =
        ex.distractorIds && ex.distractorIds.length > 0
          ? `<div class="exercise-combo-parts">מסיחים: ${escapeHtml(ex.distractorIds.join(', '))}</div>`
          : '';
      return `
        <div class="exercise-card phase-${escapeHtml(ex.phase)}">
          <div class="exercise-card-top">
            <span class="exercise-step">#${idx + 1}</span>
            <div class="exercise-badges">
              <span class="pill ${channelBadgeClass}">${CHANNEL_LABELS[ch]}</span>
              <span class="pill pill-slate">${PHASE_LABELS[ex.phase]}</span>
              ${sourceBadge}
              ${comboBadge}
            </div>
          </div>
          <div class="exercise-trope">${escapeHtml(ex.tropeId)}</div>
          <div class="exercise-type">${GAME_TYPE_LABELS[ex.gameType]} (<code dir="ltr">${escapeHtml(ex.gameType)}</code>)</div>
          ${comboPartsLine}
          ${optionHint}
          ${contrastPill}
        </div>
      `;
    })
    .join('');
}

function renderAll(): void {
  ensureSelectedTropeValid();
  renderTopBar();
  renderSelectorsAndCount();
  renderStateTable();
  renderDeltaLog();
  renderForgettingChart();
  renderConfusionMatrix();
  renderPoolControls();
  renderSessionPreview();
}

function bindEvents(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset as PresetId | undefined;
      if (preset) loadPreset(preset);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.dataset.days ?? 0);
      if (delta > 0) {
        store.simulatedDayOffset += delta;
        refreshSessionPreview();
        renderAll();
      }
    });
  });

  document.getElementById('btn-new-session')?.addEventListener('click', () => {
    startNewLabSession();
  });

  document.getElementById('btn-run-sim-50')?.addEventListener('click', () => {
    run50ExerciseSimulation();
  });

  document.getElementById('btn-add-trope')?.addEventListener('click', () => {
    const select = document.getElementById('add-trope-select') as HTMLSelectElement | null;
    const value = select?.value;
    if (value && !store.learnedTropes.includes(value)) {
      store.learnedTropes.push(value);
      store.selectedTrope = value;
      refreshSessionPreview();
      renderAll();
    }
  });

  document.getElementById('sim-trope-select')?.addEventListener('change', (ev) => {
    const value = (ev.target as HTMLSelectElement).value;
    if (value) {
      store.selectedTrope = value;
      store.selectedDistractor = '';
      store.lastSamplerHtml = '';
      renderAll();
    }
  });

  document.getElementById('sim-distractor-select')?.addEventListener('change', (ev) => {
    store.selectedDistractor = (ev.target as HTMLSelectElement).value;
  });

  document.querySelectorAll<HTMLButtonElement>('[data-outcome]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.outcome as OutcomeActionId | undefined;
      if (action) handleSimulatorAction(action);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-matrix-channel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ch = btn.dataset.matrixChannel as 'auditory' | 'visual' | undefined;
      if (ch) {
        store.activeMatrixChannel = ch;
        store.lastSamplerHtml = '';
        renderConfusionMatrix();
        const box = document.getElementById('distractor-sampler-output');
        if (box) {
          box.innerHTML =
            '<div class="empty-state">לחץ על "בדוק בחירת מסיח (×100)" להרצת 100 דגימות עבור הטעם והמטריצה הנבחרים.</div>';
        }
      }
    });
  });

  document.getElementById('btn-sample-distractors')?.addEventListener('click', () => {
    runDistractorSampler();
  });

  document.getElementById('btn-generate-session')?.addEventListener('click', () => {
    refreshSessionPreview();
    renderSessionPreview();
  });

  document.getElementById('toggle-free-word')?.addEventListener('change', () => {
    refreshSessionPreview();
    renderSessionPreview();
  });

  document.getElementById('session-length-select')?.addEventListener('change', () => {
    refreshSessionPreview();
    renderSessionPreview();
  });

  document.getElementById('session-mode-select')?.addEventListener('change', (ev) => {
    store.sessionMode = ((ev.target as HTMLSelectElement).value as SessionMode) || 'mixed';
    refreshSessionPreview();
    renderSessionPreview();
  });

  document.getElementById('new-trope-select')?.addEventListener('change', (ev) => {
    const val = (ev.target as HTMLSelectElement).value;
    if (val) {
      store.targetNewTropeId = val;
      refreshSessionPreview();
      renderSessionPreview();
    }
  });

  bindGlossaryAndTooltips();
}

function bindGlossaryAndTooltips(): void {
  const glossaryPanel = document.getElementById('glossary-panel') as HTMLDetailsElement | null;
  document.getElementById('btn-toggle-glossary')?.addEventListener('click', () => {
    if (!glossaryPanel) return;
    glossaryPanel.open = !glossaryPanel.open;
    if (glossaryPanel.open) {
      glossaryPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  const tooltipEl = document.getElementById('lab-tooltip');
  if (!tooltipEl) return;

  let pinnedTrigger: HTMLElement | null = null;

  const hideTooltip = () => {
    tooltipEl.hidden = true;
    pinnedTrigger = null;
  };

  const formatTooltipBodyHtml = (body: string): string => {
    const escaped = escapeHtml(body);
    return escaped.replace(
      /(R\(t,S\)\s*=\s*\(1\s*\+\s*\(19\/81\)·\(t\/S\)\)\^-0\.5|P\(L_aud\)\s*&gt;=\s*70%|P\(L_(?:vis|aud|exp)\)|[SR]_(?:vis|aud|exp)|R\s*=\s*(?:90|100)%|t\s*=\s*0|S\s*=\s*0|R\s*=\s*0|P\(L\))/g,
      '<span class="math-ltr" dir="ltr">$1</span>',
    );
  };

  const showTooltip = (trigger: HTMLElement) => {
    const key = trigger.dataset.helpKey;
    if (!key || !HEADER_HELP_TEXTS[key]) return;
    const { title, body } = HEADER_HELP_TEXTS[key];
    tooltipEl.innerHTML = `
      <div class="lab-tooltip-title">${escapeHtml(title)}</div>
      <div class="lab-tooltip-body">${formatTooltipBodyHtml(body)}</div>
    `;
    tooltipEl.hidden = false;

    const rect = trigger.getBoundingClientRect();
    const tipRect = tooltipEl.getBoundingClientRect();
    const margin = 10;

    let top = rect.bottom + 8;
    if (top + tipRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - tipRect.height - 8);
    }
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

    tooltipEl.style.top = `${Math.round(top)}px`;
    tooltipEl.style.left = `${Math.round(left)}px`;
  };

  document.querySelectorAll<HTMLButtonElement>('.help-dot[data-help-key]').forEach((btn) => {
    btn.addEventListener('mouseenter', () => showTooltip(btn));
    btn.addEventListener('focus', () => showTooltip(btn));
    btn.addEventListener('mouseleave', () => {
      if (pinnedTrigger !== btn) hideTooltip();
    });
    btn.addEventListener('blur', () => {
      if (pinnedTrigger !== btn) hideTooltip();
    });
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (pinnedTrigger === btn && !tooltipEl.hidden) hideTooltip();
      else {
        pinnedTrigger = btn;
        showTooltip(btn);
      }
    });
  });

  document.addEventListener('click', (ev) => {
    if (pinnedTrigger && ev.target instanceof Node && !pinnedTrigger.contains(ev.target)) {
      hideTooltip();
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') hideTooltip();
  });
  window.addEventListener('scroll', hideTooltip, { passive: true });
}

bindEvents();
loadPreset('new_user');
