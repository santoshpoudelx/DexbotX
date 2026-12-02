import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from './redis.service';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** Fixed-window counter in cache Redis (`UP_REDIS_URL`). Fails open if Redis is temporarily unavailable. */
@Injectable()
export class RateLimiter {
  private readonly logger = new Logger(RateLimiter.name);

  constructor(private readonly redis: RedisService) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const redisKey = `ratelimit:${key}`;
    const client = this.redis.cache ?? this.redis.client;
    try {
      const res = await client.multi().incr(redisKey).ttl(redisKey).exec();
      const count = Number(res?.[0]?.[1] ?? 0);
      let ttl = Number(res?.[1]?.[1] ?? -1);
      if (ttl < 0) {
        // First hit, or a key that lost its expiry: (re)set it so counters can never get stuck.
        await client.expire(redisKey, windowSeconds);
        ttl = windowSeconds;
      }
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: Math.max(1, ttl),
      };
    } catch (err) {
      this.logger.warn(`RateLimiter Redis failure for ${key}; failing open: ${err instanceof Error ? err.message : String(err)}`);
      return {
        allowed: true,
        remaining: limit,
        retryAfterSeconds: windowSeconds,
      };
    }
  }
}
