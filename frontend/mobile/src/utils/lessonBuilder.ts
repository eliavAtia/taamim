import { Difficulty, pickPracticeRounds, shuffle } from './gameSession';

// ---------- Curriculum ----------

export interface CurriculumLesson {
  id: number;
  unitId: number;
  title: string;
  kind: LessonKind;
  focus: string[];
  parts: number;
}

export type LessonKind = 'intro' | 'practice' | 'review' | 'free_word';

export const UNIT_1_FREE_WORD_LESSON_ID = 13;

export interface FreeWordLessonStep {
  stepNumber: number;
  tropeNameHebrew: 'מאריך' | 'טרחא';
  tropeId: string;
  referenceRecordingId: string;
  isShortTrope: boolean;
  inspirationTitle: string;
  suggestionChipLabel: 'שם' | 'חיה' | 'מקום' | 'חפץ' | 'מילה חדשה' | 'כל מילה';
  sequenceDescription: string;
}

export const FREE_WORD_LESSON_SEQUENCE: FreeWordLessonStep[] = [
  {
    stepNumber: 1,
    tropeNameHebrew: 'מאריך',
    tropeId: 'seed-taam-maarich',
    referenceRecordingId: 'taam-sound-maarich',
    isShortTrope: true,
    inspirationTitle: 'אפשר להתחיל בשם שלך',
    suggestionChipLabel: 'שם',
    sequenceDescription: 'שם שלך או של מישהו שאתה מכיר',
  },
  {
    stepNumber: 2,
    tropeNameHebrew: 'טרחא',
    tropeId: 'seed-taam-tarha',
    referenceRecordingId: 'taam-sound-tarha',
    isShortTrope: true,
    inspirationTitle: 'אפשר לבחור שם של חיה',
    suggestionChipLabel: 'חיה',
    sequenceDescription: 'שם של חיה',
  },
  {
    stepNumber: 3,
    tropeNameHebrew: 'מאריך',
    tropeId: 'seed-taam-maarich',
    referenceRecordingId: 'taam-sound-maarich',
    isShortTrope: true,
    inspirationTitle: 'אפשר לבחור מילה שמתארת מקום',
    suggestionChipLabel: 'מקום',
    sequenceDescription: 'מילה שמתארת מקום',
  },
  {
    stepNumber: 4,
    tropeNameHebrew: 'טרחא',
    tropeId: 'seed-taam-tarha',
    referenceRecordingId: 'taam-sound-tarha',
    isShortTrope: true,
    inspirationTitle: 'אפשר לבחור שם של חפץ שנמצא לידך',
    suggestionChipLabel: 'חפץ',
    sequenceDescription: 'שם של חפץ שנמצא לידך',
  },
  {
    stepNumber: 5,
    tropeNameHebrew: 'טרחא',
    tropeId: 'seed-taam-tarha',
    referenceRecordingId: 'taam-sound-tarha',
    isShortTrope: true,
    inspirationTitle: 'אפשר לבחור מילה שעוד לא השתמשת בה',
    suggestionChipLabel: 'מילה חדשה',
    sequenceDescription: 'מילה שעוד לא השתמשת בה',
  },
  {
    stepNumber: 6,
    tropeNameHebrew: 'מאריך',
    tropeId: 'seed-taam-maarich',
    referenceRecordingId: 'taam-sound-maarich',
    isShortTrope: true,
    inspirationTitle: 'אפשר לבחור כל מילה שבא לך לקרוא',
    suggestionChipLabel: 'כל מילה',
    sequenceDescription: 'כל מילה שבא לך לקרוא',
  },
];

export const LESSON_KINDS = {
  intro: { label: 'היכרות', icon: '▤' },
  practice: { label: 'תרגול', icon: '★' },
  review: { label: 'ריענון', icon: '↻' },
  free_word: { label: 'מילה חופשית', icon: '✦' },
} as const;

const UNIT_ONE_PART_TITLES = [
  ['מכירים את מאריך וטרחא', 'מאריך בכמה מילים', 'טרחא בכמה מילים'],
  ['מתרגלים מאריך', 'מאריך לצד טרחא', 'מאריך בתוך רצף'],
];

export const getPartTitle = (lesson: CurriculumLesson, part: number): string =>
  (lesson.unitId === 1 ? UNIT_ONE_PART_TITLES[lesson.id - 1]?.[part - 1] : undefined) ?? lesson.title;

export interface CurriculumUnit {
  id: number;
  title: string;
  tropes: string[];
  lessons: CurriculumLesson[];
}

const createLessons = (unitId: number, tropes: string[]): CurriculumLesson[] => {
  const [first, second, third = first, fourth = second] = tropes;
  const firstPair = [first, second];
  const secondPair = [...new Set([third, fourth])];
  const hasSecondPair = tropes.length > 2;
  const lessons: [string, LessonKind, string[]][] = [
    [firstPair.join(' ו'), 'intro', firstPair],
    [`${first} במוקד`, 'practice', firstPair],
    [`${second} במוקד`, 'practice', [second, first]],
    [`ריענון ${firstPair.join(' ו')}`, 'review', firstPair],
    [hasSecondPair ? secondPair.join(' ו') : 'מזהים את הסימנים', hasSecondPair ? 'intro' : 'practice', secondPair],
    [hasSecondPair ? `${third} במוקד` : `${first} בהאזנה`, 'practice', secondPair],
    [tropes.length > 3 ? `${fourth} במוקד` : `${second} בתוך רצף`, 'practice', [fourth, third]],
    [unitId === 1 ? 'ריענון ארבעת הטעמים' : 'חוזרים ומחברים', 'review', tropes],
    [hasSecondPair ? `${first} לצד ${third}` : 'מתרגלים את שני הטעמים', 'practice', [...new Set([first, third, second])]],
    [tropes.length > 3 ? `${second} לצד ${fourth}` : 'זיהוי טעמים בהאזנה', 'practice', [...new Set([second, fourth, first])]],
    ['רצפים בפסוק', 'practice', tropes],
    ['ריענון כל היחידה', 'review', tropes],
  ];
  const mappedLessons: CurriculumLesson[] = lessons.map(([title, kind, focus], index) => ({
    id: index + 1,
    unitId,
    title,
    kind,
    focus,
    parts: index === 10 ? 2 : 3,
  }));

  if (unitId === 1) {
    // Stable decoupled ID (13) inserted at display position 5 (after id 4, before id 5)
    // so existing users' progress on lesson IDs 1..12 never shifts.
    mappedLessons.splice(4, 0, {
      id: UNIT_1_FREE_WORD_LESSON_ID,
      unitId: 1,
      title: 'המילה החופשית',
      kind: 'free_word',
      focus: ['מאריך', 'טרחא'],
      parts: 1,
    });
  }

  return mappedLessons;
};

const createUnit = (id: number, title: string, tropes: string[]): CurriculumUnit => ({
  id,
  title,
  tropes,
  lessons: createLessons(id, tropes),
});

export const CURRICULUM_UNITS: CurriculumUnit[] = [
  createUnit(1, 'טעמי סוף פסוק', ['מאריך', 'טרחא', 'אתנח', 'סוף פסוק']),
  createUnit(2, 'שופר מהפך ופשטא', ['שופר מהפך', 'פשטא', 'זקף קטן']),
  createUnit(3, 'זקפים ויתיב', ['זקף גדול', 'יתיב', 'תרי קדמין']),
  createUnit(4, 'שופר הולך ורביע', ['שופר הולך', 'רביע']),
  createUnit(5, 'דרגא ותביר', ['דרגא', 'תביר']),
  createUnit(6, 'משפחת האזלא', ['אזלא גריש', 'אזלא', 'שני גרשיים']),
  createUnit(7, 'תלשא ותרי טעמי', ['תלשא', 'תרי טעמי']),
  createUnit(8, 'זרקא וסגולתא', ['זרקא', 'מקף שופר הולך', 'סגולתא']),
  createUnit(9, 'פזר ופסיק', ['פזר גדול', 'פסיק']),
  createUnit(10, 'טעמים נדירים', ['שלשלת', 'קרני פרה', 'ירח בן יומו']),
];

const MAX_OPTIONS = 4;
const EXERCISES_PER_LESSON = 8;

// ---------- Trope signs (Unicode cantillation marks) ----------
// NOTE: draft mapping - verify Moroccan-tradition sign assignments with the content owner.
const DOTTED_CIRCLE = '\u25CC';
const COMBINING_MARK = /^[\u0591-\u05AF\u05BD]/;

const TROPE_MARKS: Record<string, string> = {
  'מאריך': '\u05A5',
  'מארך': '\u05A5',
  'מירכא': '\u05A5',
  'טרחא': '\u0596',
  'תרחא': '\u0596',
  'טפחא': '\u0596',
  'אתנח': '\u0591',
  'אתנחתא': '\u0591',
  'סוף פסוק': '\u05C3',
  'שופר מהפך': '\u05A4',
  'שופר מהופך': '\u05A4',
  'מהפך': '\u05A4',
  'קדמא': '\u05A8',
  'קדמא שופר מהופך': '\u05A8\u05A4',
  'פשטא': '\u0599',
  'זקף קטן': '\u0594',
  'זקף קטון': '\u0594',
  'זקף גדול': '\u0595',
  'יתיב': '\u059A',
  'תרי קדמין': '\u05A8\u05A8',
  'שופר הולך': '\u05A3',
  'מונח': '\u05A3',
  'רביע': '\u0597',
  'רביעי': '\u0597',
  'דרגא': '\u05A7',
  'תביר': '\u059B',
  'דרגא תביר': '\u05A7\u059B',
  'אזלא גריש': '\u05A8\u059C',
  'אזלא': '\u05A8',
  'גרש': '\u059C',
  'גריש': '\u059C',
  'תרסא': '\u059C',
  'שני גרשיים': '\u059E',
  'שני גרישין': '\u059E',
  'גרישין': '\u059E',
  'תלשא': '\u05A0',
  'תלישא': '\u05A0',
  'תלישא גדולה': '\u05A0',
  'תלישא קטנה': '\u05A0',
  'תרי טעמי': '\u05A9',
  'זרקא': '\u0598',
  'מקף שופר הולך': '\u05A3\u05BE',
  'סגולתא': '\u0592',
  'סגול': '\u0592',
  'פזר גדול': '\u05A1',
  'פזר': '\u05A1',
  'פסיק': '\u05C0',
  'פסק': '\u05C0',
  'שלשלת': '\u0593',
  'קרני פרה': '\u059F',
  'ירח בן יומו': '\u05AA',
  'מאריך טרחא אתנח': '\u05A5\u0596\u0591',
  'מאריך תרחא אתנח': '\u05A5\u0596\u0591',
  'מאריך טרחא סוף פסוק': '\u05A5\u0596\u05C3',
  'מאריך תרחא סוף פסוק': '\u05A5\u0596\u05C3',
};

/** Returns the NFC-normalized display sign for a trope (combining marks sit on a dotted circle). */
export const getTropeSign = (name: string): string => {
  const normalized = name.normalize('NFC').replace(/[\u0591-\u05C7]/g, '').trim();
  const marks = TROPE_MARKS[normalized] ?? TROPE_MARKS[name] ?? '';
  return (COMBINING_MARK.test(marks) ? DOTTED_CIRCLE + marks : marks).normalize('NFC');
};

const TROPE_CANONICAL_ALIASES: Record<string, string> = {
  'תרחא': 'טרחא',
  'טפחא': 'טרחא',
  'מארך': 'מאריך',
  'מירכא': 'מאריך',
  'אתנחתא': 'אתנח',
  'זקף קטון': 'זקף קטן',
  'תלישא': 'תלשא',
  'תלישא גדולה': 'תלשא',
  'תלישא קטנה': 'תלשא',
  'שני גרישין': 'שני גרשיים',
  'גרישין': 'שני גרשיים',
  'רביעי': 'רביע',
  'פסק': 'פסיק',
  'שופר מהופך': 'שופר מהפך',
  'מהפך': 'שופר מהפך',
  'מונח': 'שופר הולך',
};

export const canonicalizeTropeName = (name: string): string => {
  const clean = name.normalize('NFC').replace(/[\u0591-\u05C7]/g, '').trim();
  return TROPE_CANONICAL_ALIASES[clean] ?? clean;
};

export const getLessonCompletedPartsCount = (
  lesson: CurriculumLesson,
  completedLessonKeys: string[],
  completedParts: Record<string, number>,
): number => {
  const key = `${lesson.unitId}-${lesson.id}`;
  return completedLessonKeys.includes(key)
    ? lesson.parts
    : Math.min(lesson.parts, completedParts[key] ?? 0);
};

export const isLessonUnlockedOnPath = (
  unit: CurriculumUnit,
  index: number,
  completedLessonKeys: string[],
  completedParts: Record<string, number>,
): boolean => {
  const lesson = unit.lessons[index];
  if (!lesson) return false;
  const unitUnlocked = unit.id <= 2 || completedLessonKeys.some(
    (key) => key.startsWith(`${unit.id - 1}-`) || key.startsWith(`${unit.id}-`),
  );
  const next = unit.lessons.findIndex(
    (candidate) => getLessonCompletedPartsCount(candidate, completedLessonKeys, completedParts) < candidate.parts,
  );
  const count = getLessonCompletedPartsCount(lesson, completedLessonKeys, completedParts);
  const done = count === lesson.parts;
  const prevDone =
    index > 0 &&
    getLessonCompletedPartsCount(unit.lessons[index - 1], completedLessonKeys, completedParts) ===
      unit.lessons[index - 1].parts;
  const current = unitUnlocked && index === next;
  const locked = !done && !current && count === 0 && !(unitUnlocked && prevDone);
  return !locked;
};

export const isFreeWordChallengeUnlocked = (
  completedLessonKeys: string[],
  completedParts: Record<string, number>,
): boolean => {
  const unit1 = CURRICULUM_UNITS[0];
  if (!unit1) return false;
  const idx = unit1.lessons.findIndex((lesson) => lesson.id === UNIT_1_FREE_WORD_LESSON_ID);
  if (idx < 0) return false;
  return isLessonUnlockedOnPath(unit1, idx, completedLessonKeys, completedParts);
};

export const getLearnedTropeNames = (
  completedLessonKeys: string[],
  completedParts: Record<string, number>,
): string[] => {
  const seen = new Set<string>();
  const learned: string[] = [];
  for (const unit of CURRICULUM_UNITS) {
    for (const lesson of unit.lessons) {
      if (getLessonCompletedPartsCount(lesson, completedLessonKeys, completedParts) < lesson.parts) {
        continue;
      }
      for (const tropeName of lesson.focus) {
        const canonical = canonicalizeTropeName(tropeName);
        if (!canonical || seen.has(canonical)) continue;
        seen.add(canonical);
        learned.push(canonical);
      }
    }
  }
  return learned;
};

// ---------- Exercise model ----------

export type ExerciseStage = 1 | 2 | 3;
export type ExerciseKind =
  | 'INTRO'
  | 'CHOOSE_TROPE'
  | 'MATCH_TROPES'
  | 'LISTEN_CHOOSE_SYMBOL'
  | 'COMPLETE_SEQUENCE';

export interface Exercise {
  id: string;
  unitId: number;
  stage: ExerciseStage;
  kind: ExerciseKind;
  instruction: string;
  prompt?: string;
  /** Name of the correct trope. */
  answer: string;
  /** Optional remote or relative word graphic URL for scalable examples. */
  wordImageUrl?: string;
  /** Optional remote or relative audio URL override. */
  audioUrl?: string;
  /** COMPLETE_SEQUENCE only: full ordered sequence; `answer` is the hidden member. */
  sequence?: string[];
}

export interface SessionExercise extends Exercise {
  lessonId: number;
  /** Shuffled answer options (empty for INTRO). */
  options: string[];
}

/** Generates the default exercise bank directly from the curriculum. */
export const buildExerciseBank = (): Exercise[] => {
  const bank: Exercise[] = [];
  CURRICULUM_UNITS.forEach((unit) => {
    unit.tropes.forEach((trope, i) => {
      const base = { unitId: unit.id, answer: trope };
      bank.push({ ...base, id: `u${unit.id}-intro-${i}`, stage: 1, kind: 'INTRO', instruction: 'טעם חדש' });
      bank.push({
        ...base,
        id: `u${unit.id}-choose-${i}`,
        stage: 2,
        kind: 'CHOOSE_TROPE',
        instruction: 'בחר את התשובה',
        prompt: 'איזה טעם זה?',
      });
      bank.push({
        ...base,
        id: `u${unit.id}-listen-${i}`,
        stage: 2,
        kind: 'LISTEN_CHOOSE_SYMBOL',
        instruction: 'האזן ובחר את הסימן',
        prompt: 'איזה סימן טעם שמעת?',
      });
      if (unit.tropes.length > 1) {
        bank.push({
          ...base,
          id: `u${unit.id}-seq-${i}`,
          stage: 3,
          kind: 'COMPLETE_SEQUENCE',
          instruction: 'השלם את הרצף',
          sequence: unit.tropes,
        });
      }
    });
  });
  return bank;
};

export const DEFAULT_EXERCISE_BANK: Exercise[] = buildExerciseBank();

// ---------- Session engine ----------

/** Options = answer + distractors drawn only from the lesson's unit. */
const buildOptions = (exercise: Exercise, unitTropes: string[]): string[] => {
  if (exercise.kind === 'INTRO') return [];
  const distractors = shuffle(unitTropes)
    .filter((trope) => trope !== exercise.answer)
    .slice(0, MAX_OPTIONS - 1);
  return shuffle([exercise.answer, ...distractors]);
};

const exerciseDifficulty: Record<ExerciseKind, Difficulty> = {
  INTRO: 1,
  CHOOSE_TROPE: 1,
  LISTEN_CHOOSE_SYMBOL: 1,
  MATCH_TROPES: 2,
  COMPLETE_SEQUENCE: 3,
};

export const buildSessionExercises = (
  exercises: Exercise[],
  unitId: number,
  lessonId: number,
  part: number = 1,
  reviewTrope?: string,
): SessionExercise[] => {
  const unit = CURRICULUM_UNITS.find((candidate) => candidate.id === unitId);
  const lesson = unit?.lessons.find((candidate) => candidate.id === lessonId);
  if (!unit || !lesson || part < 1 || part > lesson.parts) return [];

  const previousUnit = lesson.kind === 'review' ? CURRICULUM_UNITS[unitId - 2] : undefined;
  const earlierTropes = previousUnit?.tropes.slice(0, 2) ?? lesson.focus.slice(0, 2);
  const introductionIndex = unitId === 1 && lessonId === 1 ? part - 2 : part - 1;
  const focus = lesson.kind === 'intro' && lesson.focus[introductionIndex]
    ? [lesson.focus[introductionIndex]]
    : lesson.focus;
  const options = [...new Set([...focus, ...(focus.length < 2 ? lesson.focus : []), ...(previousUnit ? earlierTropes : [])])];
  const introductions = lesson.kind === 'practice' && !reviewTrope ? [] : (reviewTrope ? [reviewTrope] : [
    ...(lesson.kind === 'review' ? earlierTropes : []),
    ...focus,
  ]).filter((name, index, names) => names.indexOf(name) === index)
    .flatMap((name) => exercises.find((exercise) => exercise.kind === 'INTRO' && exercise.answer === name) ?? []);
  const practicePool = exercises.filter((exercise) =>
    exercise.stage > 1 &&
    (reviewTrope ? exercise.answer === reviewTrope : options.includes(exercise.answer)) &&
    (exercise.unitId === unitId || exercise.unitId === previousUnit?.id) &&
    (exercise.kind !== 'COMPLETE_SEQUENCE' || options.length > 1),
  );
  const preferred = practicePool.filter((exercise) => {
    if (lessonId === 11 || part === 3) return exercise.kind === 'COMPLETE_SEQUENCE';
    if (part === 2) return exercise.kind === 'CHOOSE_TROPE';
    return exercise.kind === 'LISTEN_CHOOSE_SYMBOL';
  });
  const exerciseCount = lesson.parts === 2 ? 10 : EXERCISES_PER_LESSON;
  const difficulty: Difficulty = lessonId === 11 || part >= 3 ? 3 : part === 2 ? 2 : 1;
  const matching: Exercise[] = lesson.kind === 'practice' && options.length > 1
    ? practicePool.filter(({ kind }) => kind === 'CHOOSE_TROPE')
      .map((exercise) => ({ ...exercise, id: `${exercise.id}-match`, kind: 'MATCH_TROPES' }))
    : [];
  const candidates = [...practicePool, ...matching].map((exercise) => ({
    ...exercise, difficulty: exerciseDifficulty[exercise.kind],
  }));
  const preferredFocus = shuffle(preferred.filter((exercise) => exercise.answer === (reviewTrope ?? focus[0])))[0];
  const first = candidates.find(({ id }) => id === preferredFocus?.id);
  const practice = pickPracticeRounds(candidates, exerciseCount - introductions.length, difficulty, first);

  return [...introductions, ...practice].map((exercise, index) => ({
    ...exercise,
    ...(exercise.kind === 'COMPLETE_SEQUENCE' ? { sequence: options } : {}),
    id: `${exercise.id}-lesson-${lessonId}-part-${part}-${index}`,
    lessonId,
    options: buildOptions(exercise, options),
  }));
};
