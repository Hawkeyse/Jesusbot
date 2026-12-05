const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const DoNotPost = require('../models/DoNotPost');
const GuildSettings = require('../models/GuildSettings');
const { DANGER, PRAYING, CROSS, HAMMER, BANHAMMER, LOCK, MEMBER } = require('./emojis');

const MAX_EVIDENCE_FILES = 3;

function buildNoticeEmbed(banCount, thumbnailURL) {
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setDescription(
      `# 🕊️ Shalom, Brothers and Sisters!\n\n` +
      `Please **do not send, post, or reply to any messages in this channel.**\n\n` +
      `This channel is **strictly reserved for authorized messages from the server administration and bot.** ` +
      `It is not a discussion, chat, or general-purpose channel.\n\n` +
      `${DANGER} **Important:** Any unauthorized message posted in this channel will result in an ` +
      `**immediate ban from the server.** No warning will be given.\n\n` +
      `Please make sure you are posting in the appropriate channel before sending a message. ` +
      `If you believe you have posted here by mistake, please contact a member of the moderation team.\n\n` +
      `${PRAYING} Thank you for respecting the rules and helping us keep the server organized and safe.\n\n` +
      `May God bless you and guide you always ${CROSS}`
    )
    .addFields({ name: `${HAMMER} Total bans issued`, value: `${banCount}`, inline: true });

  if (thumbnailURL) embed.setThumbnail(thumbnailURL);
  return embed;
}

function buildBanDM(username, guildName) {
  return new EmbedBuilder()
    .setColor(0xED4245)
    .setDescription(
      `🕊️ **Shalom, ${username}**\n\n` +
      `You have been ${BANHAMMER} **banned from ${guildName}** for posting an unauthorized message in the ` +
      `**Authorized Messages** channel.\n\n` +
      `This channel is strictly reserved for official messages from the server administration and bot. ` +
      `Any unauthorized message posted there results in an **immediate ban without warning**.\n\n` +
      `${LOCK} **Before submitting an appeal:**\n` +
      `* Change your Discord password.\n` +
      `* Enable **Two-Factor Authentication (2FA)** on your Discord account.\n` +
      `* Review your account's authorized apps and remove anything you do not recognize.\n` +
      `* Make sure your account is secure and that nobody else has access to it.\n\n` +
      `If you believe your account was compromised or the message was not sent by you, ` +
      `**secure your account first, then contact the moderation team to appeal the ban.**\n\n` +
      `${PRAYING} Thank you for taking the time to secure your account and follow the server's safety procedures.\n\n` +
      `**May God bless you and guide you always.** ${CROSS}`
    );
}

/**
 * Captures the violating message (text + re-uploaded attachments) to the
 * mod-log channel as evidence. Must be called BEFORE the message is deleted —
 * re-uploading fetches the attachment from Discord's CDN, and that fetch can
 * start failing once the source message is gone.
 */
async function logViolation(client, message) {
  const settings = await GuildSettings.findOne({ guildId: message.guild.id }).catch(() => null);
  if (!settings || !settings.modLogChannelId) return;

  const logChannel = await client.channels.fetch(settings.modLogChannelId).catch(() => null);
  if (!logChannel) return;

  const rawContent = message.content?.trim();
  const content = rawContent
    ? rawContent.replace(/`/g, '​`').slice(0, 1000)
    : '*(no text content)*';

  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle(`${DANGER} Do-Not-Post Violation — Evidence`)
    .addFields(
      { name: `${MEMBER} User`, value: `${message.author.tag} (\`${message.author.id}\`)`, inline: true },
      { name: 'Channel', value: `${message.channel}`, inline: true },
      { name: 'Message Content', value: `\`\`\`${content}\`\`\`` }
    )
    .setFooter({ text: 'Captured before deletion & ban' });

  const attachments = [...message.attachments.values()].slice(0, MAX_EVIDENCE_FILES);
  const files = attachments.map(att => new AttachmentBuilder(att.url, { name: att.name || 'attachment' }));

  if (attachments.length && attachments[0].contentType?.startsWith('image/')) {
    embed.setImage(`attachment://${attachments[0].name || 'attachment'}`);
  }

  try {
    await logChannel.send({ embeds: [embed], files });
  } catch (err) {
    console.error('[donotpost] Failed to log violation evidence:', err.message);
  }
}

/** Posts a fresh notice message and remembers its ID. Used on /donotpost enable and to self-heal if the message was deleted. */
async function postNotice(client, settings) {
  const channel = await client.channels.fetch(settings.channelId).catch(() => null);
  if (!channel) return null;

  const message = await channel.send({
    embeds: [buildNoticeEmbed(settings.banCount, client.user.displayAvatarURL())]
  });

  settings.messageId = message.id;
  await settings.save();
  return message;
}

/** Bumps the ban counter and edits the existing notice in place — never posts a duplicate. */
async function incrementBanCount(client, guildId) {
  const settings = await DoNotPost.findOneAndUpdate(
    { guildId },
    { $inc: { banCount: 1 } },
    { new: true }
  );
  if (!settings || !settings.enabled || !settings.channelId) return;

  const channel = await client.channels.fetch(settings.channelId).catch(() => null);
  if (!channel) return;

  if (settings.messageId) {
    const existing = await channel.messages.fetch(settings.messageId).catch(() => null);
    if (existing) {
      await existing.edit({ embeds: [buildNoticeEmbed(settings.banCount, client.user.displayAvatarURL())] }).catch(() => {});
      return;
    }
  }

  // Notice message is missing (manually deleted) — repost once and remember the new ID.
  await postNotice(client, settings);
}

module.exports = { buildNoticeEmbed, buildBanDM, postNotice, incrementBanCount, logViolation };
