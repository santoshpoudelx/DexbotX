import { RateLimiter } from './rate-limiter.service';

describe('RateLimiter', () => {
  it('enforces limits under ratelimit: namespace and fails open when Redis is down', async () => {
    let count = 0;
    const cacheClient = {
      multi: jest.fn(() => ({
        incr: jest.fn().mockReturnThis(),
        ttl: jest.fn().mockReturnThis(),
        exec: jest.fn(async () => {
          count += 1;
          return [[null, count], [null, 55]];
        }),
      })),
      expire: jest.fn().mockResolvedValue(1),
    };
    const limiter = new RateLimiter({ client: cacheClient, cache: cacheClient } as never);

    expect((await limiter.hit('test:1', 2, 60)).allowed).toBe(true);
    expect((await limiter.hit('test:1', 2, 60)).allowed).toBe(true);
    expect((await limiter.hit('test:1', 2, 60)).allowed).toBe(false);

    const brokenLimiter = new RateLimiter({
      client: { multi: () => { throw new Error('Redis down'); } },
      cache: { multi: () => { throw new Error('Redis down'); } },
    } as never);
    const fallback = await brokenLimiter.hit('test:2', 10, 60);
    expect(fallback.allowed).toBe(true);
    expect(fallback.remaining).toBe(10);
  });
});
