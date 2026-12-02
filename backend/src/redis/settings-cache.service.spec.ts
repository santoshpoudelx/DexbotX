import { SettingsCache } from './settings-cache.service';
import { defaultGuildMessages } from '../shared/message-config';

describe('SettingsCache', () => {
  const guildId = '100000000000000001';

  function createHarness(options: { redisDown?: boolean } = {}) {
    const store = new Map<string, string>();
    const cacheClient = {
      get: jest.fn(async (key: string) => {
        if (options.redisDown) throw new Error('ECONNREFUSED');
        return store.get(key) ?? null;
      }),
      set: jest.fn(async (key: string, val: string) => {
        if (options.redisDown) throw new Error('ECONNREFUSED');
        store.set(key, val);
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        if (options.redisDown) throw new Error('ECONNREFUSED');
        store.delete(key);
        return 1;
      }),
    };
    const primaryClient = {
      ...cacheClient,
      publish: jest.fn(async () => {
        if (options.redisDown) throw new Error('ECONNREFUSED');
        return 1;
      }),
    };
    const redis = {
      client: primaryClient,
      cache: cacheClient,
      subscribe: jest.fn().mockResolvedValue(undefined),
    };
    const dbSelect = jest.fn(() => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            await new Promise((r) => setTimeout(r, 20));
            return [];
          },
        }),
      }),
    }));
    const database = { db: { select: dbSelect } };
    const stats = {
      hit: jest.fn().mockResolvedValue(undefined),
      miss: jest.fn().mockResolvedValue(undefined),
    };
    const cache = new SettingsCache(redis as never, database as never, stats as never);
    return { cache, cacheClient, primaryClient, dbSelect, stats, store };
  }

  it('coalesces concurrent cold misses into a single DB query (stampede protection)', async () => {
    const { cache, dbSelect } = createHarness();

    const results = await Promise.all(Array.from({ length: 15 }, () => cache.get(guildId)));

    expect(dbSelect).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(15);
    expect(results[0].welcome.embed.enabled).toBe(true);
  });

  it('serves subsequent reads from L1 cache and invalidates cleanly', async () => {
    const { cache, cacheClient, dbSelect } = createHarness();

    await cache.get(guildId);
    await cache.get(guildId);
    expect(dbSelect).toHaveBeenCalledTimes(1);
    expect(cacheClient.get).toHaveBeenCalledTimes(1);

    await cache.invalidate(guildId);
    await cache.get(guildId);
    expect(dbSelect).toHaveBeenCalledTimes(2);
  });

  it('falls back gracefully to Postgres when Redis is down', async () => {
    const { cache, dbSelect } = createHarness({ redisDown: true });

    const result = await cache.get(guildId);
    expect(dbSelect).toHaveBeenCalledTimes(1);
    expect(result).toEqual(defaultGuildMessages());

    await expect(cache.invalidate(guildId)).resolves.toBeUndefined();
  });
});
