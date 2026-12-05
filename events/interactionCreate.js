const { Events, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID, SUPPORT_SERVER_ONLY } = require('../config');
const { sendLog } = require('../utils/logger');
const { NO } = require('../utils/emojis');
const { SELECT_ID: HELP_SELECT_ID, buildOverviewEmbed, buildCategoryEmbed, buildCategorySelect } = require('../utils/helpMenu');
const { handleRadioComponent } = require('../utils/radioConsent');

module.exports = {
  name: Events.InteractionCreate,
  once: false,
  async execute(interaction) {
    const client = interaction.client;

    // ---------- GUILD LOCK: support server only ----------
    if (SUPPORT_SERVER_ONLY && interaction.guild && interaction.guild.id !== SUPPORT_SERVER_ID) {
      if (interaction.isRepliable()) {
        interaction.reply({ content: `${NO} Jesus Bot only operates in its official support server.`, ephemeral: true }).catch(() => {});
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('radio-')) {
      try {
        if (await handleRadioComponent(interaction)) return;
      } catch (err) {
        console.error('[radio] Could not process consent or archive approval:', err);
        const reply = { content: 'I could not save your Radio choice. Please try again or notify a server manager.', ephemeral: true };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(reply).catch(() => {});
        } else {
          await interaction.reply(reply).catch(() => {});
        }
        return;
      }
    }

    // ---------- SLASH COMMANDS ----------
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      try {
        await command.execute(interaction);
      } catch (err) {
        console.error(`Error executing /${interaction.commandName}:`, err);
        const embed = new EmbedBuilder()
          .setColor(0xED4245)
          .setTitle('⚠️ Command Error')
          .setDescription(`\`/${interaction.commandName}\`\n\`\`\`${String(err).slice(0, 900)}\`\`\``);
        sendLog(client, 'error', embed);

        const errorReply = { content: '❌ Something went wrong running that command.', ephemeral: true };
        if (interaction.replied || interaction.deferred) {
          interaction.followUp(errorReply).catch(() => {});
        } else {
          interaction.reply(errorReply).catch(() => {});
        }
      }
      return;
    }

    // ---------- SELECT MENUS ----------
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === HELP_SELECT_ID) {
        const key = interaction.values[0];
        const embed = key === 'overview'
          ? buildOverviewEmbed(client)
          : buildCategoryEmbed(client, client.commands, key, interaction.guild?.id);

        return interaction.update({
          embeds: [embed],
          components: [buildCategorySelect(key === 'overview' ? null : key)]
        }).catch(() => {});
      }
      return;
    }
  }
};
