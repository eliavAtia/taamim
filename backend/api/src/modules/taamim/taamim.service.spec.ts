import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { TaamimService } from './taamim.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('TaamimService', () => {
  let service: TaamimService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      taam: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TaamimService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<TaamimService>(TaamimService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getAllTaamim', () => {
    it('should fetch active taamim ordered by orderIndex and map recordings to taamSamples', async () => {
      const mockDbTaamim = [
        {
          id: 'taam-1',
          nameHebrew: 'זרקא',
          unicodeChar: '\u0598',
          orderIndex: 1,
          isActive: true,
          taamSound: { id: 'sound-1', cantor: { id: 'cantor-1', name: 'חיים' } },
          recordings: [
            { id: 'rec-1', recordingType: 'TAAM_SAMPLE', cantor: { id: 'cantor-1' } },
          ],
        },
        {
          id: 'taam-2',
          nameHebrew: 'סגול',
          unicodeChar: '\u0592',
          orderIndex: 2,
          isActive: true,
          taamSound: null,
          recordings: [],
        },
      ];

      prisma.taam.findMany.mockResolvedValue(mockDbTaamim);

      const result = await service.getAllTaamim();

      expect(prisma.taam.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: true },
          orderBy: { orderIndex: 'asc' },
          include: expect.objectContaining({
            recordings: expect.objectContaining({
              where: { recordingType: 'TAAM_SAMPLE' },
            }),
          }),
        }),
      );
      expect(result).toHaveLength(2);
      expect(result[0]).toHaveProperty('taamSamples', mockDbTaamim[0].recordings);
      expect(result[0]).not.toHaveProperty('recordings');
      expect(result[1].taamSamples).toEqual([]);
    });

    it('should return an empty array when no active taamim exist', async () => {
      prisma.taam.findMany.mockResolvedValue([]);

      const result = await service.getAllTaamim();

      expect(result).toEqual([]);
    });
  });

  describe('getTaamById', () => {
    it('should return the requested taam with mapped taamSamples', async () => {
      const mockTaam = {
        id: 'taam-etnahta',
        nameHebrew: 'אתנחתא',
        unicodeChar: '\u0591',
        recordings: [{ id: 'rec-10', recordingType: 'TAAM_SAMPLE' }],
        taamSound: null,
      };

      prisma.taam.findUnique.mockResolvedValue(mockTaam);

      const result = await service.getTaamById('taam-etnahta');

      expect(prisma.taam.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'taam-etnahta' } }),
      );
      expect(result.id).toBe('taam-etnahta');
      expect(result.taamSamples).toEqual(mockTaam.recordings);
      expect(result).not.toHaveProperty('recordings');
    });

    it('should throw NotFoundException when taam ID does not exist', async () => {
      prisma.taam.findUnique.mockResolvedValue(null);

      await expect(service.getTaamById('missing-taam')).rejects.toThrow(
        new NotFoundException('טעם עם מזהה missing-taam לא נמצא'),
      );
    });
  });

  describe('getFreeWordChallengeTropes', () => {
    it('returns scorable tropes with NFC Hebrew names, short-trope flags, and multi-variant detection', async () => {
      prisma.referenceRecording = {
        findMany: jest.fn().mockResolvedValue([{ taamId: 'seed-taam-revia' }]),
      };
      prisma.taam.findMany.mockResolvedValue([
        {
          id: 'seed-taam-maarich',
          nameHebrew: 'מאריך',
          nameEnglish: 'Maarich',
          orderIndex: 1,
          isActive: true,
          taamSound: {
            id: 'taam-sound-maarich',
            audioUrl: '/audio/reference-recordings/taam-sound-maarich/file',
            durationMs: 950,
            pitchDataJson: '[]',
          },
          recordings: [{ id: 'sample-1' }, { id: 'sample-2' }],
        },
        {
          id: 'seed-taam-revia',
          nameHebrew: 'רביע',
          nameEnglish: 'Revia',
          orderIndex: 2,
          isActive: true,
          taamSound: null,
          recordings: [],
        },
        {
          id: 'seed-taam-unscorable',
          nameHebrew: 'שלשלת',
          nameEnglish: 'Shalshelet',
          orderIndex: 3,
          isActive: true,
          taamSound: null,
          recordings: [],
        },
      ]);

      const tropes = await service.getFreeWordChallengeTropes();

      expect(tropes).toHaveLength(2);
      expect(tropes[0]).toEqual(
        expect.objectContaining({
          tropeId: 'seed-taam-maarich',
          nameHebrew: 'מאריך',
          referenceRecordingId: 'taam-sound-maarich',
          recommendedSyllables: '2–4 הברות',
          isShortTrope: true,
          hasMultiVariantReference: true,
        }),
      );
      expect(tropes[1]).toEqual(
        expect.objectContaining({
          tropeId: 'seed-taam-revia',
          nameHebrew: 'רביע',
          referenceRecordingId: null,
          isShortTrope: false,
          hasMultiVariantReference: true,
        }),
      );
    });
  });
});
