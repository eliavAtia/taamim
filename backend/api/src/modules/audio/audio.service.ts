import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { PrismaService } from '../../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import FormData = require('form-data');
import { AttemptEvaluationResponse, ChallengeMode } from '@taamim/shared-types';
import {
  buildScoringRequestPayload,
  extractAdditiveScoreMetadata,
  parsePitchData,
  SiblingReferenceRecord,
} from './dto/evaluate-attempt.dto';

export interface EvaluateRecordingOptions {
  challengeMode?: ChallengeMode;
  tropeId?: string;
  customWordHebrew?: string;
}

interface UploadedAudioFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface ResolvedReferenceAudio {
  filePath: string;
  fileName: string;
  contentType: string;
  size: number;
  mtimeMs: number;
  etag: string;
  cachedAt: number;
}

const REFERENCE_AUDIO_CACHE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class AudioService {
  private audioEngineUrl: string;
  private readonly referenceAudioCache = new Map<string, ResolvedReferenceAudio>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.audioEngineUrl = this.configService.get<string>('AUDIO_ENGINE_URL', 'http://localhost:8000');
  }

  clearReferenceAudioCache() {
    this.referenceAudioCache.clear();
  }

  async evaluateRecording(
    userId: string | undefined,
    referenceRecordingId: string | undefined,
    audioFile: UploadedAudioFile,
    options?: EvaluateRecordingOptions,
  ) {
    const isFreeWordWithTrope = options?.challengeMode === 'free_word' && Boolean(options?.tropeId);
    if (!userId || (!referenceRecordingId && !isFreeWordWithTrope)) {
      throw new BadRequestException('חסרים מזהה משתמש או מזהה הקלטת ייחוס');
    }

    const extensionByMimeType: Record<string, string> = {
      'audio/mp4': '.m4a',
      'audio/m4a': '.m4a',
      'audio/x-m4a': '.m4a',
      'audio/aac': '.aac',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/webm': '.webm',
      'audio/ogg': '.ogg',
    };
    const extension = extensionByMimeType[audioFile.mimetype];

    if (!extension || !audioFile.buffer?.length || audioFile.size <= 0) {
      throw new BadRequestException('פורמט ההקלטה אינו נתמך או שהקובץ ריק');
    }

    const form = new FormData();
    form.append('file', audioFile.buffer, {
      filename: `user-attempt${extension}`,
      contentType: audioFile.mimetype,
      knownLength: audioFile.size,
    });

    let userPitchData: any;
    try {
      const extraction = await axios.post(
        `${this.audioEngineUrl}/api/v1/extract-pitch`,
        form,
        {
          headers: form.getHeaders(),
          maxBodyLength: 8 * 1024 * 1024,
          timeout: 30_000,
        },
      );
      userPitchData = extraction.data;
    } catch (error: any) {
      const detail = error.response?.data?.detail || error.message;
      throw new BadRequestException(`לא ניתן היה לעבד את ההקלטה: ${detail}`);
    }

    return this.evaluateAttempt(userId, referenceRecordingId ?? '', userPitchData, options);
  }

  async getReferenceAudio(referenceRecordingId: string): Promise<ResolvedReferenceAudio> {
    const cached = this.referenceAudioCache.get(referenceRecordingId);
    if (
      cached &&
      Date.now() - cached.cachedAt < REFERENCE_AUDIO_CACHE_TTL_MS &&
      existsSync(cached.filePath)
    ) {
      return cached;
    }

    const reference = await this.prisma.referenceRecording.findUnique({
      where: { id: referenceRecordingId },
      select: { storagePath: true },
    });

    if (!reference?.storagePath) {
      throw new NotFoundException('קובץ הקלטת הייחוס לא נמצא');
    }

    const cwdStorage = path.resolve(process.cwd(), 'storage');
    const apiRoot = existsSync(cwdStorage)
      ? process.cwd()
      : path.resolve(__dirname, '../../..');
    const storageRoot = path.resolve(apiRoot, 'storage');
    const filePath = path.resolve(apiRoot, reference.storagePath);
    const relativePath = path.relative(storageRoot, filePath);

    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new BadRequestException('נתיב הקלטת הייחוס אינו תקין');
    }

    try {
      await access(filePath);
    } catch {
      throw new NotFoundException('קובץ הקלטת הייחוס לא נמצא');
    }

    // Prefer universal .mp3 (then .m4a) over .ogg for native iOS AVPlayer compatibility
    let resolvedPath = filePath;
    if (/\.ogg$/i.test(filePath)) {
      const mp3Sibling = filePath.replace(/\.ogg$/i, '.mp3');
      const m4aSibling = filePath.replace(/\.ogg$/i, '.m4a');
      if (existsSync(mp3Sibling)) {
        resolvedPath = mp3Sibling;
      } else if (existsSync(m4aSibling)) {
        resolvedPath = m4aSibling;
      }
    }

    const extension = path.extname(resolvedPath).toLowerCase();
    const contentTypes: Record<string, string> = {
      '.ogg': 'audio/ogg',
      '.wav': 'audio/wav',
      '.m4a': 'audio/mp4',
      '.mp3': 'audio/mpeg',
    };

    const fileStat = await stat(resolvedPath);
    const etag = `W/"${fileStat.size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}"`;
    const resolved: ResolvedReferenceAudio = {
      filePath: resolvedPath,
      fileName: path.basename(resolvedPath),
      contentType: contentTypes[extension] ?? 'application/octet-stream',
      size: fileStat.size,
      mtimeMs: fileStat.mtimeMs,
      etag,
      cachedAt: Date.now(),
    };

    this.referenceAudioCache.set(referenceRecordingId, resolved);
    return resolved;
  }

  /**
   * Authoritative scoring: Compares user recording against pre-computed Cantor pitch data using DTW
   */
  async evaluateAttempt(
    userId: string,
    referenceRecordingId: string,
    userPitchData: any,
    options?: EvaluateRecordingOptions,
  ): Promise<AttemptEvaluationResponse> {
    const isFreeWord = options?.challengeMode === 'free_word';
    let reference: any = referenceRecordingId
      ? await this.prisma.referenceRecording.findUnique({
          where: { id: referenceRecordingId },
          include: { taam: true, cantor: true },
        })
      : null;

    if (!reference && isFreeWord && options?.tropeId && typeof (this.prisma as any)?.taam?.findUnique === 'function') {
      const taamRecord = await (this.prisma as any).taam.findUnique({
        where: { id: options.tropeId },
        include: { taamSound: true },
      });
      if (taamRecord?.taamSound) {
        reference = {
          ...taamRecord.taamSound,
          taamId: taamRecord.id,
          taam: taamRecord,
        };
      }
    }

    if (!reference && !(isFreeWord && options?.tropeId)) {
      throw new NotFoundException('הקלטת החזן לא נמצאה');
    }

    // Call Python FastAPI DSP engine
    try {
      const resolvedTropeId = reference?.taamId ?? options?.tropeId;
      let scoringPayload: Record<string, any>;

      if (reference) {
        const referenceContour = parsePitchData(reference.pitchDataJson);
        let siblingVariants: SiblingReferenceRecord[] = [];
        if (resolvedTropeId && typeof (this.prisma.referenceRecording as any)?.findMany === 'function') {
          siblingVariants = await (this.prisma.referenceRecording as any).findMany({
            where: {
              taamId: resolvedTropeId,
              isVerified: true,
              recordingType: 'TAAM_VARIANT',
              id: { not: reference.id },
            },
          });
        }

        scoringPayload = buildScoringRequestPayload(
          userPitchData,
          referenceContour,
          reference.id,
          reference.tonicF0,
          siblingVariants,
          resolvedTropeId,
          options?.challengeMode,
        );
      } else {
        scoringPayload = {
          userContour: userPitchData,
          tropeId: resolvedTropeId,
          challengeMode: options?.challengeMode ?? 'free_word',
          ...(options?.customWordHebrew ? { wordHebrew: options.customWordHebrew } : {}),
        };
      }

      const response = await axios.post(`${this.audioEngineUrl}/api/v1/score-attempt`, scoringPayload);

      const {
        dtwDistance,
        accuracyScore,
        pitchAccuracy,
        timingAccuracy,
        isPassed,
        feedbackHebrew,
      } = response.data;
      const additiveMetadata = extractAdditiveScoreMetadata(response.data);
      if (options?.challengeMode && !additiveMetadata.challengeMode) {
        additiveMetadata.challengeMode = options.challengeMode;
      }

      const xpEarned = isPassed ? Math.round(accuracyScore / 5) : 5;

      // Update user XP if user exists
      try {
        await this.prisma.user.update({
          where: { id: userId },
          data: {
            totalXp: { increment: xpEarned },
            lastActiveDate: new Date(),
          },
        });
      } catch {
        // Non-fatal if user is a guest or temporary session
      }

      // Save user attempt in DB when backed by a persisted reference recording
      let attemptId = `free-word-${Date.now()}`;
      if (reference?.id) {
        const attempt = await this.prisma.userPracticeAttempt.create({
          data: {
            userId,
            referenceRecordingId: reference.id,
            userTonicF0: userPitchData.tonicF0Hz || 0,
            dtwDistance,
            accuracyScore,
            pitchAccuracy,
            timingAccuracy,
            isPassed,
            feedbackJson: JSON.stringify({ feedbackHebrew, ...additiveMetadata }),
            xpEarned,
          },
        });
        attemptId = attempt.id;
      }

      return {
        attemptId,
        accuracyScore,
        pitchAccuracy,
        timingAccuracy,
        isPassed,
        feedbackHebrew,
        xpEarned,
        userContour: {
          points: userPitchData.points || [],
          tonicF0Hz: userPitchData.tonicF0Hz || 0,
          durationMs: userPitchData.durationMs || 0,
        },
        ...additiveMetadata,
      };
    } catch (error: any) {
      throw new BadRequestException(`שגיאה בתקשורת עם מנוע ה-DSP של האודיו: ${error.message}`);
    }
  }
}
