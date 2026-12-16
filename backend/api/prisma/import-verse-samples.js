const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

async function importVerseSamples(slug, accent, samples) {
  const prisma = new PrismaClient();
  const apiRoot = path.resolve(__dirname, '..');
  const audioEngine = process.env.AUDIO_ENGINE_URL || 'http://127.0.0.1:8000';
  const cantorId = 'taamim-sample-contributor';
  const taamId = `seed-taam-${slug}`;

  try {
    await prisma.taam.findUniqueOrThrow({ where: { id: taamId } });
    const recordings = [];
    for (const [number, verse, word, verseText, fileLabel] of samples) {
      const id = `${slug}-verse-${number}`;
      const words = verseText.normalize('NFC').split(/\s+/).map((token) => token.replace(/׃$/, ''));
      const target = word.normalize('NFC');
      const candidates = target.includes('־') ? words : words.flatMap((token) => token.split('־'));
      if (!word.includes(accent) || candidates.filter((token) => token === target).length !== 1) {
        throw new Error(`Ambiguous or invalid target word for ${id}`);
      }
      const fileName = fileLabel ? `${id}__${fileLabel}.m4a` : `${id}.m4a`;
      const storagePath = `storage/taam-samples/${slug}/${fileName}`;
      const audio = await readFile(path.join(apiRoot, storagePath));
      const form = new FormData();
      form.set('file', new Blob([audio], { type: 'audio/mp4' }), fileName);
      const response = await fetch(`${audioEngine}/api/v1/extract-pitch`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`Could not decode ${id}: HTTP ${response.status}`);
      const contour = await response.json();
      if (!contour.durationMs || !contour.sampleRate || !contour.tonicF0Hz || !contour.points?.length) {
        throw new Error(`No usable voiced audio in ${id}`);
      }
      recordings.push({
        id, taamId, cantorId, storagePath,
        audioUrl: `/audio/reference-recordings/${id}/file`,
        recordingType: 'TAAM_SAMPLE',
        durationMs: contour.durationMs,
        sampleRate: contour.sampleRate,
        tonicF0: contour.tonicF0Hz,
        pitchDataJson: JSON.stringify(contour),
        sampleContext: { book: 'בראשית', chapter: 1, verse, word, verseText },
      });
    }

    await prisma.$transaction([
      prisma.cantor.upsert({
        where: { id: cantorId },
        update: {},
        create: { id: cantorId, nameHebrew: 'הקלטות דוגמה של טעמים' },
      }),
      ...recordings.map(({ id, ...recording }) => prisma.referenceRecording.upsert({
        where: { id },
        create: { id, ...recording, isVerified: false },
        update: recording,
      })),
    ]);
    console.log(`Imported ${recordings.length} ${slug} examples.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { importVerseSamples };
