const crypto = require('node:crypto');
const axios = require('axios');
const { SUPPORT_SERVER_ID, TOPGG_VOTE_CHANNEL_ID } = require('../config');

function verifyTopggSignature(rawBody, signatureHeader, secret, now = Date.now()) {
  if (!Buffer.isBuffer(rawBody) || typeof signatureHeader !== 'string' || !secret) return false;

  const match = /^t=(\d+),\s*v1=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  const [, timestamp, signature] = match;
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Math.floor(now / 1000) - timestampSeconds) > 300) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest();
  const received = Buffer.from(signature, 'hex');

  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function createTopggWebhookHandler({
  webhookSecret = process.env.TOPGG_WEBHOOK_SECRET,
  voterRoleId = process.env.TOPGG_VOTER_ROLE_ID,
  botToken = process.env.DISCORD_TOKEN,
  discordClientId = process.env.DISCORD_CLIENT_ID,
  supportServerId = SUPPORT_SERVER_ID,
  voteChannelId = TOPGG_VOTE_CHANNEL_ID,
  axiosClient = axios,
  logger = console
} = {}) {
  return async function handleTopggWebhook(req, res) {
    if (!webhookSecret) {
      logger.error('[Top.gg] Webhook is unavailable: TOPGG_WEBHOOK_SECRET is not configured.');
      return res.status(503).json({ error: 'Top.gg webhook is not configured.' });
    }

    if (!verifyTopggSignature(req.rawBody, req.get('x-topgg-signature'), webhookSecret)) {
      return res.status(401).json({ error: 'Invalid Top.gg webhook signature.' });
    }

    const event = req.body;
    if (!event || typeof event.type !== 'string') {
      return res.status(400).json({ error: 'Invalid Top.gg webhook payload.' });
    }

    if (event.type === 'webhook.test') return res.sendStatus(204);
    if (event.type !== 'vote.create') return res.sendStatus(204);

    const { id: voteId, weight, project, user } = event.data || {};
    if (
      project?.platform !== 'discord' ||
      project.type !== 'bot' ||
      !/^\d{1,25}$/.test(voteId || '') ||
      !Number.isSafeInteger(weight) ||
      weight < 1 ||
      !/^\d{17,20}$/.test(user?.platform_id || '')
    ) {
      return res.status(400).json({ error: 'Invalid Top.gg vote payload.' });
    }

    if (
      !botToken ||
      !discordClientId ||
      !/^\d{17,20}$/.test(voterRoleId || '') ||
      !/^\d{17,20}$/.test(voteChannelId || '')
    ) {
      logger.error('[Top.gg] Vote handling requires Discord credentials, TOPGG_VOTER_ROLE_ID, and a valid Top.gg vote channel in config.js.');
      return res.status(503).json({ error: 'Top.gg vote handling is not configured.' });
    }

    if (project.platform_id !== discordClientId) {
      logger.warn('[Top.gg] Ignored a vote for a different Discord bot project.');
      return res.sendStatus(204);
    }

    const [roleResult, announcementResult] = await Promise.allSettled([
      axiosClient.put(
        `https://discord.com/api/v10/guilds/${supportServerId}/members/${user.platform_id}/roles/${voterRoleId}`,
        null,
        {
          headers: { Authorization: `Bot ${botToken}` },
          timeout: 3500
        }
      ),
      axiosClient.post(
        `https://discord.com/api/v10/channels/${voteChannelId}/messages`,
        {
          content:
            `🎉 <@${user.platform_id}> voted for JesusBot on Top.gg ` +
            `(vote weight: ${weight}). Thank you for your support!`,
          allowed_mentions: { parse: [] },
          nonce: voteId,
          enforce_nonce: true
        },
        {
          headers: { Authorization: `Bot ${botToken}` },
          timeout: 3500
        }
      )
    ]);

    if (roleResult.status === 'fulfilled') {
      logger.log(`[Top.gg] Granted voter role to ${user.platform_id}.`);
    } else if (roleResult.reason.response?.status === 404) {
      logger.warn(`[Top.gg] Voter ${user.platform_id} is not in the support server or the voter role was not found.`);
    } else {
      logger.error('[Top.gg] Failed to grant voter role:', roleResult.reason.message);
      return res.status(503).json({ error: 'Could not grant the Top.gg voter role.' });
    }

    if (announcementResult.status === 'rejected') {
      logger.error('[Top.gg] Failed to announce a vote:', announcementResult.reason.message);
      return res.status(503).json({ error: 'Could not finish Top.gg vote processing.' });
    }

    return res.sendStatus(204);
  };
}

module.exports = { verifyTopggSignature, createTopggWebhookHandler };
