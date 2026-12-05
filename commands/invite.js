const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_INVITE, X_HANDLE } = require('../config');
const { DISCORD_LOGO, X_LOGO } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('invite')
    .setDescription('Get links to our support server and social account'),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('Our Platform')
      .setDescription(
        `${DISCORD_LOGO} [Join our Discord](${SUPPORT_SERVER_INVITE})\n` +
        `${X_LOGO} [@${X_HANDLE}](https://x.com/${X_HANDLE})`
      );

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
