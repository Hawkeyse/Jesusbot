const { EmbedBuilder } = require('discord.js');
const GuildSettings = require('../models/GuildSettings');
const { LOCK, UNLOCK, PUNISHMENT, BANHAMMER, ENABLE } = require('./emojis');

/**
 * Send a moderation log embed to the guild's configured mod-log channel.
 */
async function modLog(client, { action, target, moderator, reason, extra = [], guild }) {
  if (!guild) return;

  const settings = await GuildSettings.findOne({ guildId: guild.id }).catch(() => null);
  if (!settings || !settings.modLogChannelId) return; // no log channel set — silent

  const channel = await client.channels.fetch(settings.modLogChannelId).catch(() => null);
  if (!channel) return;

  const styles = {
    warn:       { color: 0xFEE75C, title: '⚠️ Warn' },
    removewarn: { color: 0x57F287, title: `${ENABLE} Warning Removed` },
    ban:        { color: 0xED4245, title: `${BANHAMMER} Ban` },
    unban:      { color: 0x57F287, title: `${ENABLE} Unban` },
    mute:       { color: 0xFEE75C, title: `${PUNISHMENT} Mute` },
    unmute:     { color: 0x57F287, title: `${ENABLE} Unmute` },
    lock:       { color: 0xED4245, title: `${LOCK} Lock` },
    unlock:     { color: 0x57F287, title: `${UNLOCK} Unlock` },
    aimod:      { color: 0xFEE75C, title: '🤖 AI Mod Flag' },
    clean:      { color: 0x5865F2, title: '🧹 Clean' }
  };

  const style = styles[action] || { color: 0x5865F2, title: action };

  const targetText = typeof target === 'string'
    ? target
    : `${target.tag || target.username || 'Unknown'} (\`${target.id}\`)`;

  const embed = new EmbedBuilder()
    .setColor(style.color)
    .setTitle(style.title)
    .addFields(
      { name: 'Target', value: targetText, inline: true },
      { name: 'Moderator', value: `${moderator} (\`${moderator.id}\`)`, inline: true },
      { name: 'Reason', value: reason || 'No reason provided', inline: false },
      ...extra
    )
    .setFooter({ text: guild.name });

  try {
    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('modLog send failed:', err.message);
  }
}

module.exports = { modLog };
