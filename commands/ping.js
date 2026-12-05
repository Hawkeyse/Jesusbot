const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const mongoose = require('mongoose');
const { DISCORD, MONGODB, SIGNAL_GOOD, SIGNAL_WARN, SIGNAL_BAD } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

function signalFor(ms) {
  if (ms < 0) return SIGNAL_BAD;
  if (ms < 150) return SIGNAL_GOOD;
  if (ms < 300) return SIGNAL_WARN;
  return SIGNAL_BAD;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check the bot response time and database connection'),

  async execute(interaction) {
    const start = Date.now();
    await interaction.deferReply({ ephemeral: true });
    const roundtrip = Date.now() - start;

    const wsPing = Math.round(interaction.client.ws.ping);

    let dbPing = -1;
    if (mongoose.connection.readyState === 1) {
      try {
        const dbStart = Date.now();
        await mongoose.connection.db.admin().ping();
        dbPing = Date.now() - dbStart;
      } catch {
        dbPing = -1;
      }
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('🏓 Pong!')
      .addFields(
        {
          name: `${DISCORD} Gateway`,
          value: wsPing >= 0 ? `${signalFor(wsPing)} ${wsPing}ms` : `${SIGNAL_BAD} Unknown`,
          inline: true
        },
        {
          name: `${DISCORD} Roundtrip`,
          value: `${signalFor(roundtrip)} ${roundtrip}ms`,
          inline: true
        },
        {
          name: `${MONGODB} Database`,
          value: dbPing >= 0 ? `${signalFor(dbPing)} ${dbPing}ms` : `${SIGNAL_BAD} Disconnected`,
          inline: true
        }
      );

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
