const { Events, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { sendLog } = require('../utils/logger');
const { buildPricingEmbed, buildPricingRow } = require('../utils/pricingEmbed');
const { extractReferences, fetchVerse } = require('../utils/bible');
const { christianChat } = require('../utils/aiChristian');
const { getSession } = require('../utils/voiceSession');
const GuildSettings = require('../models/GuildSettings');
const DoNotPost = require('../models/DoNotPost');
const { checkAiAccess, billActiveMinute, getAllAiUsage } = require('../utils/aiUsage');
const { getUsage } = require('../utils/transcribeUsage');
const { modLog } = require('../utils/modLog');
const { logCase } = require('../utils/cases');
const { buildBanDM, incrementBanCount, logViolation } = require('../utils/noPostGuard');
const { BIBLE } = require('../utils/emojis');
const { SUPPORT_SERVER_ID, SUPPORT_SERVER_ONLY } = require('../config');

const AUTO_MOD_REASON = 'Unauthorized message in do-not-post channel (auto-mod)';

// Simple per-user history for AI chat (in-memory)
const chatHistory = new Map(); // `${guildId}:${userId}` -> [{role, content}]
const MAX_HISTORY = 8;

// Cooldown for verse auto-post
const verseCooldowns = new Map();
const COOLDOWN_MS = 15_000;

// AI chat rate limit per user
const aiCooldowns = new Map();
const AI_COOLDOWN_MS = 3_000;

// Periodically clear stale cooldown/history entries so these Maps don't
// grow unbounded over a long-running process.
const MAP_SWEEP_MS = 30 * 60 * 1000; // 30 minutes
const STALE_AFTER_MS = 60 * 60 * 1000; // 1 hour of inactivity
setInterval(() => {
  const now = Date.now();
  for (const [key, ts] of verseCooldowns) {
    if (now - ts > STALE_AFTER_MS) verseCooldowns.delete(key);
  }
  for (const [key, ts] of aiCooldowns) {
    if (now - ts > STALE_AFTER_MS) aiCooldowns.delete(key);
  }
  for (const [key, entry] of chatHistory) {
    if (now - (entry.lastUsed || 0) > STALE_AFTER_MS) chatHistory.delete(key);
  }
}, MAP_SWEEP_MS).unref();

module.exports = {
  name: Events.MessageCreate,
  once: false,
  async execute(message) {
    if (message.author.bot) return;
    if (!message.guild) return;
    if (SUPPORT_SERVER_ONLY && message.guild.id !== SUPPORT_SERVER_ID) return;

    // ---------- Do-Not-Post channel enforcement ----------
    try {
      const guard = await DoNotPost.findOne({ guildId: message.guild.id });
      if (guard && guard.enabled && guard.channelId === message.channel.id) {
        const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
        const isAuthorized = member && (
          member.permissions.has(PermissionFlagsBits.Administrator) ||
          member.permissions.has(PermissionFlagsBits.ManageGuild) ||
          member.permissions.has(PermissionFlagsBits.ModerateMembers)
        );

        if (!isAuthorized) {
          // Capture evidence (text + re-uploaded attachments) BEFORE deleting —
          // once the source message is gone, its attachment URLs can stop resolving.
          await logViolation(message.client, message).catch(err => console.error('logViolation failed:', err.message));

          await message.delete().catch(() => {});

          if (member && member.bannable) {
            try {
              await message.author.send({ embeds: [buildBanDM(message.author.username, message.guild.name)] });
            } catch {
              // DMs closed — continue
            }

            // deleteMessageSeconds purges their messages from every channel in the
            // guild (not just this one) for the given window — Discord handles this
            // server-side, so no manual per-channel fetch/delete is needed.
            await member.ban({
              reason: `${AUTO_MOD_REASON} | By: ${message.client.user.tag}`,
              deleteMessageSeconds: 60 * 60 // 1 hour
            }).catch(() => {});
            await incrementBanCount(message.client, message.guild.id);

            await modLog(message.client, {
              action: 'ban',
              target: message.author,
              moderator: message.client.user,
              reason: AUTO_MOD_REASON,
              guild: message.guild
            });

            await logCase({
              guildId: message.guild.id,
              action: 'ban',
              target: message.author,
              moderator: message.client.user,
              reason: AUTO_MOD_REASON,
              extra: { autoMod: true, source: 'donotpost' }
            });
          } else {
            const embed = new EmbedBuilder()
              .setColor(0xED4245)
              .setTitle('⚠️ Do-Not-Post Auto-Ban Failed')
              .setDescription(
                `Could not ban **${message.author.tag}** (\`${message.author.id}\`) in **${message.guild.name}** ` +
                `after an unauthorized post — they may outrank the bot or the bot lacks Ban Members permission.`
              );
            sendLog(message.client, 'error', embed);
          }

          return;
        }
      }
    } catch (err) {
      console.error('Do-not-post guard error:', err.message);
    }

    // ---------- Voice AI via @mention (questions, prayer requests, etc.) ----------
    // If a live /aivoice session is active in this guild, pinging the bot in
    // any text channel reaches it — a prayer request, a question, whatever.
    // session.handleMention() itself decides whether to answer right away or
    // queue it behind whatever the bot's already doing (a sermon, another
    // prayer) so it always finishes one thing before starting the next.
    try {
      if (message.mentions.has(message.client.user)) {
        const session = getSession(message.guild.id);
        if (session && session.type === 'aivoice' && typeof session.handleMention === 'function') {
          const text = message.content.replace(/<@!?\d+>/g, '').trim();
          if (text) {
            session.handleMention(text, message.member?.displayName || message.author.username, message.author.id);
            message.react('🙏').catch(() => {});
          }
        }
      }
    } catch (err) {
      console.error('[aivoice] mention handling failed:', err.message);
    }

    // ---------- .pricing ----------
    if (message.content === '.pricing') {
      const [usage, aiUsage] = await Promise.all([
        getUsage(message.guild.id),
        getAllAiUsage(message.guild.id)
      ]);
      return message.channel.send({
        embeds: [buildPricingEmbed({
          currentPlan: usage.plan,
          usage,
          aiUsage,
          iconURL: message.client.user.displayAvatarURL()
        })],
        components: [buildPricingRow()]
      });
    }

    // ---------- .bug ----------
    if (message.content === '.bug') {
      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setTitle('🐛 Bug Report')
        .setDescription(`Reported by **${message.author.tag}**`)
        .setFooter({ text: message.author.id });
      sendLog(message.client, 'bug', embed);
      return message.channel.send('Thanks — logged for the dev team.');
    }

    // ---------- Christian AI Chat (configured channel only) ----------
    try {
      const settings = await GuildSettings.findOne({ guildId: message.guild.id });
      if (settings && settings.aiChatChannelId && message.channel.id === settings.aiChatChannelId) {
        const botPermissions = message.channel.permissionsFor(message.client.user);
        if (!botPermissions?.has(['ViewChannel', 'SendMessages', 'SendMessagesInThreads'])) {
          console.warn(`AI chat skipped in guild ${message.guild.id}: bot lacks channel permissions`);
          return;
        }
        const access = await checkAiAccess(message.guild.id, 'aichat');
        if (!access.allowed) return;

        const key = `${message.guild.id}:${message.author.id}`;
        const last = aiCooldowns.get(key) || 0;
        if (Date.now() - last < AI_COOLDOWN_MS) return;
        aiCooldowns.set(key, Date.now());

        const content = message.content.trim();
        if (!content || content.length < 2) return;

        await message.channel.sendTyping();

        const histKey = key;
        const entry = chatHistory.get(histKey) || { history: [], lastUsed: 0 };
        const scriptureRefs = extractReferences(content).slice(0, 3);
        const verifiedPassages = (await Promise.all(scriptureRefs.map(ref => fetchVerse(ref))))
          .filter(Boolean);

        let replyText;
        try {
          replyText = await christianChat(content, entry.history, verifiedPassages);
        } catch (err) {
          console.error('AI chat error:', err.message);
          return message.channel.send('⚠️ I could not reply right now. Please try again in a moment.');
        }

        // A reply went out, so this clock-minute is now spent — repeated
        // replies inside the same minute are still just the one minute.
        await billActiveMinute(message.guild.id, 'aichat').catch(() => false);
        // Update history
        entry.history.push({ role: 'user', content });
        entry.history.push({ role: 'assistant', content: replyText });
        while (entry.history.length > MAX_HISTORY * 2) entry.history.shift();
        entry.lastUsed = Date.now();
        chatHistory.set(histKey, entry);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setDescription(replyText.slice(0, 4000));

        return message.channel.send({ embeds: [embed] });
      }
    } catch (err) {
      console.error('AI chat handler error:', err.message);
    }

    // ---------- Bible verse auto-post ----------
    if (message.content.length < 5 || message.content.startsWith('/') || message.content.startsWith('.')) return;

    const refs = extractReferences(message.content);
    if (!refs.length) return;

    const vkey = message.channel.id;
    const vlast = verseCooldowns.get(vkey) || 0;
    if (Date.now() - vlast < COOLDOWN_MS) return;

    const ref = refs[0];
    const verse = await fetchVerse(ref);
    if (!verse) return;

    verseCooldowns.set(vkey, Date.now());

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`${BIBLE} ${verse.reference}`)
      .setDescription(verse.text)
      .setFooter({ text: verse.translation });

    await message.channel.send({ embeds: [embed] }).catch(() => {});
  }
};
