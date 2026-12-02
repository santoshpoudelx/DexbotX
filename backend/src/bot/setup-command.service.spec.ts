import { ChannelType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { SetupCommandService } from './setup-command.service';
import { defaultGuildMessages } from '../shared/message-config';

const guildId = '100000000000000001';
const ownerId = '200000000000000001';
const memberId = '200000000000000002';
const channelId = '300000000000000001';
const roleId = '400000000000000001';

function createSetupHarness() {
  let stored = defaultGuildMessages();
  const tx = {
    insert: jest.fn(() => ({
      values: jest.fn(() => ({
        onConflictDoUpdate: jest.fn().mockResolvedValue(undefined),
      })),
    })),
    select: jest.fn(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => ({ limit: jest.fn().mockResolvedValue([]) })),
      })),
    })),
    update: jest.fn(() => ({
      set: jest.fn(() => ({ where: jest.fn().mockResolvedValue(undefined) })),
    })),
  };
  const database = {
    db: {
      transaction: jest.fn(async (cb: (t: typeof tx) => Promise<void>) => cb(tx)),
    },
  };
  const settings = {
    get: jest.fn(async () => stored),
    invalidate: jest.fn().mockResolvedValue(undefined),
  };
  const economySetup = {
    get: jest.fn().mockResolvedValue(null),
    enable: jest.fn().mockResolvedValue({ ok: true, message: 'Economy enabled.', channels: {} }),
    disable: jest.fn().mockResolvedValue(undefined),
    invalidateCache: jest.fn().mockResolvedValue(undefined),
  };
  const redis = {
    client: {
      incr: jest.fn().mockResolvedValue(1),
      publish: jest.fn().mockResolvedValue(1),
    },
  };
  const service = new SetupCommandService(
    database as never,
    settings as never,
    economySetup as never,
    redis as never,
  );
  return {
    service,
    settings,
    economySetup,
    redis,
    database,
    tx,
    setStored: (next: typeof stored) => {
      stored = next;
    },
  };
}

describe('SetupCommandService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects /setup for users without Owner, Administrator, or Manage Server', async () => {
    const { service } = createSetupHarness();
    const interaction = {
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: memberId },
      memberPermissions: { has: jest.fn(() => false) },
      reply: jest.fn().mockResolvedValue(undefined),
      deferReply: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleCommand(interaction as never);

    expect(interaction.deferReply).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith({
      content: expect.stringContaining('Manage Server'),
      flags: MessageFlags.Ephemeral,
    });
  });

  it('renders the setup embed panel for authorized server managers', async () => {
    const { service } = createSetupHarness();
    const interaction = {
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferReply: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleCommand(interaction as never);
    service.onApplicationShutdown();

    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(interaction.editReply).toHaveBeenCalledWith(
      expect.objectContaining({
        embeds: expect.any(Array),
        components: expect.any(Array),
      }),
    );
  });

  it('re-checks permissions on button interactions and blocks unauthorized clicks', async () => {
    const { service } = createSetupHarness();
    const interaction = {
      customId: `setup:welcome:toggle:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: memberId },
      memberPermissions: { has: jest.fn(() => false) },
      reply: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleButton(interaction as never);

    expect(interaction.update).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith({
      content: expect.stringContaining('Manage Server'),
      flags: MessageFlags.Ephemeral,
    });
  });

  it('acknowledges setup buttons before loading panel state', async () => {
    const { service, settings } = createSetupHarness();
    const interaction = {
      customId: `setup:welcome:channel:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
    };
    settings.get.mockImplementation(async () => {
      expect(interaction.deferUpdate).toHaveBeenCalledTimes(1);
      return defaultGuildMessages();
    });

    await service.handleButton(interaction as never);

    expect(interaction.editReply).toHaveBeenCalledWith(
      expect.objectContaining({ components: expect.any(Array) }),
    );
  });

  it('returns from a channel or role selector to the setup panel atomically', async () => {
    const { service, settings, economySetup } = createSetupHarness();
    settings.get.mockResolvedValue(defaultGuildMessages());
    economySetup.get.mockResolvedValue(null);
    const interaction = {
      customId: `setup:back:panel:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleButton(interaction as never);
    service.onApplicationShutdown();

    expect(interaction.deferUpdate).not.toHaveBeenCalled();
    expect(interaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        embeds: expect.any(Array),
        components: expect.any(Array),
      }),
    );
  });

  it('shows a disabled three-dot loading button until a setup update completes', async () => {
    const { service, database, setStored, tx } = createSetupHarness();
    const messages = defaultGuildMessages();
    messages.welcome.enabled = true;
    messages.welcome.channelId = channelId;
    setStored(messages);

    let releaseTransaction!: () => void;
    let signalTransactionStarted!: () => void;
    const transactionStarted = new Promise<void>((resolve) => {
      signalTransactionStarted = resolve;
    });
    database.db.transaction.mockImplementation(async (cb) => {
      signalTransactionStarted();
      await new Promise<void>((resolve) => {
        releaseTransaction = resolve;
      });
      await cb(tx);
    });

    let signalLoadingRendered!: () => void;
    const loadingRendered = new Promise<void>((resolve) => {
      signalLoadingRendered = resolve;
    });
    let signalAnimationRendered!: () => void;
    const animationRendered = new Promise<void>((resolve) => {
      signalAnimationRendered = resolve;
    });
    let editReplyCount = 0;
    const interaction = {
      customId: `setup:welcome:toggle:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockImplementation(() => {
        editReplyCount += 1;
        if (editReplyCount === 1) signalLoadingRendered();
        if (editReplyCount === 2) signalAnimationRendered();
        return Promise.resolve();
      }),
    };

    const update = service.handleButton(interaction as never);
    await loadingRendered;
    const [loadingPayload] = interaction.editReply.mock.calls[0] as [ReturnType<typeof service.buildPanelPayload>];
    const loadingButtons = loadingPayload.components.flatMap((row) =>
      row.components.map((button) => button.toJSON()),
    );
    expect(loadingButtons[0]).toMatchObject({
      label: '⏳ Disabling Welcome...',
      disabled: true,
    });
    expect(loadingButtons.every((button) => button.disabled)).toBe(true);

    await transactionStarted;
    await animationRendered;
    const [animatedPayload] = interaction.editReply.mock.calls[1] as [
      ReturnType<typeof service.buildPanelPayload>,
    ];
    const animatedButton = animatedPayload.components[0].components[0].toJSON();
    expect(animatedButton).toMatchObject({ label: '⏳ Disabling Welcome.', disabled: true });

    releaseTransaction();
    await update;

    const [completedPayload] = interaction.editReply.mock.calls[
      interaction.editReply.mock.calls.length - 1
    ] as [ReturnType<typeof service.buildPanelPayload>];
    const completedButton = completedPayload.components[0].components[0].toJSON();
    expect(completedButton).toMatchObject({ label: 'Disable Welcome', disabled: false });
    service.onApplicationShutdown();
  });

  it('enables Economy directly and relies on its automatic channel setup', async () => {
    const { service, economySetup } = createSetupHarness();
    economySetup.get
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ state: { enabled: true, channels: { announcements: channelId, commands: channelId } } });
    const interaction = {
      customId: `setup:economy:toggle:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleButton(interaction as never);

    expect(economySetup.enable).toHaveBeenCalledWith(guildId, 'Test Guild', ownerId, 'command');
    expect(interaction.editReply).toHaveBeenCalledTimes(2);
    const [completedPayload] = interaction.editReply.mock.calls[
      interaction.editReply.mock.calls.length - 1
    ] as [ReturnType<typeof service.buildPanelPayload>];
    expect(completedPayload.embeds[0].toJSON().description).toContain('category and channels are ready');
    service.onApplicationShutdown();
  });

  it('updates the Economy button after disabling through the setup panel', async () => {
    const { service, economySetup } = createSetupHarness();
    economySetup.get
      .mockResolvedValueOnce({
        state: { enabled: true, channels: { announcements: channelId, commands: channelId } },
      } as never)
      .mockResolvedValue(null);
    const interaction = {
      customId: `setup:economy:toggle:${guildId}`,
      guild: { id: guildId, name: 'Test Guild', ownerId },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleButton(interaction as never);

    expect(economySetup.disable).toHaveBeenCalledWith(guildId, ownerId, 'command');
    const [completedPayload] = interaction.editReply.mock.calls[
      interaction.editReply.mock.calls.length - 1
    ] as [ReturnType<typeof service.buildPanelPayload>];
    expect(completedPayload.components[0].components[2].toJSON()).toMatchObject({
      label: 'Enable Economy',
      disabled: false,
    });
    service.onApplicationShutdown();
  });

  it('validates bot channel permissions before enabling Welcome and invalidates Redis cache on success', async () => {
    const { service, settings, redis } = createSetupHarness();
    const missingPermChannel = {
      id: channelId,
      type: ChannelType.GuildText,
      permissionsFor: jest.fn(() => ({
        has: (bit: bigint) => bit !== PermissionFlagsBits.EmbedLinks,
      })),
    };
    const badInteraction = {
      customId: `setup:welcome:select-channel:${guildId}`,
      values: [channelId],
      guild: {
        id: guildId,
        name: 'Test Guild',
        ownerId,
        channels: { cache: new Map([[channelId, missingPermChannel]]) },
        members: { me: { id: 'bot-1' } },
      },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      reply: jest.fn().mockResolvedValue(undefined),
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      followUp: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleChannelSelect(badInteraction as never);
    expect(badInteraction.deferUpdate).toHaveBeenCalledTimes(1);
    expect(badInteraction.followUp).toHaveBeenCalledWith({
      content: expect.stringContaining('Embed Links'),
      flags: MessageFlags.Ephemeral,
    });
    expect(settings.invalidate).not.toHaveBeenCalled();

    const goodChannel = {
      id: channelId,
      type: ChannelType.GuildText,
      permissionsFor: jest.fn(() => ({ has: () => true })),
    };
    const fetchChannel = jest.fn().mockResolvedValue(goodChannel);
    const goodInteraction = {
      ...badInteraction,
      guild: {
        ...badInteraction.guild,
        channels: { cache: new Map(), fetch: fetchChannel },
      },
      reply: jest.fn().mockResolvedValue(undefined),
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      followUp: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleChannelSelect(goodInteraction as never);
    service.onApplicationShutdown();

    expect(goodInteraction.deferUpdate).toHaveBeenCalledTimes(1);
    expect(fetchChannel).toHaveBeenCalledTimes(1);
    expect(goodInteraction.deferUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      fetchChannel.mock.invocationCallOrder[0],
    );
    expect(goodInteraction.editReply).toHaveBeenCalled();
    expect(goodInteraction.update).not.toHaveBeenCalled();
    expect(settings.invalidate).toHaveBeenCalledWith(guildId);
    expect(redis.client.publish).toHaveBeenCalled();
  });

  it('rejects managed roles and roles above the bot in Auto Roles selection', async () => {
    const { service, settings } = createSetupHarness();
    const highRole = {
      id: roleId,
      name: 'Owner Role',
      position: 10,
      permissions: { bitfield: 0n },
      managed: false,
      tags: null,
    };
    const interaction = {
      customId: `setup:autoroles:select-role:${guildId}`,
      values: [roleId],
      guild: {
        id: guildId,
        name: 'Test Guild',
        ownerId,
        roles: { cache: new Map([[roleId, highRole]]) },
        members: {
          me: {
            permissions: { has: () => true },
            roles: { highest: { position: 5, id: '400000000000000099' } },
          },
        },
      },
      user: { id: ownerId },
      memberPermissions: { has: jest.fn(() => true) },
      reply: jest.fn().mockResolvedValue(undefined),
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      followUp: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };

    await service.handleRoleSelect(interaction as never);

    expect(interaction.deferUpdate).toHaveBeenCalledTimes(1);
    expect(settings.invalidate).not.toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledWith({
      content: expect.stringContaining("above the bot's role"),
      flags: MessageFlags.Ephemeral,
    });
  });
});
