const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { SUPPORT_SERVER_INVITE } = require('../config');

const PLAN_INFO = {
  free: { emoji: '🆓', name: 'Free' },
  support: { emoji: '💙', name: 'Support' },
  support_plus: { emoji: '✝️', name: 'Support Plus' }
};

const SUPPORT_REASON =
  'All Jesus Bot features are free to use right now. Paid plans are planned for January or February; ' +
  'we will share details closer to launch.';

// Appended to the auto-post enable confirmations.
const FREE_FEATURE_NOTE =
  `\n\n💛 This one's **free for every server right now**. If you'd like to help cover ` +
  `hosting costs, [join the support server](${SUPPORT_SERVER_INVITE}).`;

/**
 * @param {object} [opts]
 * @param {string} [opts.currentPlan] - 'free' | 'support' | 'support_plus', shown at the top when known
 * @param {{usedMinutes:number, limitMinutes:number}} [opts.usage] - VC transcription usage, shown alongside currentPlan
 * @param {Array<{label:string, usedMinutes:number, limitMinutes:number, unlimited:boolean}>} [opts.aiUsage] - per-feature AI access
 * @param {string} [opts.iconURL] - bot avatar for the embed author line
 */
function buildPricingEmbed({ currentPlan = null, usage = null, aiUsage = null, iconURL = null } = {}) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setAuthor({ name: 'Jesus Bot — Plans & Pricing', iconURL: iconURL || undefined })
    .setDescription(
      `${SUPPORT_REASON}\n\n` +
      `For questions or updates, [join the support server](${SUPPORT_SERVER_INVITE}).`
    );

  if (currentPlan) {
    const info = PLAN_INFO[currentPlan] || PLAN_INFO.free;
    let statusLine = `Current plan: **${info.emoji} ${info.name}**`;
    if (usage) {
      statusLine += `  •  VC transcription: **${Number.isFinite(usage.limitMinutes) ? `${usage.usedMinutes}/${usage.limitMinutes} min` : 'unlimited'}**`;
    }
    embed.addFields({ name: '​', value: statusLine });
  }

  if (aiUsage && aiUsage.length) {
    embed.addFields({
      name: '✨  Current access',
      value: aiUsage.map(u => `▸ ${u.label} — **${u.unlimited ? 'unlimited' : `${u.usedMinutes}/${u.limitMinutes} min`}**`).join('\n'),
      inline: false
    });
  }

  embed.addFields(
    {
      name: '🆓  Free for everyone',
      value:
        '▸ AI Chat, AI Moderation & AI Voice — **unlimited**\n' +
        '▸ Voice transcription, Radio & sermon summaries — **unlimited**\n' +
        '▸ Auto-prayer, auto-verse, auto-reflection & image verse cards\n' +
        '▸ Bible quiz, verse detection & moderation',
      inline: false
    }
  );

  return embed;
}

function buildPricingRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Join Support Server')
      .setStyle(ButtonStyle.Link)
      .setURL(SUPPORT_SERVER_INVITE)
      .setEmoji('🛒')
  );
}

module.exports = { buildPricingEmbed, buildPricingRow, SUPPORT_REASON, FREE_FEATURE_NOTE };
