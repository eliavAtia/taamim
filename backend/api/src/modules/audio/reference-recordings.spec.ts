import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { existsSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { AudioService } from './audio.service';
import { TaamimService } from '../taamim/taamim.service';
import { PrismaService } from '../../prisma/prisma.service';

const SEEDED_RECORDINGS = [
  {
    taamId: 'seed-taam-maarich',
    nameHebrew: 'מאריך',
    recordingId: 'taam-sound-maarich',
    storagePath: 'storage/reference-audio/maarich.ogg',
  },
  {
    taamId: 'seed-taam-tarha',
    nameHebrew: 'טרחא',
    recordingId: 'taam-sound-tarha',
    storagePath: 'storage/reference-audio/tarha.ogg',
  },
  {
    taamId: 'seed-taam-atnah',
    nameHebrew: 'אתנח',
    recordingId: 'taam-sound-atnah',
    storagePath: 'storage/reference-audio/atnah.ogg',
  },
  {
    taamId: 'seed-taam-sof-pasuk',
    nameHebrew: 'סוף פסוק',
    recordingId: 'taam-sound-sof-pasuk',
    storagePath: 'storage/reference-audio/sof-pasuk.ogg',
  },
];

function resolveDatabaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  const envPath = path.resolve(__dirname, '../../../.env');
  if (!existsSync(envPath)) {
    return undefined;
  }

  const match = readFileSync(envPath, 'utf8').match(/^DATABASE_URL=["']?(.+?)["']?$/m);
  return match?.[1];
}

describe('Reference Recordings Regression (Database -> API -> Audio File)', () => {
  let audioService: AudioService;
  let taamimService: TaamimService;
  let prismaMock: any;

  beforeEach(async () => {
    prismaMock = {
      taam: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
      referenceRecording: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AudioService,
        TaamimService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((_key: string, defaultValue?: any) => defaultValue),
          },
        },
      ],
    }).compile();

    audioService = module.get<AudioService>(AudioService);
    taamimService = module.get<TaamimService>(TaamimService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('delivers valid taamSound metadata and audioUrl for all Unit 1 tropes via TaamimService', async () => {
    const dbRows = SEEDED_RECORDINGS.map((item, idx) => ({
      id: item.taamId,
      nameHebrew: item.nameHebrew,
      orderIndex: idx + 1,
      isActive: true,
      taamSound: {
        id: item.recordingId,
        audioUrl: `/audio/reference-recordings/${item.recordingId}/file`,
        storagePath: item.storagePath,
        durationMs: 2000,
        tonicF0: 196.0,
        pitchDataJson: JSON.stringify([{ timestampMs: 0, f0Hz: 196, semitoneRel: 0 }]),
      },
      recordings: [],
    }));

    prismaMock.taam.findMany.mockResolvedValue(dbRows);

    const taamim = await taamimService.getAllTaamim();

    expect(taamim).toHaveLength(4);
    for (const taam of taamim) {
      expect(taam.taamSound).toBeDefined();
      expect(taam.taamSound?.id).toBeTruthy();
      expect(taam.taamSound?.audioUrl).toMatch(/^\/audio\/reference-recordings\/.+\/file$/);
      expect(taam.taamSound?.durationMs).toBeGreaterThan(0);
      expect(taam.taamSound?.tonicF0).toBeGreaterThan(0);
      expect(taam.taamSound?.pitchDataJson).toBeTruthy();
    }
  });

  it.each(SEEDED_RECORDINGS)(
    'resolves playable non-empty audio stream for $nameHebrew ($recordingId)',
    async ({ recordingId, storagePath }) => {
      prismaMock.referenceRecording.findUnique.mockResolvedValue({
        storagePath,
      });

      const resolved = await audioService.getReferenceAudio(recordingId);
      const mp3Exists = existsSync(
        path.resolve(__dirname, '../../..', storagePath.replace(/\.ogg$/i, '.mp3')),
      );

      expect(existsSync(resolved.filePath)).toBe(true);
      expect(statSync(resolved.filePath).size).toBeGreaterThan(0);
      expect(resolved.contentType).toBe(mp3Exists ? 'audio/mpeg' : 'audio/ogg');
      expect(resolved.fileName).toMatch(mp3Exists ? /\.mp3$/ : /\.ogg$/);
    },
  );

  it('verifies seeded reference recordings exist and are linked to Unit 1 tropes in PostgreSQL', async () => {
    const dbUrl = resolveDatabaseUrl();
    if (!dbUrl || !dbUrl.startsWith('postgres')) {
      return;
    }

    const prismaClient = new PrismaClient({
      datasources: { db: { url: dbUrl } },
    });

    try {
      try {
        await prismaClient.$connect();
      } catch {
        // Gracefully skip live DB assertion when PostgreSQL is offline (e.g. isolated CI)
        return;
      }

      const dbRecordings = await prismaClient.referenceRecording.findMany({
        where: {
          id: { in: SEEDED_RECORDINGS.map((r) => r.recordingId) },
        },
        include: {
          soundForTaam: true,
        },
      });

      expect(dbRecordings).toHaveLength(SEEDED_RECORDINGS.length);

      for (const expected of SEEDED_RECORDINGS) {
        const found = dbRecordings.find((rec) => rec.id === expected.recordingId);
        expect(found).toBeDefined();
        expect(found?.audioUrl).toBe(`/audio/reference-recordings/${expected.recordingId}/file`);
        expect(found?.storagePath).toBe(expected.storagePath);
        expect(found?.durationMs).toBeGreaterThan(0);
        expect(found?.tonicF0).toBeGreaterThan(0);
        expect(found?.pitchDataJson).toBeTruthy();
        expect(found?.soundForTaam?.id).toBe(expected.taamId);
      }
    } finally {
      await prismaClient.$disconnect();
    }
  });
});
