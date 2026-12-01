import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import * as path from 'node:path';
import { PrismaModule } from './prisma/prisma.module';
import { TaamimModule } from './modules/taamim/taamim.module';
import { GamificationModule } from './modules/gamification/gamification.module';
import { AudioModule } from './modules/audio/audio.module';
import { AuthModule } from './modules/auth/auth.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(__dirname, '../.env'),
        path.resolve(process.cwd(), '.env'),
      ],
    }),
    PrismaModule,
    TaamimModule,
    GamificationModule,
    AudioModule,
    AuthModule,
  ],
})
export class AppModule {}
