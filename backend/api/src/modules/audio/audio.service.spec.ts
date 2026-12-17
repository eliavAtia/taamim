import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { AudioController } from './audio.controller';
import { AudioService } from './audio.service';
import { PrismaService } from '../../prisma/prisma.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AudioService', () => {
  let service: AudioService;
  let prisma: any;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: any) => {
      if (key === 'AUDIO_ENGINE_URL') return 'http://audio-engine.test:8000';
      return defaultValue;
    }),
  };

  const validAudioFile = {
    buffer: Buffer.from('fake-wav-audio-bytes'),
    originalname: 'recording.wav',
    mimetype: 'audio/wav',
    size: 20,
  };

  beforeEach(async () => {
    prisma = {
      referenceRecording: {
        findUnique: jest.fn(),
      },
      user: {
        update: jest.fn(),
      },
      userPracticeAttempt: {
        create: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AudioService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<AudioService>(AudioService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('evaluateRecording - Validation', () => {
    it('should throw BadRequestException when userId or referenceRecordingId is missing', async () => {
      await expect(
        service.evaluateRecording(undefined, 'ref-1', validAudioFile),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.evaluateRecording('user-1', '', validAudioFile),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject an empty audio file (size 0 or empty buffer)', async () => {
      await expect(
        service.evaluateRecording('user-1', 'ref-1', {
          buffer: Buffer.alloc(0),
          originalname: 'empty.wav',
          mimetype: 'audio/wav',
          size: 0,
        }),
      ).rejects.toThrow('פורמט ההקלטה אינו נתמך או שהקובץ ריק');
    });

    it('should reject an unsupported audio format/mimetype', async () => {
      await expect(
        service.evaluateRecording('user-1', 'ref-1', {
          buffer: Buffer.from('some-bytes'),
          originalname: 'notes.txt',
          mimetype: 'text/plain',
          size: 10,
        }),
      ).rejects.toThrow('פורמט ההקלטה אינו נתמך או שהקובץ ריק');
    });
  });

  describe('evaluateRecording - Audio Engine Integration', () => {
    it('should extract pitch, score attempt via Python engine, persist attempt, and return formatted result', async () => {
      const mockExtractedPitch = {
        tonicF0Hz: 220,
        durationMs: 1200,
        points: [{ timestampMs: 0, f0Hz: 220, semitoneRel: 0, isVoiced: true }],
      };
      const mockScoreResponse = {
        dtwDistance: 0.42,
        accuracyScore: 90,
        pitchAccuracy: 92,
        timingAccuracy: 88,
        isPassed: true,
        feedbackHebrew: 'מצוין! סלסול מרוקאי מדויק ומלוטש להפליא!',
      };

      mockedAxios.post
        .mockResolvedValueOnce({ data: mockExtractedPitch })
        .mockResolvedValueOnce({ data: mockScoreResponse });

      prisma.referenceRecording.findUnique.mockResolvedValue({
        id: 'ref-1',
        tonicF0: 196,
        pitchDataJson: JSON.stringify([{ f0Hz: 196, semitoneRel: 0, isVoiced: true }]),
        taam: { id: 'taam-1' },
        cantor: { id: 'cantor-1' },
      });
      prisma.user.update.mockResolvedValue({ id: 'user-1', totalXp: 18 });
      prisma.userPracticeAttempt.create.mockResolvedValue({ id: 'attempt-99' });

      const result = await service.evaluateRecording('user-1', 'ref-1', validAudioFile);

      expect(mockedAxios.post).toHaveBeenNthCalledWith(
        1,
        'http://audio-engine.test:8000/api/v1/extract-pitch',
        expect.anything(),
        expect.objectContaining({ timeout: 30_000 }),
      );
      expect(mockedAxios.post).toHaveBeenNthCalledWith(
        2,
        'http://audio-engine.test:8000/api/v1/score-attempt',
        expect.objectContaining({
          userContour: mockExtractedPitch,
          referenceTonicF0: 196,
        }),
      );
      expect(prisma.userPracticeAttempt.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            referenceRecordingId: 'ref-1',
            accuracyScore: 90,
            isPassed: true,
            xpEarned: 18,
          }),
        }),
      );
      expect(result).toEqual({
        attemptId: 'attempt-99',
        accuracyScore: 90,
        pitchAccuracy: 92,
        timingAccuracy: 88,
        isPassed: true,
        feedbackHebrew: 'מצוין! סלסול מרוקאי מדויק ומלוטש להפליא!',
        xpEarned: 18,
        userContour: {
          points: mockExtractedPitch.points,
          tonicF0Hz: 220,
          durationMs: 1200,
        },
      });
    });

    it('should throw controlled BadRequestException when audio engine times out during pitch extraction', async () => {
      const timeoutError = Object.assign(new Error('timeout of 30000ms exceeded'), {
        code: 'ECONNABORTED',
      });
      mockedAxios.post.mockRejectedValueOnce(timeoutError);

      await expect(
        service.evaluateRecording('user-1', 'ref-1', validAudioFile),
      ).rejects.toThrow(
        new BadRequestException('לא ניתן היה לעבד את ההקלטה: timeout of 30000ms exceeded'),
      );
    });

    it('should surface Python engine detail message when audio engine returns HTTP error', async () => {
      const engineError = {
        message: 'Request failed with status code 422',
        response: { data: { detail: 'No voiced pitch detected' } },
      };
      mockedAxios.post.mockRejectedValueOnce(engineError);

      await expect(
        service.evaluateRecording('user-1', 'ref-1', validAudioFile),
      ).rejects.toThrow(
        new BadRequestException('לא ניתן היה לעבד את ההקלטה: No voiced pitch detected'),
      );
    });
  });

  describe('evaluateAttempt - Edge Cases & Failures', () => {
    it('should throw NotFoundException when reference recording does not exist', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue(null);

      await expect(
        service.evaluateAttempt('user-1', 'missing-ref', { points: [] }),
      ).rejects.toThrow(new NotFoundException('הקלטת החזן לא נמצאה'));
    });

    it('should throw controlled BadRequestException when score-attempt endpoint is down', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        id: 'ref-1',
        tonicF0: 220,
        pitchDataJson: [],
      });
      mockedAxios.post.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:8000'));

      await expect(
        service.evaluateAttempt('user-1', 'ref-1', { points: [] }),
      ).rejects.toThrow(
        new BadRequestException(
          'שגיאה בתקשורת עם מנוע ה-DSP של האודיו: connect ECONNREFUSED 127.0.0.1:8000',
        ),
      );
    });

    it('should award minimum 5 XP on failed attempt and ignore non-fatal user XP update failure', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        id: 'ref-1',
        tonicF0: 220,
        pitchDataJson: [],
      });
      mockedAxios.post.mockResolvedValueOnce({
        data: {
          dtwDistance: 3.2,
          accuracyScore: 40,
          pitchAccuracy: 35,
          timingAccuracy: 60,
          isPassed: false,
          feedbackHebrew: 'נסה שוב',
        },
      });
      prisma.user.update.mockRejectedValueOnce(new Error('Guest session user not in DB'));
      prisma.userPracticeAttempt.create.mockResolvedValue({ id: 'attempt-guest' });

      const result = await service.evaluateAttempt('guest-1', 'ref-1', {
        tonicF0Hz: 210,
        points: [],
      });

      expect(result.isPassed).toBe(false);
      expect(result.xpEarned).toBe(5);
      expect(result.attemptId).toBe('attempt-guest');
    });

    it.each([
      {
        tier: 'excellent' as const,
        accuracyScore: 91,
        isPassed: true,
        primaryIssue: null,
        refinementHintHebrew: null,
        rawIssue: null,
      },
      {
        tier: 'good' as const,
        accuracyScore: 73,
        isPassed: true,
        primaryIssue: 'alignment' as const,
        refinementHintHebrew: 'הקפד להשלים את סיום הטעם בקצב יציב.',
        rawIssue: 'alignment',
      },
      {
        tier: 'retry' as const,
        accuracyScore: 48,
        isPassed: false,
        primaryIssue: 'too_short' as const,
        refinementHintHebrew: 'נסה לשיר את הטעם במלואו ובקול ברור קרוב יותר למיקרופון.',
        rawIssue: 'insufficient_voice',
      },
    ])(
      'maps feedbackTier=$tier, refinementHintHebrew, and additive diagnostics when returned by Python',
      async ({ tier, accuracyScore, isPassed, primaryIssue, refinementHintHebrew, rawIssue }) => {
        prisma.referenceRecording.findUnique.mockResolvedValue({
          id: 'ref-1',
          taamId: 'seed-taam-talsha',
          tonicF0: 196,
          pitchDataJson: JSON.stringify([{ timestampMs: 0, f0Hz: 196, semitoneRel: 0, isVoiced: true }]),
        });
        mockedAxios.post.mockResolvedValueOnce({
          data: {
            dtwDistance: 0.72,
            accuracyScore,
            rawDtwScore: 84.5,
            pitchAccuracy: 88,
            timingAccuracy: 92,
            isPassed,
            feedbackTier: tier,
            primaryIssue: rawIssue,
            refinementHintHebrew,
            matchedVariantId: 'var-talsha-2',
            matchedVariantIndex: 1,
            penalties: { direction: 4.2, range: 1.5, warp: 12.0, rawWarp: 15.8 },
            feedbackHebrew: 'משוב מפורט',
          },
        });
        prisma.user.update.mockResolvedValue({ id: 'user-1' });
        prisma.userPracticeAttempt.create.mockResolvedValue({ id: `attempt-${tier}` });

        const result = await service.evaluateAttempt('user-1', 'ref-1', {
          tonicF0Hz: 210,
          durationMs: 1100,
          points: [{ timestampMs: 0, f0Hz: 210, semitoneRel: 0, isVoiced: true }],
        });

        expect(result.feedbackTier).toBe(tier);
        expect(result.primaryIssue).toBe(primaryIssue);
        expect(result.refinementHintHebrew).toBe(refinementHintHebrew);
        expect(result.matchedVariantId).toBe('var-talsha-2');
        expect(result.matchedVariantIndex).toBe(1);
        expect(result.rawDtwScore).toBe(84.5);
        expect(result.penalties).toEqual({ direction: 4.2, range: 1.5, warp: 12.0, rawWarp: 15.8 });
        expect(prisma.userPracticeAttempt.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              feedbackJson: expect.stringContaining(`"feedbackTier":"${tier}"`),
            }),
          }),
        );
      },
    );

    it('forwards multi-variant contours from pitchDataJson.variants and verified TAAM_VARIANT DB siblings', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        id: 'ref-primary',
        taamId: 'seed-taam-revia',
        tonicF0: 196,
        pitchDataJson: JSON.stringify({
          variants: [
            { id: 'v-inline-1', tonicF0Hz: 196, points: [{ timestampMs: 0, f0Hz: 196, semitoneRel: 0, isVoiced: true }] },
          ],
        }),
      });
      prisma.referenceRecording.findMany = jest.fn().mockResolvedValue([
        {
          id: 'ref-variant-db',
          tonicF0: 205,
          recordingType: 'TAAM_VARIANT',
          pitchDataJson: JSON.stringify({
            tonicF0Hz: 205,
            points: [{ timestampMs: 0, f0Hz: 205, semitoneRel: 0.5, isVoiced: true }],
          }),
        },
      ]);
      mockedAxios.post.mockResolvedValueOnce({
        data: {
          dtwDistance: 0.31,
          accuracyScore: 95,
          rawDtwScore: 95,
          pitchAccuracy: 97,
          timingAccuracy: 100,
          isPassed: true,
          feedbackTier: 'excellent',
          matchedVariantId: 'ref-variant-db',
          matchedVariantIndex: 1,
          feedbackHebrew: 'מצוין!',
        },
      });
      prisma.user.update.mockResolvedValue({ id: 'user-1' });
      prisma.userPracticeAttempt.create.mockResolvedValue({ id: 'attempt-mv' });

      const result = await service.evaluateAttempt('user-1', 'ref-primary', {
        tonicF0Hz: 210,
        durationMs: 1200,
        points: [{ timestampMs: 0, f0Hz: 210, semitoneRel: 0, isVoiced: true }],
      });

      expect(prisma.referenceRecording.findMany).toHaveBeenCalledWith({
        where: {
          taamId: 'seed-taam-revia',
          isVerified: true,
          recordingType: 'TAAM_VARIANT',
          id: { not: 'ref-primary' },
        },
      });
      expect(mockedAxios.post).toHaveBeenCalledWith(
        'http://audio-engine.test:8000/api/v1/score-attempt',
        expect.objectContaining({
          tropeId: 'seed-taam-revia',
          referenceContours: [
            { id: 'v-inline-1', tonicF0Hz: 196, points: [{ timestampMs: 0, f0Hz: 196, semitoneRel: 0, isVoiced: true }] },
            { id: 'ref-variant-db', tonicF0Hz: 205, points: [{ timestampMs: 0, f0Hz: 205, semitoneRel: 0.5, isVoiced: true }] },
          ],
        }),
      );
      expect(result.matchedVariantId).toBe('ref-variant-db');
      expect(result.matchedVariantIndex).toBe(1);
    });

    it('keeps backward compatibility when optional scoring metadata is omitted by legacy mocks', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        id: 'ref-legacy',
        tonicF0: 220,
        pitchDataJson: [{ f0Hz: 220, semitoneRel: 0, isVoiced: true }],
      });
      mockedAxios.post.mockResolvedValueOnce({
        data: {
          dtwDistance: 0.5,
          accuracyScore: 85,
          pitchAccuracy: 87,
          timingAccuracy: 95,
          isPassed: true,
          feedbackHebrew: 'יפה מאוד!',
        },
      });
      prisma.user.update.mockResolvedValue({ id: 'user-1' });
      prisma.userPracticeAttempt.create.mockResolvedValue({ id: 'attempt-legacy' });

      const result = await service.evaluateAttempt('user-1', 'ref-legacy', {
        tonicF0Hz: 220,
        points: [],
      });

      expect('feedbackTier' in result).toBe(false);
      expect('primaryIssue' in result).toBe(false);
      expect('refinementHintHebrew' in result).toBe(false);
      expect(result.accuracyScore).toBe(85);
      expect(result.isPassed).toBe(true);
    });
  });

  describe('AudioController delegation', () => {
    it('throws BadRequestException when audioFile is missing and delegates valid uploads', async () => {
      const controller = new AudioController(service);
      await expect(
        controller.evaluateAttempt(undefined, { userId: 'u1', referenceRecordingId: 'r1' }),
      ).rejects.toThrow(BadRequestException);

      const spy = jest.spyOn(service, 'evaluateRecording').mockResolvedValueOnce({
        attemptId: 'att-1',
        accuracyScore: 88,
        pitchAccuracy: 90,
        timingAccuracy: 95,
        isPassed: true,
        feedbackHebrew: 'מעולה',
        xpEarned: 18,
        userContour: { points: [], tonicF0Hz: 200, durationMs: 1000 },
        feedbackTier: 'excellent',
      });

      const res = await controller.evaluateAttempt(validAudioFile, {
        userId: 'u1',
        referenceRecordingId: 'r1',
      });
      expect(spy).toHaveBeenCalledWith('u1', 'r1', validAudioFile);
      expect(res.feedbackTier).toBe('excellent');
    });

    it('forwards challengeMode=free_word and tropeId to Python score-attempt and controller', async () => {
      const controller = new AudioController(service);
      const spy = jest.spyOn(service, 'evaluateRecording').mockResolvedValueOnce({
        attemptId: 'att-fw',
        accuracyScore: 84,
        pitchAccuracy: 86,
        timingAccuracy: 90,
        isPassed: true,
        feedbackHebrew: 'מצוין!',
        xpEarned: 17,
        challengeMode: 'free_word',
        feedbackTier: 'excellent',
        userContour: { points: [], tonicF0Hz: 210, durationMs: 1100 },
      });

      const controllerRes = await controller.evaluateAttempt(validAudioFile, {
        userId: 'u1',
        tropeId: 'seed-taam-zaqef-qaton',
        challengeMode: 'free_word',
        customWordHebrew: 'אליאב',
      });

      expect(spy).toHaveBeenCalledWith('u1', undefined, validAudioFile, {
        challengeMode: 'free_word',
        tropeId: 'seed-taam-zaqef-qaton',
        customWordHebrew: 'אליאב',
      });
      expect(controllerRes.challengeMode).toBe('free_word');
      spy.mockRestore();

      mockedAxios.post
        .mockResolvedValueOnce({
          data: {
            tonicF0Hz: 210,
            durationMs: 1150,
            points: [{ timestampMs: 0, f0Hz: 210, semitoneRel: 0, isVoiced: true }],
          },
        })
        .mockResolvedValueOnce({
          data: {
            dtwDistance: 0.45,
            accuracyScore: 82,
            rawDtwScore: 86,
            pitchAccuracy: 88,
            timingAccuracy: 90,
            isPassed: true,
            feedbackTier: 'excellent',
            challengeMode: 'free_word',
            feedbackHebrew: 'מצוין!',
          },
        });

      const result = await service.evaluateRecording('u1', undefined, validAudioFile, {
        challengeMode: 'free_word',
        tropeId: 'seed-taam-zaqef-qaton',
        customWordHebrew: 'אליאב',
      });

      expect(mockedAxios.post).toHaveBeenNthCalledWith(
        2,
        'http://audio-engine.test:8000/api/v1/score-attempt',
        expect.objectContaining({
          tropeId: 'seed-taam-zaqef-qaton',
          challengeMode: 'free_word',
          wordHebrew: 'אליאב',
        }),
      );
      expect(result.challengeMode).toBe('free_word');
      expect(result.isPassed).toBe(true);
    });
  });

  describe('getReferenceAudio', () => {
    it('should throw NotFoundException when reference recording is missing', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue(null);

      await expect(service.getReferenceAudio('missing-id')).rejects.toThrow(
        new NotFoundException('קובץ הקלטת הייחוס לא נמצא'),
      );
    });

    it('should throw BadRequestException on invalid storage path traversal', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        storagePath: '../../etc/passwd',
      });

      await expect(service.getReferenceAudio('ref-traversal')).rejects.toThrow(
        new BadRequestException('נתיב הקלטת הייחוס אינו תקין'),
      );
    });

    it('caches resolved reference audio metadata and etag across repeated lookups', async () => {
      prisma.referenceRecording.findUnique.mockResolvedValue({
        storagePath: 'storage/reference-audio/maarich.ogg',
      });

      const first = await service.getReferenceAudio('taam-sound-maarich');
      const second = await service.getReferenceAudio('taam-sound-maarich');

      expect(prisma.referenceRecording.findUnique).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
      expect(first.etag).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/);
      expect(first.size).toBeGreaterThan(0);
    });

    it('sets Cache-Control, ETag, Accept-Ranges and supports 304 Not Modified in AudioController', async () => {
      const controller = new AudioController(service);
      jest.spyOn(service, 'getReferenceAudio').mockResolvedValue({
        filePath: '/tmp/maarich.mp3',
        fileName: 'maarich.mp3',
        contentType: 'audio/mpeg',
        size: 12345,
        mtimeMs: 1700000000000,
        etag: 'W/"3039-18bcfe56800"',
        cachedAt: Date.now(),
      });

      const createMockResponse = () => {
        const headers: Record<string, string> = {};
        const end = jest.fn();
        const status = jest.fn(() => ({ end }));
        const sendFile = jest.fn();
        return {
          headers,
          end,
          status,
          sendFile,
          setHeader: jest.fn((name: string, value: string) => {
            headers[name] = value;
          }),
        };
      };

      const missRes = createMockResponse();
      await controller.getReferenceRecording(
        'taam-sound-maarich',
        { headers: {} } as any,
        missRes as any,
      );

      expect(missRes.headers['Cache-Control']).toBe('public, max-age=86400, stale-while-revalidate=604800');
      expect(missRes.headers['ETag']).toBe('W/"3039-18bcfe56800"');
      expect(missRes.headers['Accept-Ranges']).toBe('bytes');
      expect(missRes.sendFile).toHaveBeenCalledWith('/tmp/maarich.mp3', {
        cacheControl: false,
        etag: false,
        acceptRanges: true,
        lastModified: true,
      });

      const hitRes = createMockResponse();
      await controller.getReferenceRecording(
        'taam-sound-maarich',
        { headers: { 'if-none-match': 'W/"3039-18bcfe56800"' } } as any,
        hitRes as any,
      );

      expect(hitRes.status).toHaveBeenCalledWith(304);
      expect(hitRes.end).toHaveBeenCalledTimes(1);
      expect(hitRes.sendFile).not.toHaveBeenCalled();
    });
  });
});
