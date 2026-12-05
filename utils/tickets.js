const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { TICKET_MOD_ROLE_IDS, TICKET_TRANSCRIPT_CHANNEL_ID } = require('../config');
const { TICKET_GENERAL, TICKET_SUBSCRIPTION, TICKET_BUG, TICKET_TRANSCRIPT } = require('./emojis');

const TICKET_CATEGORIES = {
  general: { key: 'general', label: 'General', emoji: TICKET_GENERAL },
  subscription: { key: 'subscription', label: 'Subscription', emoji: TICKET_SUBSCRIPTION },
  bug: { key: 'bug', label: 'Report Bugs', emoji: TICKET_BUG }
};

const TICKET_SELECT_ID = 'ticket_open_select';

/** True if this member holds any of the configured ticket-moderator roles. */
function isTicketMod(member) {
  if (!member) return false;
  return TICKET_MOD_ROLE_IDS.some(roleId => member.roles.cache.has(roleId));
}

/**
 * Fetches the full message history of a ticket channel, formats it as a
 * plain-text transcript, and posts it (as a file) to the configured
 * transcript channel. Marks the ticket as transcriptSaved and saves it.
 */
async function saveTicketTranscript(client, channel, ticket) {
  const collected = [];
  let before;
  // Discord caps a single fetch at 100 — page backwards through the whole
  // channel so long ticket conversations aren't truncated.
  while (true) {
    const options = before ? { limit: 100, before } : { limit: 100 };
    const batch = await channel.messages.fetch(options);
    if (!batch.size) break;
    collected.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  collected.reverse(); // oldest first

  const lines = collected.map(m => {
    const time = m.createdAt.toISOString().replace('T', ' ').slice(0, 19);
    const content = m.content || (m.embeds.length ? '[embed]' : (m.attachments.size ? '[attachment]' : '[no content]'));
    return `[${time}] ${m.author.tag}: ${content}`;
  });

  const text = lines.join('\n') || '(no messages)';
  const attachment = new AttachmentBuilder(Buffer.from(text, 'utf-8'), { name: `transcript-${channel.name}.txt` });

  const logChannel = await client.channels.fetch(TICKET_TRANSCRIPT_CHANNEL_ID).catch(() => null);
  if (logChannel) {
    const category = TICKET_CATEGORIES[ticket.category];
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setDescription(
        `${TICKET_TRANSCRIPT} Transcript for **#${channel.name}** — opened by <@${ticket.openerId}> ` +
        `(${category ? category.label : ticket.category})`
      );
    await logChannel.send({ embeds: [embed], files: [attachment] });
  }

  ticket.transcriptSaved = true;
  await ticket.save();
}

module.exports = { TICKET_CATEGORIES, TICKET_SELECT_ID, isTicketMod, saveTicketTranscript };
