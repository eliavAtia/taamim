import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  UnauthorizedException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { PrismaService } from '../../prisma/prisma.service';
import * as bcrypt from 'bcryptjs';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'JWT_SECRET') return 'test-jwt-secret-key-for-unit-tests';
      return null;
    }),
  };

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('register', () => {
    it('should successfully register a new user with hashed password and return accessToken', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const createdUser = {
        id: 'new-user-123',
        email: 'cantor@example.com',
        username: 'cantor_morocco',
        displayName: 'דוד החזן',
        passwordHash: 'hashed_password',
        totalXp: 0,
        hearts: 5,
        streakCount: 1,
        createdAt: new Date(),
      };

      prisma.user.create.mockResolvedValue(createdUser);

      const result = await service.register({
        email: 'Cantor@Example.Com ',
        password: 'SecurePassword123!',
        displayName: 'דוד החזן',
        username: 'cantor_morocco',
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'cantor@example.com' },
      });
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'cantor@example.com',
            displayName: 'דוד החזן',
            username: 'cantor_morocco',
            totalXp: 0,
            hearts: 5,
            streakCount: 1,
          }),
        }),
      );
      expect(result.accessToken).toBeDefined();
      expect(typeof result.accessToken).toBe('string');
      expect(result.user.streak).toBe(1);
      expect(result.user.email).toBe('cantor@example.com');
    });

    it('should throw ConflictException if email is already registered', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'existing-id',
        email: 'cantor@example.com',
      });

      await expect(
        service.register({
          email: 'cantor@example.com',
          password: 'Password123',
          displayName: 'דוד',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw InternalServerErrorException if database creation fails', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockRejectedValue(new Error('DB Connection dropped'));

      await expect(
        service.register({
          email: 'cantor@example.com',
          password: 'Password123',
          displayName: 'דוד',
        }),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('login', () => {
    it('should successfully log in with valid credentials and return accessToken', async () => {
      const plainPassword = 'CorrectPassword123!';
      const hashedPassword = await bcrypt.hash(plainPassword, 10);

      const existingUser = {
        id: 'user-auth-1',
        email: 'test@taamim.com',
        username: 'moroccan_student',
        displayName: 'יוסף',
        passwordHash: hashedPassword,
        totalXp: 120,
        hearts: 4,
        streakCount: 3,
        createdAt: new Date(),
      };

      prisma.user.findUnique.mockResolvedValue(existingUser);

      const result = await service.login({
        email: ' Test@taamim.com ',
        password: plainPassword,
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'test@taamim.com' },
      });
      expect(result.accessToken).toBeDefined();
      expect(result.user.id).toBe('user-auth-1');
      expect(result.user.streak).toBe(3);
    });

    it('should throw UnauthorizedException when user email does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'nonexistent@taamim.com',
          password: 'anyPassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when password is incorrect', async () => {
      const correctHash = await bcrypt.hash('realPassword123', 10);

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-auth-1',
        email: 'test@taamim.com',
        passwordHash: correctHash,
      });

      await expect(
        service.login({
          email: 'test@taamim.com',
          password: 'wrongPassword456',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Token generation & structure', () => {
    it('should generate a valid 3-part JWT containing userId and email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-jwt-check',
        email: 'token@taamim.com',
        username: 'tokencheck',
        displayName: 'טוקן',
        totalXp: 0,
        hearts: 5,
        streakCount: 1,
        createdAt: new Date(),
      });

      const result = await service.register({
        email: 'token@taamim.com',
        password: 'PassWord123!',
        displayName: 'טוקן',
      });

      const parts = result.accessToken.split('.');
      expect(parts.length).toBe(3);

      const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
      expect(payload.sub).toBe('user-jwt-check');
      expect(payload.email).toBe('token@taamim.com');
    });
  });
});
