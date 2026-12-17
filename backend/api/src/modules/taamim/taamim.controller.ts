import { Controller, Get, Header, Param, Res, NotFoundException } from '@nestjs/common';
import { TaamimService } from './taamim.service';
import type { Response } from 'express';
import * as path from 'node:path';
import { existsSync } from 'node:fs';

@Controller('taamim')
export class TaamimController {
  constructor(private readonly taamimService: TaamimService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  async getAllTaamim() {
    return this.taamimService.getAllTaamim();
  }

  @Get('free-word-challenge')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  async getFreeWordChallengeTropes() {
    return this.taamimService.getFreeWordChallengeTropes();
  }

  @Get('images/:type/:filename')
  serveImage(
    @Param('type') type: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    const folderName =
      type === 'symbol' ? '2_symbols_vector_HD' : '1_words_vector_HD';
    const filePath = path.resolve(
      process.cwd(),
      'storage',
      'taam-images',
      folderName,
      filename,
    );

    if (!existsSync(filePath)) {
      throw new NotFoundException('תמונת הטעם לא נמצאה');
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(filePath);
  }

  @Get(':id')
  async getTaamById(@Param('id') id: string) {
    return this.taamimService.getTaamById(id);
  }
}

