const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { buildServerIntroductionText, buildServerIntroductionEmbed } = require('./serverEmbeds');

const INTRODUCTION_CHANNEL_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

function findIntroductionChannel(guild, botMember) {
  const candidates = [
    guild.systemChannel,
    ...guild.channels.cache.values()
  ].filter((channel, index, channels) =>
    channel &&
    channels.indexOf(channel) === index &&
    INTRODUCTION_CHANNEL_TYPES.has(channel.type)
  );

  const sendableChannels = candidates
    .map(channel => {
      const permissions = channel.permissionsFor(botMember);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return null;

      return {
        channel,
        canEmbed: permissions.has(PermissionFlagsBits.EmbedLinks)
      };
    })
    .filter(Boolean);

  return sendableChannels.find(candidate => candidate.canEmbed) || sendableChannels[0] || null;
}

function splitIntroductionText(text, maxLength = 2000) {
  const chunks = [];
  let remaining = text;

  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf('\n\n', maxLength);
    if (splitAt < 1) splitAt = remaining.lastIndexOf(' ', maxLength);
    if (splitAt < 1) splitAt = maxLength;

    chunks.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }

  if (remaining) chunks.push(remaining);
  return chunks;
}

async function sendServerIntroduction(guild) {
  const botMember = guild.members.me;
  if (!botMember) {
    console.error(`[guildCreate] Could not find the bot's member record in ${guild.name} (${guild.id}).`);
    return;
  }

  const destination = findIntroductionChannel(guild, botMember);
  if (!destination) {
    console.warn(`[guildCreate] No channel available for an introduction in ${guild.name} (${guild.id}).`);
    return;
  }

  const payload = destination.canEmbed
    ? { embeds: [buildServerIntroductionEmbed(guild)] }
    : null;

  try {
    if (payload) {
      await destination.channel.send(payload);
    } else {
      const chunks = splitIntroductionText(buildServerIntroductionText(guild.name));
      for (const content of chunks) {
        await destination.channel.send({ content, allowedMentions: { parse: [] } });
      }
    }
  } catch (error) {
    console.error(`[guildCreate] Failed to introduce Jesus Bot in ${guild.name} (${guild.id}):`, error);
  }
}

module.exports = { findIntroductionChannel, splitIntroductionText, sendServerIntroduction };
