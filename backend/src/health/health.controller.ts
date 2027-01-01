import { Controller, Get, Head, Injectable, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators';

@Injectable()
@Controller('dexbotx')
@SkipThrottle()
export class HealthController {
  @Public()
  @Get('health')
  getStatus(@Res({ passthrough: true }) res: Response): { status: string; checkedAt: string } {
    return this.respond(res);
  }

  @Public()
  @Head('health')
  headStatus(@Res({ passthrough: true }) res: Response): { status: string; checkedAt: string } {
    return this.respond(res);
  }

  private respond(res: Response): { status: string; checkedAt: string } {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex');
    return { status: 'ok', checkedAt: new Date().toISOString() };
  }
}
