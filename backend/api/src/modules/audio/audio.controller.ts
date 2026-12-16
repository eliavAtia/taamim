import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Response } from 'express';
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

    return this.audioService.evaluateRecording(body.userId, body.referenceRecordingId, audioFile);
  }

  @Get(['reference-recordings/:id/file', 'reference-recordings/:id/file.mp3'])
  async getReferenceRecording(
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    const audio = await this.audioService.getReferenceAudio(id);
    this.logger.log(`Serving reference audio ${id} (${audio.fileName}, ${audio.contentType})`);
    response.setHeader('Content-Type', audio.contentType);
    const fallback = audio.fileName.replace(/[^\x20-\x7E]|["\\]/g, '_');
    const encoded = encodeURIComponent(audio.fileName).replace(/['()*]/g, (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    response.setHeader('Content-Disposition', `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`);
    return response.sendFile(audio.filePath);
  }
}
