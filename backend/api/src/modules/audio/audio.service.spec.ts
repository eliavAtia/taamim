import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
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
  });
});
