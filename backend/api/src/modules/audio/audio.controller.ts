import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { AudioService } from './audio.service';
import { EvaluateAudioBodyDto } from './dto/evaluate-attempt.dto';

interface UploadedAudioFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Controller('audio')
export class AudioController {
  private readonly logger = new Logger(AudioController.name);

  constructor(private readonly audioService: AudioService) {}

  @Post('evaluate')
  @UseInterceptors(
    FileInterceptor('audioFile', {
      limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    }),
  )
  async evaluateAttempt(
    @UploadedFile() audioFile: UploadedAudioFile | undefined,
    @Body() body: EvaluateAudioBodyDto,
  ) {
    if (!audioFile) {
      throw new BadRequestException('חובה לצרף הקלטת קול');
    }

    if (body.challengeMode || body.tropeId || body.customWordHebrew) {
      return this.audioService.evaluateRecording(body.userId, body.referenceRecordingId, audioFile, {
        challengeMode: body.challengeMode,
        tropeId: body.tropeId,
        customWordHebrew: body.customWordHebrew,
      });
    }

    return this.audioService.evaluateRecording(body.userId, body.referenceRecordingId, audioFile);
  }

  @Get(['reference-recordings/:id/file', 'reference-recordings/:id/file.mp3'])
  async getReferenceRecording(
    @Param('id') id: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const audio = await this.audioService.getReferenceAudio(id);
    this.logger.log(`Serving reference audio ${id} (${audio.fileName}, ${audio.contentType})`);
    response.setHeader('Content-Type', audio.contentType);
    response.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    response.setHeader('ETag', audio.etag);
    response.setHeader('Accept-Ranges', 'bytes');
    const fallback = audio.fileName.replace(/[^\x20-\x7E]|["\\]/g, '_');
    const encoded = encodeURIComponent(audio.fileName).replace(/['()*]/g, (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    response.setHeader('Content-Disposition', `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`);

    if (request?.headers?.['if-none-match'] === audio.etag) {
      return response.status(304).end();
    }

    return response.sendFile(audio.filePath, {
      cacheControl: false,
      etag: false,
      acceptRanges: true,
      lastModified: true,
    });
  }
}
