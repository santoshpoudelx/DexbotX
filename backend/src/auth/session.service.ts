import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { SessionData } from '../common/types';
import { APP_CONFIG, AppConfig } from '../core/config';
import type { DiscordTokenResponse, DiscordUser } from '../discord/discord-rest.service';
import { RedisService } from '../redis/redis.service';
import { decrypt, encrypt, randomToken, sha256Hex } from '../shared/crypto';

export const SESSION_REVOKED_CHANNEL = 'dexbotx:sessions:revoked';
const SESSION_L1_TTL_MS = 15_000;
const SESSION_L1_MAX_ENTRIES = 5_000;
const SESSION_CACHE_TTL_SECONDS = 60;

/**
 * Server-side sessions in Redis. The browser only holds an opaque random id in an httpOnly cookie;
 * the Discord access token never leaves the server and is encrypted at rest. Redis keys use a hash of
 * the id, so a Redis dump cannot be replayed as a cookie.
 * Uses a short-lived L1 + UP_REDIS_URL read-through cache invalidated on logout/revocation.
 */
@Injectable()
export class SessionService implements OnModuleInit {
  private readonly logger = new Logger(SessionService.name);
  private readonly l1 = new Map<string, { value: SessionData; expires: number }>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (typeof this.redis.subscribe !== 'function') return;
    try {
      await this.redis.subscribe(SESSION_REVOKED_CHANNEL, (_channel, userId) => {
        for (const [sidHash, entry] of this.l1.entries()) {
          if (entry.value.userId === userId) this.l1.delete(sidHash);
        }
      });
    } catch (err) {
      this.logger.warn(`SessionService revocation subscription failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private key(sid: string): string {
    return `sess:${sha256Hex(sid)}`;
  }

  private authCacheKey(sidHash: string): string {
    return `auth:session:${sidHash}`;
  }

  private userIndexKey(userId: string): string {
    return `usess:${userId}`;
  }

  private setL1(sidHash: string, value: SessionData): void {
    if (this.l1.size >= SESSION_L1_MAX_ENTRIES) {
      const oldest = this.l1.keys().next().value;
      if (oldest) this.l1.delete(oldest);
    }
    const maxExpiry = Math.min(Date.now() + SESSION_L1_TTL_MS, value.expiresAt);
    if (maxExpiry > Date.now()) {
      this.l1.set(sidHash, { value, expires: maxExpiry });
    }
  }

  async create(user: DiscordUser, token: DiscordTokenResponse): Promise<{ sid: string; ttlSeconds: number }> {
    const ttlSeconds = Math.max(60, Math.min(this.config.sessionTtlSeconds, token.expires_in - 60));
    const now = Date.now();
    const data: SessionData = {
      userId: user.id,
      username: user.username,
      globalName: user.global_name,
      avatarHash: user.avatar,
      accessTokenEnc: encrypt(token.access_token, this.config.sessionKey),
      createdAt: now,
      expiresAt: now + ttlSeconds * 1000,
    };
    const sid = randomToken(32);
    const sidHash = sha256Hex(sid);
    const serialized = JSON.stringify(data);
    await this.redis.client.set(`sess:${sidHash}`, serialized, 'EX', ttlSeconds);
    await this.redis.client.sadd(this.userIndexKey(user.id), sidHash);
    await this.redis.client.expire(this.userIndexKey(user.id), this.config.sessionTtlSeconds);
    if (this.redis.cacheClient) {
      await this.redis.cacheSet?.(this.authCacheKey(sidHash), serialized, Math.min(SESSION_CACHE_TTL_SECONDS, ttlSeconds));
    }
    this.setL1(sidHash, data);
    return { sid, ttlSeconds };
  }

  async get(sid: string): Promise<SessionData | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(sid)) return null;
    const sidHash = sha256Hex(sid);
    const now = Date.now();
    const l1Hit = this.l1.get(sidHash);
    if (l1Hit && l1Hit.expires > now) {
      return l1Hit.value;
    }

    if (this.redis.cacheClient) {
      const cached = await this.redis.cacheGet?.(this.authCacheKey(sidHash));
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as SessionData;
          if (parsed.expiresAt > now) {
            this.setL1(sidHash, parsed);
            return parsed;
          }
        } catch {
          // fall through to primary Redis
        }
      }
    }

    const raw = await this.redis.client.get(`sess:${sidHash}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SessionData;
      if (parsed.expiresAt <= now) return null;
      this.setL1(sidHash, parsed);
      if (this.redis.cacheClient) {
        const remainingSeconds = Math.max(1, Math.min(SESSION_CACHE_TTL_SECONDS, Math.floor((parsed.expiresAt - now) / 1000)));
        void this.redis.cacheSet?.(this.authCacheKey(sidHash), raw, remainingSeconds);
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async destroy(sid: string): Promise<void> {
    const sidHash = sha256Hex(sid);
    const session = await this.get(sid);
    this.l1.delete(sidHash);
    await this.redis.client.del(this.key(sid));
    if (this.redis.cacheClient) {
      await this.redis.cacheDel?.(this.authCacheKey(sidHash));
    }
    if (session) {
      await this.redis.client.srem(this.userIndexKey(session.userId), sidHash);
      await this.redis.client.publish(SESSION_REVOKED_CHANNEL, session.userId);
    }
  }

  async destroyAllForUser(userId: string): Promise<number> {
    const hashes = await this.redis.client.smembers(this.userIndexKey(userId)).catch(() => [] as string[]);
    const script = [
      "local hashes = redis.call('SMEMBERS', KEYS[1])",
      'local deleted = 0',
      'for _, hash in ipairs(hashes) do',
      "  deleted = deleted + redis.call('DEL', 'sess:' .. hash)",
      'end',
      "redis.call('DEL', KEYS[1])",
      'return deleted',
    ].join('\n');
    const deleted = Number(await this.redis.client.eval(script, 1, this.userIndexKey(userId)));
    for (const [sidHash, entry] of this.l1.entries()) {
      if (entry.value.userId === userId) this.l1.delete(sidHash);
    }
    if (this.redis.cacheClient && hashes.length) {
      await this.redis.cacheDel?.(...hashes.map((hash) => this.authCacheKey(hash)));
    }
    await this.redis.client.publish(SESSION_REVOKED_CHANNEL, userId);
    return deleted;
  }

  async findActiveForUser(userId: string): Promise<SessionData | null> {
    const indexKey = this.userIndexKey(userId);
    const hashes = await this.redis.client.smembers(indexKey);
    if (hashes.length === 0) return null;

    const values = await this.redis.client.mget(...hashes.map((hash) => `sess:${hash}`));
    const staleHashes: string[] = [];
    let activeSession: SessionData | null = null;
    const now = Date.now();

    values.forEach((raw, index) => {
      if (!raw) {
        staleHashes.push(hashes[index]);
        return;
      }
      try {
        const session = JSON.parse(raw) as SessionData;
        if (session.userId !== userId || !Number.isFinite(session.expiresAt) || session.expiresAt <= now) {
          staleHashes.push(hashes[index]);
        } else if (!activeSession) {
          activeSession = session;
        }
      } catch {
        staleHashes.push(hashes[index]);
      }
    });

    if (staleHashes.length) await this.redis.client.srem(indexKey, ...staleHashes);
    return activeSession;
  }

  accessToken(session: SessionData): string {
    return decrypt(session.accessTokenEnc, this.config.sessionKey);
  }
}
