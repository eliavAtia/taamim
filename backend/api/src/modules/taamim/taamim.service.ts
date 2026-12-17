import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const ALL_TAAMIM_CACHE_TTL_MS = 60 * 1000;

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
}
