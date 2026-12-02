import { Queue } from 'bullmq';
import { MemberEventsQueue, type AutoRoleJob, type MemberEventJob } from './member-events.queue';
import type { RedisService } from '../redis/redis.service';

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  })),
}));

describe('MemberEventsQueue job IDs', () => {
  const queueConstructor = Queue as unknown as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps message delivery IDs unique per membership while deduplicating gateway repeats', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(30_000);
    const memberEventsQueue = new MemberEventsQueue({ client: {} } as RedisService);
    const queue = queueConstructor.mock.results[0].value as { add: jest.Mock };
    const job: MemberEventJob = {
      kind: 'welcome',
      guildId: 'guild-1',
      channelId: 'channel-1',
      user: { id: 'user-1', username: 'member', displayName: 'Member', avatarUrl: '' },
      guild: { name: 'Guild', memberCount: 1, bannerUrl: null },
    };

    await memberEventsQueue.enqueue(job, 1234);
    await memberEventsQueue.enqueue(job, 1234);
    await memberEventsQueue.enqueue(job, 1235);
    await memberEventsQueue.enqueue(job);
    await memberEventsQueue.enqueue(job);

    expect(queue.add.mock.calls.map(([, , options]) => options.jobId)).toEqual([
      'welcome-guild-1-user-1-1234-2',
      'welcome-guild-1-user-1-1234-2',
      'welcome-guild-1-user-1-1235-2',
      'welcome-guild-1-user-1-2',
      'welcome-guild-1-user-1-2',
    ]);
  });

  it('uses a colon-free auto-role ID and removes completed jobs without discarding retryable failures', async () => {
    const memberEventsQueue = new MemberEventsQueue({ client: {} } as RedisService);
    const queue = queueConstructor.mock.results[0].value as { add: jest.Mock };
    const job: AutoRoleJob = {
      kind: 'auto-role',
      guildId: 'guild-1',
      userId: 'user-1',
      username: 'member',
      joinTimestamp: 1234,
      pending: false,
      memberRoleIds: [],
    };

    await memberEventsQueue.enqueueAutoRole(job, 3);

    expect(queue.add).toHaveBeenCalledWith('auto-role', job, {
      jobId: 'auto-role-guild-1-user-1-1234',
      delay: 3000,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
      removeOnFail: { age: 24 * 3600, count: 100 },
    });
  });
});
