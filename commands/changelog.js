const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { DEV_ID } = require('../config');
const { NO, ENABLE, CHANGELOG_ADDED, CHANGELOG_FIXED, CHANGELOG_REMOVED } = require('../utils/emojis');

const ICONS = {
  added: CHANGELOG_ADDED,
  fixed: CHANGELOG_FIXED,
  removed: CHANGELOG_REMOVED
};

const COLORS = {
  added: 0x57F287,
  fixed: 0x5865F2,
  removed: 0xED4245
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('changelog')
    .setDescription('Developer only — post a changelog entry')
    .addStringOption(opt =>
      opt.setName('type')
        .setDescription('Type of change')
        .setRequired(true)
        .addChoices(
          { name: 'Added', value: 'added' },
          { name: 'Fixed', value: 'fixed' },
          { name: 'Removed', value: 'removed' }
        )
    )
    .addStringOption(opt =>
      opt.setName('entry')
        .setDescription('What changed (e.g. "autoreflection command")')
        .setRequired(true)
    ),

  async execute(interaction) {
    if (interaction.user.id !== DEV_ID) {
      return interaction.reply({ content: `${NO} This command is restricted to the bot developer.`, ephemeral: true });
    }

    const type = interaction.options.getString('type');
    const entry = interaction.options.getString('entry');

    const embed = new EmbedBuilder()
      .setColor(COLORS[type])
      .setDescription(`${ICONS[type]} ${type} ${entry}`);

    // Post as a plain message from the bot, not as the interaction reply —
    // so the channel just shows a clean changelog entry, not an echo of the command.
    await interaction.channel.send({ embeds: [embed] });

    return interaction.reply({ content: `${ENABLE} Changelog entry posted.`, ephemeral: true });
  }
};
