import { Module } from '@nestjs/common';
import { BoundedMemoryCacheService } from '../common/bounded-memory-cache.service';
import { PresetsController, TemplatesController } from './templates.controller';

@Module({
  controllers: [TemplatesController, PresetsController],
  providers: [BoundedMemoryCacheService],
})
export class TemplatesModule {}
