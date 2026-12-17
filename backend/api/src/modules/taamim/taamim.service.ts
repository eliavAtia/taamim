import { Injectable, NotFoundException } from '@nestjs/common';
import { FreeWordChallengeTrope } from '@taamim/shared-types';
import { PrismaService } from '../../prisma/prisma.service';

const ALL_TAAMIM_CACHE_TTL_MS = 60 * 1000;
const SHORT_TROPE_NAMES = new Set(['מאריך', 'טרחא', 'תרחא', 'זקף קטון', 'זקף קטן', 'פסק', 'פסיק', 'יתיב']);

@Injectable()
export class TaamimService {
  private allTaamimCache: { data: any[]; expiresAt: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  clearCache() {
    this.allTaamimCache = null;
  }

  /**
   * Retrieves all Moroccan cantillation marks with Unicode NFC normalized strings
   */
  async getAllTaamim() {
    if (this.allTaamimCache && Date.now() < this.allTaamimCache.expiresAt) {
      return this.allTaamimCache.data;
    }

    const taamim = await this.prisma.taam.findMany({
      where: { isActive: true },
      orderBy: { orderIndex: 'asc' },
      include: {
        taamSound: {
          include: { cantor: true },
        },
        recordings: {
          where: { recordingType: 'TAAM_SAMPLE' },
          include: {
            cantor: true,
          },
        },
      },
    });

    const mapped = taamim.map(({ recordings, ...taam }) => ({
      ...taam,
      taamSamples: recordings,
    }));

    this.allTaamimCache = {
      data: mapped,
      expiresAt: Date.now() + ALL_TAAMIM_CACHE_TTL_MS,
    };

    return mapped;
  }

  /**
   * Retrieves a specific Taam by ID along with reference recordings and pitch data
   */
  async getTaamById(id: string) {
    const taam = await this.prisma.taam.findUnique({
      where: { id },
      include: {
        taamSound: {
          include: { cantor: true },
        },
        recordings: {
          where: { recordingType: 'TAAM_SAMPLE' },
          include: {
            cantor: true,
          },
        },
      },
    });

    if (!taam) {
      throw new NotFoundException(`טעם עם מזהה ${id} לא נמצא`);
    }

    const { recordings, ...taamData } = taam;
    return {
      ...taamData,
      taamSamples: recordings,
    };
  }

  /**
   * Lists scorable tropes configured for the Free-Word Chant Challenge with syllable guidance.
   */
  async getFreeWordChallengeTropes(): Promise<FreeWordChallengeTrope[]> {
    const allTaamim = await this.getAllTaamim();
    const variantCounts = new Map<string, number>();

    const refRepo = (this.prisma as any).referenceRecording;
    if (refRepo && typeof refRepo.findMany === 'function') {
      const verifiedVariants = await refRepo.findMany({
        where: { isVerified: true, recordingType: 'TAAM_VARIANT' },
        select: { taamId: true },
      });
      for (const row of verifiedVariants ?? []) {
        if (row?.taamId) {
          variantCounts.set(row.taamId, (variantCounts.get(row.taamId) ?? 0) + 1);
        }
      }
    }

    return allTaamim
      .filter((taam) => Boolean(taam.taamSound?.id) || (variantCounts.get(taam.id) ?? 0) > 0)
      .map((taam) => {
        const normalizedName = String(taam.nameHebrew || '').normalize('NFC').trim();
        const isShort = SHORT_TROPE_NAMES.has(normalizedName);
        const hasInlineVariants =
          typeof taam.taamSound?.pitchDataJson === 'string' &&
          taam.taamSound.pitchDataJson.includes('"variants"');
        const hasMultiVariantReference =
          (variantCounts.get(taam.id) ?? 0) > 0 ||
          hasInlineVariants ||
          (taam.taamSamples?.length ?? 0) > 1;

        return {
          tropeId: taam.id,
          nameHebrew: normalizedName,
          nameEnglish: taam.nameEnglish ?? taam.id,
          symbolSlug: String(taam.id).replace(/^seed-taam-/, ''),
          referenceRecordingId: taam.taamSound?.id ?? null,
          reminderAudioUrl: taam.taamSound?.audioUrl ?? null,
          durationMs: taam.taamSound?.durationMs ?? null,
          recommendedSyllables: '2–4 הברות',
          syllableHintHebrew: isShort
            ? 'טעם קצר: מומלץ לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת.'
            : 'בחר מילה בת 2–4 הברות (כמו שמך הפרטי) וסיים את הסלסול על ההברה המרכזית.',
          hasMultiVariantReference,
          isShortTrope: isShort,
        };
      });
  }
}
