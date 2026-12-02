import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { guildSettings } from '../db/schema';
import {
  defaultGuildMessages,
  GuildMessages,
  MessageKind,
  normalizeMessageConfig,
} from '../shared/message-config';
import { normalizeAutoRoleConfig } from '../shared/auto-roles';
import { GUILD_SETTINGS_CHANGED_CHANNEL, guildSettingsCacheKey } from '../guilds/guild-events';
import { RedisService } from './redis.service';
import { StatsService } from '../admin/stats.service';

const REDIS_TTL_SECONDS = 60 * 60;
const L1_TTL_MS = 60 * 1000;
const L1_MAX_ENTRIES = 5000;

interface L1Entry {
  value: GuildMessages;
  expires: number;
}

/**
 * Guild settings read path used on every member join and dashboard load.
 * L1 = in-process map (60s), L2 = UP_REDIS_URL cache (1h), source of truth = Postgres.
 * Uses single-flight coalescing to prevent cache stampedes and falls back cleanly to Postgres if Redis is down.
 */
@Injectable()
export class SettingsCache implements OnModuleInit {
  private readonly logger = new Logger(SettingsCache.name);
  private readonly l1 = new Map<string, L1Entry>();
  private readonly inflight = new Map<string, Promise<GuildMessages>>();

  constructor(
    private readonly redis: RedisService,
    private readonly database: DatabaseService,
    private readonly stats: StatsService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.redis.subscribe(GUILD_SETTINGS_CHANGED_CHANNEL, (channel, guildId) => {
        if (channel === GUILD_SETTINGS_CHANGED_CHANNEL) this.l1.delete(guildId);
      });
    } catch (err) {
      this.logger.warn(`SettingsCache pub/sub init failed (L1 invalidation degraded): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private get cacheClient() {
    return this.redis.cache ?? this.redis.client;
  }

  async get(guildId: string): Promise<GuildMessages> {
    const now = Date.now();
    const hit = this.l1.get(guildId);
    if (hit && hit.expires > now) {
      await this.stats.hit('settings').catch(() => undefined);
      return hit.value;
    }

    const existing = this.inflight.get(guildId);
    if (existing) return existing;

    const promise = this.loadAndPopulate(guildId).finally(() => {
      if (this.inflight.get(guildId) === promise) this.inflight.delete(guildId);
    });
    this.inflight.set(guildId, promise);
    return promise;
  }

  private async loadAndPopulate(guildId: string): Promise<GuildMessages> {
    const cacheKey = guildSettingsCacheKey(guildId);
    let value: GuildMessages | null = null;
    try {
      const cached = await this.cacheClient.get(cacheKey);
      if (cached) {
        value = this.parse(JSON.parse(cached));
        await this.stats.hit('settings').catch(() => undefined);
      }
    } catch (err) {
      this.logger.warn(`Redis read failed for ${guildId}: ${(err as Error).message}`);
    }

    if (!value) {
      await this.stats.miss('settings').catch(() => undefined);
      value = await this.loadFromDb(guildId);
      this.cacheClient
        .set(cacheKey, JSON.stringify(value), 'EX', REDIS_TTL_SECONDS)
        .catch((err) => this.logger.warn(`Redis write failed for ${guildId}: ${err.message}`));
    }

    this.setL1(guildId, value);
    return value;
  }

  async invalidate(guildId: string): Promise<void> {
    this.l1.delete(guildId);
    const cacheKey = guildSettingsCacheKey(guildId);
    try {
      await this.cacheClient.del(cacheKey);
    } catch (err) {
      this.logger.warn(`Redis cache DEL failed for ${guildId}: ${(err as Error).message}`);
    }
    if (this.cacheClient !== this.redis.client) {
      await this.redis.client.del(cacheKey).catch(() => undefined);
    }
    try {
      await this.redis.client.publish(GUILD_SETTINGS_CHANGED_CHANNEL, guildId);
    } catch (err) {
      this.logger.warn(`Redis publish failed for ${guildId}: ${(err as Error).message}`);
    }
  }

  private parse(raw: unknown): GuildMessages {
    const r = (raw ?? {}) as Partial<Record<MessageKind | 'autoRoles', unknown>>;
    return {
      welcome: normalizeMessageConfig('welcome', r.welcome),
      goodbye: normalizeMessageConfig('goodbye', r.goodbye),
      autoRoles: normalizeAutoRoleConfig(r.autoRoles),
    };
  }

  private async loadFromDb(guildId: string): Promise<GuildMessages> {
    const rows = await this.database.db.select().from(guildSettings).where(eq(guildSettings.guildId, guildId)).limit(1);
    const row = rows[0];
    if (!row) return defaultGuildMessages();
    return this.parse({ welcome: row.welcome, goodbye: row.goodbye, autoRoles: row.autoRoles });
  }

  private setL1(guildId: string, value: GuildMessages): void {
    if (this.l1.size >= L1_MAX_ENTRIES) {
      const oldest = this.l1.keys().next().value;
      if (oldest) this.l1.delete(oldest);
    }
    this.l1.set(guildId, { value, expires: Date.now() + L1_TTL_MS });
  }
}
