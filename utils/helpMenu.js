const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID } = require('../config');
const { MODERATION, PRAYING, BIBLE, MIC, UTILITY } = require('./emojis');

const SELECT_ID = 'help_category_select';

// Descriptions are pulled live from each command's own `.data.description`
// (never hardcoded here), so this list can't drift out of sync.
const CATEGORIES = [
  {
    key: 'moderation',
    label: 'Moderation',
    emoji: MODERATION,
    summary: 'Protect and manage your community.',
    commands: ['warn', 'removewarn', 'mute', 'unmute', 'ban', 'unban', 'lock', 'unlock', 'clean', 'case', 'donotpost', 'setmodlog', 'aimod']
  },
  {
    key: 'auto',
    label: 'Daily Encouragement',
    emoji: PRAYING,
    summary: 'Schedule prayers, verses, reflections, and daily light.',
    commands: ['autoprayer', 'autoverse', 'dailylight', 'autoreflection']
  },
  {
    key: 'bible',
    label: 'Bible & AI',
    emoji: BIBLE,
    summary: 'Study Scripture, ask faith questions, and take quizzes.',
    commands: ['quote', 'biblequiz', 'aichat', 'aivoice']
  },
  {
    key: 'transcription',
    label: 'Audio & Transcription',
    emoji: MIC,
    summary: 'Radio is in beta testing and is not currently available. Use /transcribe meanwhile.',
    commands: ['transcribe', 'radio']
  },
  {
    key: 'utility',
    label: 'Utility',
    emoji: UTILITY,
    summary: 'Find bot info, plans, links, and useful tools.',
    commands: ['ping', 'subscribemenu', 'invite', 'help', 'botinfo', 'broadcast']
  }
];

function parseCustomEmoji(raw) {
  const match = raw.match(/^<a?:(\w+):(\d+)>$/);
  return match ? { name: match[1], id: match[2] } : undefined;
}

function formatLines(commandsCollection, names, isSupportServer) {
  return names
    .map(name => commandsCollection.get(name))
    .filter(Boolean)
    // guildOnly commands (e.g. ticket management) only exist on the support
    // server — leave them out of the listing anywhere else.
    .filter(cmd => isSupportServer || !cmd.guildOnly)
    .map(cmd => `**\`/${cmd.data.name}\`**\n${cmd.data.description}`)
    .join('\n\n');
}

function baseEmbed(client) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setThumbnail(client.user.displayAvatarURL())
    .setFooter({ text: 'Jesus Bot • Use /subscribemenu to view plans' });
}

function buildOverviewEmbed(client) {
  return baseEmbed(client)
    .setTitle('✝️ Jesus Bot Command Center')
    .setDescription('Find the right tool for your community. Select a category below to explore commands.')
    .addFields(CATEGORIES.map(category => ({
      name: `${category.emoji} ${category.label}`,
      value: category.summary,
      inline: true
    })))
    .setFooter({ text: 'Choose a category below • Use /subscribemenu to view plans' });
}

function buildCategoryEmbed(client, commandsCollection, key, guildId) {
  const category = CATEGORIES.find(c => c.key === key);
  if (!category) return buildOverviewEmbed(client);

  const isSupportServer = guildId === SUPPORT_SERVER_ID;
  const commandLines = formatLines(commandsCollection, category.commands, isSupportServer);

  return baseEmbed(client)
    .setTitle(`${category.emoji} ${category.label}`)
    .setDescription(
      `*${category.summary}*\n\n${commandLines || '*No commands available.*'}`
    )
    .setFooter({ text: 'Choose another category below • Use /subscribemenu to view plans' });
}

function buildCategorySelect(selectedKey) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(SELECT_ID)
    .setPlaceholder('📂 Choose a category…');

  menu.addOptions({
    label: 'Overview',
    value: 'overview',
    description: 'See all command categories',
    emoji: '📋',
    default: !selectedKey
  });

  for (const c of CATEGORIES) {
    const option = {
      label: c.label,
      value: c.key,
      description: c.summary,
      default: c.key === selectedKey
    };
    const emoji = parseCustomEmoji(c.emoji);
    if (emoji) option.emoji = emoji;
    menu.addOptions(option);
  }

  return new ActionRowBuilder().addComponents(menu);
}

module.exports = { SELECT_ID, CATEGORIES, buildOverviewEmbed, buildCategoryEmbed, buildCategorySelect };
