import { Controller, Get, Header } from '@nestjs/common';
import { BoundedMemoryCacheService } from '../common/bounded-memory-cache.service';
import { Public } from '../common/decorators';
import { PRESETS } from '../shared/presets';

@Controller('templates')
export class TemplatesController {
  constructor(private readonly cache: BoundedMemoryCacheService) {}

  /** Ready-made templates. Identical for everyone, so browsers and the CDN may cache it. */
  @Public()
  @Get('presets')
  @Header('Cache-Control', 'public, max-age=86400, immutable')
  presets() {
    return cachedPresets(this.cache);
  }
}

@Controller()
export class PresetsController {
  constructor(private readonly cache: BoundedMemoryCacheService) {}

  @Public()
  @Get('presets')
  @Header('Cache-Control', 'public, max-age=86400, immutable')
  presets() {
    return cachedPresets(this.cache);
  }
}

function cachedPresets(cache: BoundedMemoryCacheService) {
  const cached = cache.get<{ presets: typeof PRESETS }>('public-presets');
  if (cached) return cached;
  const response = { presets: PRESETS };
  cache.set('public-presets', response, 86_400_000);
  return response;
}
