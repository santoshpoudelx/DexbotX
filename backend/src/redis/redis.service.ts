import { Inject, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import Redis, { type RedisOptions } from 'ioredis';
import { APP_CONFIG, AppConfig } from '../core/config';

type MessageHandler = (channel: string, message: string) => void;

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly role: string;
  readonly client: Redis;
  readonly cacheClient?: Redis;
  private subscriber?: Redis;
  private readonly channelHandlers = new Map<string, Set<MessageHandler>>();
  private readonly patternHandlers = new Map<string, Set<MessageHandler>>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.role = process.env.DEXBOTX_PROCESS_ROLE ?? (process.env.SHARD_ID ? `shard${process.env.SHARD_ID}` : 'api');
    this.client = this.connect(this.config.redisUrl, `${this.role}:main`, {
      maxRetriesPerRequest: this.role === 'worker' ? null : 3,
    });
    const cacheUrl = this.config.upRedisUrl ?? this.config.cacheRedisUrl;
    if (cacheUrl) {
      this.cacheClient = this.connect(cacheUrl, `${this.role}:cache`, {
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        connectTimeout: 5_000,
      });
    }
    const expectedConnections = (this.role === 'worker' ? 4 : 2) + (this.cacheClient ? 1 : 0);
    this.logger.log(`Redis connections expected: ${expectedConnections} (${this.role})`);
  }

  /** Dedicated cache-only Redis client (`UP_REDIS_URL`), falling back to the primary client when unset. */
  get cache(): Redis {
    return this.cacheClient ?? this.client;
  }

  /** Safe cache read that gracefully returns null if Redis is unreachable. */
  async cacheGet(key: string): Promise<string | null> {
    try {
      return await this.cache.get(key);
    } catch (err) {
      this.logger.warn(`Cache GET failed (${key}): ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /** Safe cache write that logs and continues if Redis is unreachable. */
  async cacheSet(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      await this.cache.set(key, value, 'EX', Math.max(1, Math.floor(ttlSeconds)));
    } catch (err) {
      this.logger.warn(`Cache SET failed (${key}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Safe cache delete that logs and continues if Redis is unreachable. */
  async cacheDel(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.cache.del(...keys);
    } catch (err) {
      this.logger.warn(`Cache DEL failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private retryStrategy(times: number): number {
    return Math.min(100 * 2 ** Math.min(times - 1, 7), 10_000);
  }

  private connect(url: string, connectionName: string, options: RedisOptions): Redis {
    const tls = url.startsWith('rediss://') ? {} : undefined;
    const redis = new Redis(url, {
      ...options,
      ...(tls ? { tls } : {}),
      connectionName,
      retryStrategy: (times) => this.retryStrategy(times),
    });
    redis.on('error', (err) => this.logger.error(`Redis error (${connectionName}): ${err.message}`));
    return redis;
  }

  private getSubscriber(): Redis {
    if (!this.subscriber) {
      this.subscriber = this.connect(this.config.redisUrl, `${this.role}:sub`, { maxRetriesPerRequest: 3 });
      this.subscriber.on('message', (channel, message) => this.dispatch(this.channelHandlers, channel, channel, message));
      this.subscriber.on('pmessage', (pattern, channel, message) =>
        this.dispatch(this.patternHandlers, pattern, channel, message),
      );
    }
    return this.subscriber;
  }

  async subscribe(channel: string, handler: MessageHandler): Promise<void> {
    const handlers = this.channelHandlers.get(channel) ?? new Set<MessageHandler>();
    handlers.add(handler);
    this.channelHandlers.set(channel, handlers);
    await this.getSubscriber().subscribe(channel);
  }

  async psubscribe(pattern: string, handler: MessageHandler): Promise<void> {
    const handlers = this.patternHandlers.get(pattern) ?? new Set<MessageHandler>();
    handlers.add(handler);
    this.patternHandlers.set(pattern, handlers);
    await this.getSubscriber().psubscribe(pattern);
  }

  async connectedClients(): Promise<number> {
    const info = await this.client.info('clients');
    const match = /^connected_clients:(\d+)$/m.exec(info);
    if (!match) throw new Error('Redis INFO clients did not include connected_clients');
    return Number(match[1]);
  }

  private dispatch(
    handlersByKey: Map<string, Set<MessageHandler>>,
    key: string,
    channel: string,
    message: string,
  ): void {
    for (const handler of handlersByKey.get(key) ?? []) {
      try {
        handler(channel, message);
      } catch (error) {
        this.logger.error(`Redis subscriber handler failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const clients = [this.client, this.cacheClient, this.subscriber].filter((client): client is Redis => Boolean(client));
    const results = await Promise.allSettled(clients.map((client) => client.quit()));
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.error(`Redis shutdown failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
  }
}
