import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GamificationService } from './gamification.service';
import { PrismaService } from '../../prisma/prisma.service';

jest.mock('ioredis', () => {
  const MockRedis = jest.fn().mockImplementation(() => ({
    zincrby: jest.fn().mockResolvedValue('10'),
    zrevrange: jest.fn().mockResolvedValue(['user-1', '150', 'user-2', '100']),
  }));
  return {
    __esModule: true,
    default: MockRedis,
    Redis: MockRedis,
  };
});

describe('GamificationService', () => {
  let service: GamificationService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      lesson: {
        findUnique: jest.fn(),
      },
      userProgress: {
        upsert: jest.fn(),
        findMany: jest.fn(),
      },
      $transaction: jest.fn((callback) => callback(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GamificationService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: any) => {
              if (key === 'REDIS_HOST') return 'localhost';
              if (key === 'REDIS_PORT') return 6379;
              return defaultValue;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<GamificationService>(GamificationService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('addXp & Streak Management', () => {
    it('should throw BadRequestException if user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.addXp('non-existent-user', 50)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should set streak to 1 for first-time active user (no lastActiveDate)', async () => {
      const mockUser = {
        id: 'user-1',
        streakCount: 0,
        longestStreak: 0,
        lastActiveDate: null,
        leagueTier: 'BRONZE',
      };

      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockImplementation(({ data }) => Promise.resolve({ ...mockUser, ...data }));

      const result = await service.addXp('user-1', 25);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            totalXp: { increment: 25 },
            streakCount: 1,
            longestStreak: 1,
          }),
        }),
      );
      expect(result.streakCount).toBe(1);
    });

    it('should increment streak when user practices on consecutive day (diffDays === 1)', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      const mockUser = {
        id: 'user-1',
        streakCount: 4,
        longestStreak: 5,
        lastActiveDate: yesterday,
        leagueTier: 'SILVER',
      };

      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockImplementation(({ data }) => Promise.resolve({ ...mockUser, ...data }));

      await service.addXp('user-1', 30);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            streakCount: 5,
            longestStreak: 5,
          }),
        }),
      );
    });

    it('should update longestStreak when new streak exceeds previous record', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      const mockUser = {
        id: 'user-1',
        streakCount: 5,
        longestStreak: 5,
        lastActiveDate: yesterday,
        leagueTier: 'GOLD',
      };

      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockImplementation(({ data }) => Promise.resolve({ ...mockUser, ...data }));

      await service.addXp('user-1', 30);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            streakCount: 6,
            longestStreak: 6,
          }),
        }),
      );
    });

    it('should reset streak to 1 when user skips more than one day (diffDays > 1)', async () => {
      const threeDaysAgo = new Date();
      threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

      const mockUser = {
        id: 'user-1',
        streakCount: 10,
        longestStreak: 10,
        lastActiveDate: threeDaysAgo,
        leagueTier: 'GOLD',
      };

      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockImplementation(({ data }) => Promise.resolve({ ...mockUser, ...data }));

      await service.addXp('user-1', 50);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            streakCount: 1,
            longestStreak: 10, // record preserved
          }),
        }),
      );
    });

    it('should maintain streak when user practices multiple times on the same day (diffDays === 0)', async () => {
      const earlierToday = new Date();
      earlierToday.setHours(0, 0, 1, 0);

      const mockUser = {
        id: 'user-1',
        streakCount: 7,
        longestStreak: 7,
        lastActiveDate: earlierToday,
        leagueTier: 'PLATINUM',
      };

      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockImplementation(({ data }) => Promise.resolve({ ...mockUser, ...data }));

      await service.addXp('user-1', 15);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            streakCount: 7,
          }),
        }),
      );
    });
  });

  describe('deductHeart', () => {
    it('should throw BadRequestException if user is not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.deductHeart('unknown-user')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when user has 0 hearts', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        hearts: 0,
      });

      await expect(service.deductHeart('user-1')).rejects.toThrow(
        'אזלו הלבבות! יש להמתין למילוי או לתרגל במצב חיזוק',
      );
    });

    it('should decrement hearts by 1 when user has available hearts', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        hearts: 5,
      });
      prisma.user.update.mockResolvedValue({
        id: 'user-1',
        hearts: 4,
      });

      const result = await service.deductHeart('user-1');

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { hearts: { decrement: 1 } },
      });
      expect(result.hearts).toBe(4);
    });
  });

  describe('getLeaderboard', () => {
    it('should parse Redis ZSET results into ranked leaderboard entries', async () => {
      const leaderboard = await service.getLeaderboard('BRONZE', 10);

      expect(leaderboard).toEqual([
        { userId: 'user-1', weeklyXp: 150, rank: 1 },
        { userId: 'user-2', weeklyXp: 100, rank: 2 },
      ]);
    });

    it('should return empty array if Redis throws an error', async () => {
      const redisClient = (service as any).redisClient;
      jest.spyOn(redisClient, 'zrevrange').mockRejectedValueOnce(new Error('Redis unavailable'));

      const leaderboard = await service.getLeaderboard('BRONZE', 10);

      expect(leaderboard).toEqual([]);
    });
  });

  describe('completeLesson & getUserProgress', () => {
    it('should award XP/streak and upsert UserProgress when lesson exists in DB', async () => {
      const mockUser = {
        id: 'user-1',
        streakCount: 2,
        longestStreak: 2,
        lastActiveDate: new Date(),
        leagueTier: 'BRONZE',
        totalXp: 120,
      };
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockResolvedValue({ ...mockUser, totalXp: 140 });
      prisma.lesson.findUnique.mockResolvedValue({ id: 'seed-lesson-u1-l1' });
      prisma.userProgress.upsert.mockResolvedValue({
        userId: 'user-1',
        lessonId: 'seed-lesson-u1-l1',
        status: 'COMPLETED',
        stars: 3,
      });

      const result = await service.completeLesson('user-1', 'seed-lesson-u1-l1', 20, 95);

      expect(prisma.userProgress.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId_lessonId: { userId: 'user-1', lessonId: 'seed-lesson-u1-l1' },
          },
          create: expect.objectContaining({
            status: 'COMPLETED',
            stars: 3,
            highScore: 95,
          }),
        }),
      );
      expect(result.xpEarned).toBe(20);
      expect(result.progress).toBeDefined();
    });

    it('should still award XP/streak cleanly when lesson ID is not seeded in DB', async () => {
      const mockUser = {
        id: 'user-1',
        streakCount: 1,
        longestStreak: 1,
        lastActiveDate: new Date(),
        leagueTier: 'BRONZE',
        totalXp: 50,
      };
      prisma.user.findUnique.mockResolvedValue(mockUser);
      prisma.user.update.mockResolvedValue({ ...mockUser, totalXp: 70 });
      prisma.lesson.findUnique.mockResolvedValue(null);

      const result = await service.completeLesson('user-1', 'custom-lesson-u2-l1', 20);

      expect(prisma.userProgress.upsert).not.toHaveBeenCalled();
      expect(result.user.totalXp).toBe(70);
      expect(result.progress).toBeNull();
    });

    it('should fetch user progress records ordered by updatedAt desc', async () => {
      const records = [{ id: 'prog-1', lessonId: 'seed-lesson-u1-l1', status: 'COMPLETED' }];
      prisma.userProgress.findMany.mockResolvedValue(records);

      const result = await service.getUserProgress('user-1');

      expect(prisma.userProgress.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: { updatedAt: 'desc' },
      });
      expect(result).toEqual(records);
    });
  });
});
