const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const ids = {
  cantor: 'seed-cantor-moroccan-001',
  unit: 'seed-unit-001',
  demoUser: 'seed-user-david-001',
};

// Complete list of standard Moroccan Cantillation marks
const taamim = [
  ['zarqa', 'זרקא', 'Zarqa', 'MAFSIK', '\u0598', 'U+0598'],
  ['maqaf-shofar-holekh', 'מקף שופר הולך', 'Maqaf Shofar Holekh', 'MESHART', '\u05BE\u05A3', 'U+05BE U+05A3'],
  ['segolta', 'סגולתא', 'Segolta', 'MAFSIK', '\u0592', 'U+0592'],
  ['pazer-gadol', 'פזר גדול', 'Pazer Gadol', 'MAFSIK', '\u05A1', 'U+05A1'],
  ['talsha', 'תלשא', 'Talsha', 'MAFSIK', '\u05A0', 'U+05A0'],
  ['azla-gerish', 'אזלא גריש', 'Azla Gerish', 'MAFSIK', '\u05A8\u059C', 'U+05A8 U+059C'],
  ['paseq', 'פסק', 'Paseq', 'MAFSIK', '\u05C0', 'U+05C0'],
  ['revia', 'רביע', 'Revia', 'MAFSIK', '\u0597', 'U+0597'],
  ['qadma-mahpakh', 'קדמא שופר מהופך', 'Qadma Shofar Mehupakh', 'MESHART', '\u05A8\u05A4', 'U+05A8 U+05A4'],
  ['pashta', 'פשטא', 'Pashta', 'MAFSIK', '\u0599', 'U+0599'],
  ['trei-qadmin', 'תרי קדמין', 'Trei Qadmin', 'MESHART', '\u05A8\u05A8', 'U+05A8 U+05A8'],
  ['zaqef-qaton', 'זקף קטון', 'Zaqef Qaton', 'MAFSIK', '\u0594', 'U+0594'],
  ['zaqef-gadol', 'זקף גדול', 'Zaqef Gadol', 'MAFSIK', '\u0595', 'U+0595'],
  ['shalshelet', 'שלשלת', 'Shalshelet', 'MAFSIK', '\u0593', 'U+0593'],
  ['shnei-gerishin', 'שני גרישין', 'Shnei Gerishin', 'MAFSIK', '\u059E', 'U+059E'],
  ['trei-taamei', 'תרי טעמי', 'Trei Taamei', 'MESHART', '\u05A9', 'U+05A9'],
  ['darga-tevir', 'דרגא תביר', 'Darga Tevir', 'MAFSIK', '\u05A7\u059B', 'U+05A7 U+059B'],
  ['maarikh-tarha-etnah', 'מאריך טרחא אתנח', 'Maarikh Tarha Etnah', 'MAFSIK', '\u05BD\u0596\u0591', 'U+05BD U+0596 U+0591'],
  ['yetiv', 'יתיב', 'Yetiv', 'MAFSIK', '\u059A', 'U+059A'],
  ['maarikh-tarha-sof-pasuq', 'מאריך טרחא סוף פסוק', 'Maarikh Tarha Sof Pasuq', 'MAFSIK', '\u05BD\u0596\u05C3', 'U+05BD U+0596 U+05C3'],
  ['yareah-ben-yomo', 'ירח בן יומו', 'Yareah Ben Yomo', 'MESHART', '\u05AA', 'U+05AA'],
  ['qarnei-farah', 'קרני פרה', 'Qarnei Farah', 'MAFSIK', '\u059F', 'U+059F'],
  ['tarsa', 'תרסא', 'Tarsa', 'MESHART', '\u059C', 'U+059C'],
].map(([slug, nameHebrew, nameEnglish, category, unicodeSymbol, unicodeHex], index) => ({
  id: `seed-taam-${slug}`,
  nameHebrew,
  nameEnglish,
  category,
  unicodeSymbol,
  unicodeHex,
  descriptionHebrew: `טעם ${nameHebrew} במסורת המרוקאית.`,
  orderIndex: index + 1,
  isActive: true,
}));

// Atomic Cantillation marks for Unit 1 ("טעמי סוף פסוק")
const unit1Tropes = [
  {
    slug: 'maarich',
    nameHebrew: 'מאריך',
    nameEnglish: 'Maarich',
    category: 'MESHART',
    unicodeSymbol: '\u05A5',
    unicodeHex: 'U+05A5',
    descriptionHebrew: 'טעם משרת המקדים את הטרחא. תנועה מתונה ומאריכה אל קו הבסיס.',
    fileName: 'maarich.ogg',
    durationMs: 950,
    keyframes: [
      [0, 0.0],
      [200, 0.0],
      [450, 1.2],
      [700, 0.8],
      [950, 0.0],
    ],
  },
  {
    slug: 'tarha',
    nameHebrew: 'טרחא',
    nameEnglish: 'Tarha',
    category: 'MESHART',
    unicodeSymbol: '\u0596',
    unicodeHex: 'U+0596',
    descriptionHebrew: 'טעם משרת או מפסיק משני המכין את האתנח או סוף הפסוק במסורת מרוקו.',
    fileName: 'tarha.ogg',
    durationMs: 1100,
    keyframes: [
      [0, 2.0],
      [250, 2.0],
      [500, 1.0],
      [750, 0.0],
      [950, -1.2],
      [1100, 0.0],
    ],
  },
  {
    slug: 'atnah',
    nameHebrew: 'אתנח',
    nameEnglish: 'Atnah',
    category: 'MAFSIK',
    unicodeSymbol: '\u0591',
    unicodeHex: 'U+0591',
    descriptionHebrew: 'המפסיק הראשי במחצית הפסוק. מלודיה מרוקאית עשירה העולה לטרצה ומסיימת בנחת.',
    fileName: 'atnah.ogg',
    durationMs: 1600,
    keyframes: [
      [0, 0.0],
      [250, 1.5],
      [550, 3.5],
      [800, 4.8],
      [1100, 3.2],
      [1350, 1.5],
      [1600, 0.0],
    ],
  },
  {
    slug: 'sof-pasuk',
    nameHebrew: 'סוף פסוק',
    nameEnglish: 'Sof Pasuk',
    category: 'MAFSIK',
    unicodeSymbol: '\u05C3',
    unicodeHex: 'U+05C3',
    descriptionHebrew: 'המפסיק החותם את הפסוק. ירידה קלאסית אל מתחת לטוניקה וחזרה לסיום יציב.',
    fileName: 'sof-pasuk.ogg',
    durationMs: 1800,
    keyframes: [
      [0, 2.0],
      [300, 2.2],
      [600, 1.0],
      [900, 0.0],
      [1200, -1.0],
      [1500, -2.2],
      [1700, 0.0],
      [1800, 0.0],
    ],
  },
];

/**
 * Interpolates smooth keyframe semitones into high-resolution pitch contour points
 */
function interpolateContour(tonicF0Hz, durationMs, keyframes, stepMs = 80) {
  const points = [];
  const numSteps = Math.ceil(durationMs / stepMs);

  for (let i = 0; i <= numSteps; i++) {
    const t = Math.min(i * stepMs, durationMs);

    // Find bounding keyframes
    let k0 = keyframes[0];
    let k1 = keyframes[keyframes.length - 1];

    for (let k = 0; k < keyframes.length - 1; k++) {
      if (t >= keyframes[k][0] && t <= keyframes[k + 1][0]) {
        k0 = keyframes[k];
        k1 = keyframes[k + 1];
        break;
      }
    }

    const span = k1[0] - k0[0] || 1;
    const alpha = (t - k0[0]) / span;
    const semitoneRel = Number((k0[1] + alpha * (k1[1] - k0[1])).toFixed(2));
    const f0Hz = Number((tonicF0Hz * 2 ** (semitoneRel / 12)).toFixed(2));

    points.push({
      timestampMs: t,
      f0Hz,
      semitoneRel,
      confidence: 0.98,
      isVoiced: true,
    });
  }

  return {
    tonicF0Hz,
    durationMs,
    sampleRate: 22050,
    points,
  };
}

async function main() {
  const demoPasswordHash = await bcrypt.hash('123456', 10);

  // 1. Demo User
  await prisma.user.upsert({
    where: { email: 'david@taamim.app' },
    update: {
      passwordHash: demoPasswordHash,
      displayName: 'דוד',
    },
    create: {
      id: ids.demoUser,
      email: 'david@taamim.app',
      username: 'david_demo',
      displayName: 'דוד',
      passwordHash: demoPasswordHash,
      totalXp: 120,
      hearts: 5,
      streakCount: 3,
    },
  });

  // 2. Moroccan Reference Cantor
  const cantor = await prisma.cantor.upsert({
    where: { id: ids.cantor },
    update: {
      nameHebrew: 'ר\' חיים לוק (מסורת מרוקו)',
      tradition: 'MOROCCAN_GENERAL',
      bioHebrew: 'הקלטות ייחוס אותנטיות של טעמי המקרא במסורת יהדות מרוקו.',
      isActive: true,
    },
    create: {
      id: ids.cantor,
      nameHebrew: 'ר\' חיים לוק (מסורת מרוקו)',
      tradition: 'MOROCCAN_GENERAL',
      bioHebrew: 'הקלטות ייחוס אותנטיות של טעמי המקרא במסורת יהדות מרוקו.',
      isActive: true,
    },
  });

  // 3. Standard Catalog Taamim
  for (const taam of taamim) {
    await prisma.taam.upsert({
      where: { id: taam.id },
      update: taam,
      create: taam,
    });
  }

  // 4. Unit 1 Course Unit
  const unit = await prisma.courseUnit.upsert({
    where: { id: ids.unit },
    update: {
      titleHebrew: 'יחידה 1: טעמי סוף פסוק',
      descriptionHebrew: 'ארבעת הטעמים היסודיים של סוף הפסוק במסורת מרוקו: מאריך, טרחא, אתנח וסוף פסוק.',
      orderIndex: 1,
    },
    create: {
      id: ids.unit,
      titleHebrew: 'יחידה 1: טעמי סוף פסוק',
      descriptionHebrew: 'ארבעת הטעמים היסודיים של סוף הפסוק במסורת מרוקו: מאריך, טרחא, אתנח וסוף פסוק.',
      orderIndex: 1,
    },
  });

  // 5. Unit 1 Tropes, Audio References, Lessons & Items
  const tonicF0 = 120.0; // Baseline Cantor Tonic in Hz

  for (let index = 0; index < unit1Tropes.length; index++) {
    const item = unit1Tropes[index];
    const taamId = `seed-taam-${item.slug}`;
    const recordingId = `taam-sound-${item.slug}`;
    const lessonId = `seed-lesson-u1-l${index + 1}`;
    const lessonItemId = `seed-item-u1-l${index + 1}`;

    // A. Upsert Taam
    const taam = await prisma.taam.upsert({
      where: { id: taamId },
      update: {
        nameHebrew: item.nameHebrew,
        nameEnglish: item.nameEnglish,
        category: item.category,
        unicodeSymbol: item.unicodeSymbol,
        unicodeHex: item.unicodeHex,
        descriptionHebrew: item.descriptionHebrew,
        orderIndex: taamim.length + index + 1,
        isActive: true,
      },
      create: {
        id: taamId,
        nameHebrew: item.nameHebrew,
        nameEnglish: item.nameEnglish,
        category: item.category,
        unicodeSymbol: item.unicodeSymbol,
        unicodeHex: item.unicodeHex,
        descriptionHebrew: item.descriptionHebrew,
        orderIndex: taamim.length + index + 1,
        isActive: true,
      },
    });

    // B. Upsert Reference Recording with Pitch Contour
    const contour = interpolateContour(tonicF0, item.durationMs, item.keyframes);
    const referenceRecording = await prisma.referenceRecording.upsert({
      where: { id: recordingId },
      update: {
        taamId: taam.id,
        cantorId: cantor.id,
        audioUrl: `/audio/reference-recordings/${recordingId}/file`,
        storagePath: `storage/reference-audio/${item.fileName}`,
        recordingType: 'TAAM_SOUND',
        durationMs: item.durationMs,
        sampleRate: 22050,
        tonicF0,
        pitchDataJson: JSON.stringify(contour),
        isVerified: true,
      },
      create: {
        id: recordingId,
        taamId: taam.id,
        cantorId: cantor.id,
        audioUrl: `/audio/reference-recordings/${recordingId}/file`,
        storagePath: `storage/reference-audio/${item.fileName}`,
        recordingType: 'TAAM_SOUND',
        durationMs: item.durationMs,
        sampleRate: 22050,
        tonicF0,
        pitchDataJson: JSON.stringify(contour),
        isVerified: true,
      },
    });

    // Link taam sound
    await prisma.taam.update({
      where: { id: taam.id },
      data: { taamSoundId: referenceRecording.id },
    });

    // C. Upsert Lesson
    const lesson = await prisma.lesson.upsert({
      where: { id: lessonId },
      update: {
        unitId: unit.id,
        titleHebrew: `שיעור ${index + 1}: נגינת ה${item.nameHebrew}`,
        orderIndex: index + 1,
      },
      create: {
        id: lessonId,
        unitId: unit.id,
        titleHebrew: `שיעור ${index + 1}: נגינת ה${item.nameHebrew}`,
        orderIndex: index + 1,
      },
    });

    // D. Upsert Lesson Item
    await prisma.lessonItem.upsert({
      where: { id: lessonItemId },
      update: {
        lessonId: lesson.id,
        taamId: taam.id,
        referenceRecordingId: referenceRecording.id,
        type: 'PITCH_MATCH',
        promptHebrew: `האזן לנגינת ה${item.nameHebrew}, הקלט את עצמך וחזור על המבנה המלודי.`,
        orderIndex: 1,
      },
      create: {
        id: lessonItemId,
        lessonId: lesson.id,
        taamId: taam.id,
        referenceRecordingId: referenceRecording.id,
        type: 'PITCH_MATCH',
        promptHebrew: `האזן לנגינת ה${item.nameHebrew}, הקלט את עצמך וחזור על המבנה המלודי.`,
        orderIndex: 1,
      },
    });
  }

  // Ensure Unit 1 Lesson 5 ("המילה החופשית", stable id 13) exists without altering existing lesson IDs 1..4
  await prisma.lesson.upsert({
    where: { id: 'seed-lesson-u1-l13' },
    update: {
      unitId: unit.id,
      titleHebrew: 'המילה החופשית',
      orderIndex: 5,
    },
    create: {
      id: 'seed-lesson-u1-l13',
      unitId: unit.id,
      titleHebrew: 'המילה החופשית',
      orderIndex: 5,
    },
  });

  console.log(
    `Seeded Unit 1 ("טעמי סוף פסוק") with 4 atomic tropes (מאריך, טרחא, אתנח, סוף פסוק), Free-Word lesson (seed-lesson-u1-l13), and full audio pitch data.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
