import { InteractionContextType, SlashCommandBuilder } from 'discord.js';

export const helpCommand = new SlashCommandBuilder()
  .setName('help')
  .setDescription('Learn how to configure and use DexBotX')
  .setContexts(InteractionContextType.Guild);
