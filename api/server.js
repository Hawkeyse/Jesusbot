// JesusBot Web API — handles OAuth, guild data, and dashboard settings

// Fix DNS for MongoDB Atlas SRV lookups (common on some Windows/networks) —
// this runs as its own process (via `concurrently`), separate from index.js,
// so it needs the same override.
const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const cors = require('cors');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
require('dotenv').config();
const apiEnvValues = require('dotenv').config({
  path: require('node:path').join(__dirname, '.env')
}).parsed || {};
for (const name of ['TOPGG_API_TOKEN', 'TOPGG_WEBHOOK_SECRET', 'TOPGG_VOTER_ROLE_ID']) {
  if (!process.env[name] && apiEnvValues[name]) process.env[name] = apiEnvValues[name];
}
const OpenAI = require('openai');
const {
  generateSalvationPrayer,
  synthesizeSalvationSpeech
} = require('../utils/salvationPrayer');

const app = express();
const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;
const salvationSessions = new Map();
const salvationRequests = new Map();
const salvationSpeechCache = new Map();
const verificationOAuthStates = new Map();
const verificationSessions = new Map();
const VERIFICATION_SESSION_TTL_MS = 10 * 60 * 1000;
const PRODUCTION_WEBSITE_URL = 'https://www.getjesusbot.xyz';
const PRODUCTION_API_URL = PRODUCTION_WEBSITE_URL;

function isLocalUrl(value) {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

function getWebsiteBaseUrl() {
  const configuredUrl = process.env.WEBSITE_URL?.trim();
  if (configuredUrl && !isLocalUrl(configuredUrl)) {
    return configuredUrl.replace(/\/+$/, '');
  }
  if (process.env.VERCEL) return PRODUCTION_WEBSITE_URL;
  return (configuredUrl || 'http://localhost:3199').replace(/\/+$/, '');
}

function getOAuthRedirectUri(configuredUri, callbackPath, localFallback) {
  const configuredUrl = configuredUri?.trim();
  if (configuredUrl && !isLocalUrl(configuredUrl)) return configuredUrl;
  if (process.env.VERCEL) return `${PRODUCTION_API_URL}${callbackPath}`;
  return configuredUrl || localFallback;
}

const VERIFICATION_REDIRECT_URI = getOAuthRedirectUri(
  process.env.DISCORD_VERIFICATION_REDIRECT_URI,
  '/api/verification/callback',
  `http://localhost:${process.env.API_PORT || 3002}/api/verification/callback`
);

// ===== MIDDLEWARE =====
app.use(express.json({
  limit: '12mb',
  verify(req, res, buffer) {
    req.rawBody = Buffer.from(buffer);
  }
}));
const websiteOrigins = new Set([getWebsiteBaseUrl()]);
if (!process.env.VERCEL) {
  for (const port of [3000, 3199]) {
    websiteOrigins.add(`http://localhost:${port}`);
    websiteOrigins.add(`http://127.0.0.1:${port}`);
    websiteOrigins.add(`http://[::1]:${port}`);
  }
}
app.use(cors({ origin: [...websiteOrigins] }));

// ===== CONNECT MONGODB =====
// bufferTimeoutMS must be >= serverSelectionTimeoutMS, otherwise queries issued
// while still connecting fail with a buffering-timeout error before the driver
// even finishes trying to reach the server.
mongoose.set('bufferTimeoutMS', 30000);
mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 15000,
  tls: true
})
  .then(() => console.log('[API] MongoDB connected'))
  .catch(err => console.error('[API] MongoDB error:', err.message));

// ===== LOAD MODELS =====
const Subscription = require('../models/Subscription');
const GuildSettings = require('../models/GuildSettings');
const AutoSettings = require('../models/AutoSettings');
const AivoiceSettings = require('../models/AivoiceSettings');
const RadioSession = require('../models/RadioSession');
const RadioArchive = require('../models/RadioArchive');
const BotGuild = require('../models/BotGuild');
const ModerationSettings = require('../models/ModerationSettings');
const ModerationReview = require('../models/ModerationReview');
const { createRadioStreamRouter } = require('./radioStreams');
const { getUsage } = require('../utils/transcribeUsage');
const { getAllAiUsage, FREE_MINUTES } = require('../utils/aiUsage');
const { getPlan, hasPremiumAccess } = require('../utils/subscription');
const { createTopggWebhookHandler } = require('./topggWebhook');

app.use(createRadioStreamRouter({ RadioSession, RadioArchive }));

// ===== DISCORD OAUTH CONSTANTS =====
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const BOT_INVITE_PERMISSIONS = new PermissionsBitField([
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AddReactions,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.UseVAD
]).bitfield.toString();
const REDIRECT_URI = getOAuthRedirectUri(
  process.env.DISCORD_REDIRECT_URI,
  '/api/auth/callback',
  `http://localhost:${process.env.API_PORT || 3002}/api/auth/callback`
);

// Validate OAuth config
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.warn('[API] ⚠️  DISCORD_CLIENT_ID or DISCORD_CLIENT_SECRET not set in .env');
  console.warn('[API] OAuth login will not work until these are configured');
  console.warn('[API] See INTEGRATION_SETUP.md for instructions');
}

app.post('/api/topgg/webhook', createTopggWebhookHandler({
  webhookSecret: process.env.TOPGG_WEBHOOK_SECRET,
  voterRoleId: process.env.TOPGG_VOTER_ROLE_ID,
  botToken: process.env.DISCORD_TOKEN,
  discordClientId: CLIENT_ID,
  axiosClient: axios
}));

// ===== HELPERS =====
// Auth is stateless: the browser holds the Discord access token (from the
// OAuth callback redirect) and sends it back as a Bearer token on every
// request, instead of a server-side session cookie. A cookie would have to
// cross origins (the site and this API are always on different ports/domains),
// which SameSite/Secure cookie rules make unreliable across browsers — this
// sidesteps that entirely.
function getBearerToken(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  return match ? match[1] : null;
}

async function getDiscordUser(accessToken) {
  try {
    const res = await axios.get('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    return res.data;
  } catch (err) {
    console.error('[API] Failed to fetch Discord user:', err.message);
    return null;
  }
}

function verificationWebsiteUrl(path) {
  return `${getWebsiteBaseUrl()}/${path}`;
}

    function getAccountCreatedAt(userId) {
      const snowflake = BigInt(userId);
      return new Date(Number((snowflake >> 22n) + 1420070400000n));
    }

    async function getGuildBotRoleData(guildId) {
      const botAuth = { headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` } };
      const [rolesResponse, botUserResponse] = await Promise.all([
        axios.get(`https://discord.com/api/v10/guilds/${guildId}/roles`, botAuth),
        axios.get('https://discord.com/api/v10/users/@me', botAuth)
      ]);
      const memberResponse = await axios.get(
        `https://discord.com/api/v10/guilds/${guildId}/members/${botUserResponse.data.id}`,
        botAuth
      );
      const roles = rolesResponse.data;
      const botRoleIds = new Set(memberResponse.data.roles);
      const botRoles = roles.filter(role => botRoleIds.has(role.id));
      const highestBotRolePosition = Math.max(0, ...botRoles.map(role => role.position));
      const everyoneRole = roles.find(role => role.id === guildId);
      const botPermissions = [everyoneRole, ...botRoles].filter(Boolean)
        .reduce((permissions, role) => permissions | BigInt(role.permissions), 0n);
      const hasManageRoles = (botPermissions & (1n << 28n)) !== 0n;

      return {
        roles,
        highestBotRolePosition,
        canManageRoles: hasManageRoles || (botPermissions & (1n << 3n)) !== 0n
      };
    }

    function isVerificationRoleManageable(role, guildId, roleData) {
      return role &&
        role.id !== guildId &&
        !role.managed &&
        role.position < roleData.highestBotRolePosition;
    }

    // Public verification metadata contains only the Google site key, never its secret.
    app.get('/api/verification/:guildId', async (req, res) => {
      if (!/^\d{17,20}$/.test(req.params.guildId)) {
        return res.status(400).json({ error: 'A valid server is required.' });
      }
      try {
        const settings = await ModerationSettings.findOne({ guildId: req.params.guildId });
        if (!settings?.verificationEnabled) {
          return res.status(404).json({ error: 'Verification is not enabled for this server.' });
        }
        if (!process.env.RECAPTCHA_SITE_KEY || !process.env.RECAPTCHA_SECRET_KEY) {
          return res.status(503).json({ error: 'Verification is not fully configured yet.' });
        }
        const botGuild = await BotGuild.findOne({ guildId: req.params.guildId });
        if (!botGuild) {
          return res.status(404).json({ error: 'JesusBot is no longer in this server.' });
        }
        return res.json({
          guildId: req.params.guildId,
          guildName: botGuild.name,
          siteKey: process.env.RECAPTCHA_SITE_KEY
        });
      } catch (error) {
        console.error('[API] Failed to load verification metadata:', error.message);
        return res.status(500).json({ error: 'Could not load verification settings.' });
      }
    });

    app.get('/api/verification/login', (req, res) => {
      const guildId = typeof req.query.guildId === 'string' ? req.query.guildId : '';
      if (!/^\d{17,20}$/.test(guildId)) {
        return res.status(400).send('A valid server is required to begin verification.');
      }
      if (!CLIENT_ID || !CLIENT_SECRET) {
        return res.status(503).send('Discord sign-in is not configured on this server.');
      }

      for (const [key, value] of verificationOAuthStates) {
        if (value.expiresAt <= Date.now()) verificationOAuthStates.delete(key);
      }
      if (verificationOAuthStates.size >= 10000) {
        return res.status(503).send('Verification is busy. Please try again shortly.');
      }
      const state = crypto.randomBytes(24).toString('hex');
      verificationOAuthStates.set(state, { guildId, expiresAt: Date.now() + VERIFICATION_SESSION_TTL_MS });

      const params = new URLSearchParams({
        client_id: CLIENT_ID,
        redirect_uri: VERIFICATION_REDIRECT_URI,
        response_type: 'code',
        scope: 'identify',
        state
      });
      return res.redirect(`https://discord.com/api/oauth2/authorize?${params}`);
    });

    app.get('/api/verification/callback', async (req, res) => {
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const oauthState = verificationOAuthStates.get(state);
      verificationOAuthStates.delete(state);
      if (!oauthState || oauthState.expiresAt <= Date.now()) {
        return res.status(400).send('This verification link expired. Please start again from the server.');
      }
      if (req.query.error || typeof req.query.code !== 'string') {
        return res.redirect(`${verificationWebsiteUrl('verification.html')}?guildId=${encodeURIComponent(oauthState.guildId)}&error=discord`);
      }

      try {
        const tokenResponse = await axios.post('https://discord.com/api/oauth2/token',
          new URLSearchParams({
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            code: req.query.code,
            grant_type: 'authorization_code',
            redirect_uri: VERIFICATION_REDIRECT_URI
          }),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );
        const user = await getDiscordUser(tokenResponse.data.access_token);
        if (!user?.id) {
          return res.status(401).send('Discord could not confirm your account. Please try again.');
        }

        const settings = await ModerationSettings.findOne({ guildId: oauthState.guildId });
        if (!settings?.verificationEnabled || !settings.verificationRoleId) {
          return res.status(400).send('Verification is not enabled for this server.');
        }
        const botAuth = { headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` } };
        await axios.get(
          `https://discord.com/api/v10/guilds/${oauthState.guildId}/members/${user.id}`,
          botAuth
        );

        for (const [key, value] of verificationSessions) {
          if (value.expiresAt <= Date.now()) verificationSessions.delete(key);
        }
        if (verificationSessions.size >= 10000) {
          return res.status(503).send('Verification is busy. Please try again shortly.');
        }
        const sessionToken = crypto.randomBytes(32).toString('hex');
        verificationSessions.set(sessionToken, {
          guildId: oauthState.guildId,
          userId: user.id,
          accountCreatedAt: getAccountCreatedAt(user.id),
          expiresAt: Date.now() + VERIFICATION_SESSION_TTL_MS,
          attempts: 0
        });
        return res.redirect(`${verificationWebsiteUrl('verification.html')}?guildId=${encodeURIComponent(oauthState.guildId)}#session=${sessionToken}`);
      } catch (error) {
        if (error.response?.status === 404) {
          return res.status(403).send('You must join the server before completing verification.');
        }
        console.error('[API] Verification sign-in failed:', error.response?.data || error.message);
        return res.status(502).send('Could not confirm your Discord membership. Please try again later.');
      }
    });

    app.post('/api/verification/complete', async (req, res) => {
      const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : '';
      const captchaToken = typeof req.body?.captchaToken === 'string' ? req.body.captchaToken : '';
      const session = verificationSessions.get(sessionToken);
      if (!session || session.expiresAt <= Date.now()) {
        verificationSessions.delete(sessionToken);
        return res.status(401).json({ error: 'This verification session expired. Start again from the server.' });
      }
      if (!captchaToken) {
        return res.status(400).json({ error: 'Complete the “I’m not a robot” checkbox first.' });
      }
      if (session.attempts >= 5) {
        verificationSessions.delete(sessionToken);
        return res.status(429).json({ error: 'Too many attempts. Start verification again from the server.' });
      }
      session.attempts += 1;

      try {
        const settings = await ModerationSettings.findOne({ guildId: session.guildId });
        if (!settings?.verificationEnabled || !settings.verificationRoleId) {
          verificationSessions.delete(sessionToken);
          return res.status(403).json({ error: 'Verification has been disabled for this server.' });
        }
        if (!process.env.RECAPTCHA_SITE_KEY || !process.env.RECAPTCHA_SECRET_KEY) {
          return res.status(503).json({ error: 'Verification is not fully configured on the server.' });
        }

        const captchaResponse = await axios.post(
          'https://www.google.com/recaptcha/api/siteverify',
          new URLSearchParams({
            secret: process.env.RECAPTCHA_SECRET_KEY,
            response: captchaToken
          }),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );
        const configuredHost = new URL(getWebsiteBaseUrl()).hostname;
        if (!captchaResponse.data.success || captchaResponse.data.hostname !== configuredHost) {
          return res.status(400).json({ error: 'The CAPTCHA could not be verified. Please try again.' });
        }

        const botAuth = { headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` } };
        const memberResponse = await axios.get(
          `https://discord.com/api/v10/guilds/${session.guildId}/members/${session.userId}`,
          botAuth
        );
        if (!memberResponse.data.roles.includes(settings.verificationRoleId)) {
          await axios.put(
            `https://discord.com/api/v10/guilds/${session.guildId}/members/${session.userId}/roles/${settings.verificationRoleId}`,
            {},
            botAuth
          );
        }

        const accountAgeMs = Date.now() - session.accountCreatedAt.getTime();
        if (settings.reviewNewAccounts && accountAgeMs < settings.minimumAccountAgeDays * 86400000) {
          await ModerationReview.findOneAndUpdate(
            { guildId: session.guildId, userId: session.userId, status: 'open' },
            {
              $setOnInsert: {
                guildId: session.guildId,
                userId: session.userId,
                accountCreatedAt: session.accountCreatedAt,
                verifiedAt: new Date(),
                status: 'open'
              }
            },
            { upsert: true, new: true }
          );
        }

        verificationSessions.delete(sessionToken);
        return res.json({ verified: true, message: 'Verification complete. You can return to Discord.' });
      } catch (error) {
        if (error.response?.status === 404) {
          verificationSessions.delete(sessionToken);
          return res.status(403).json({ error: 'You must remain in the server while verifying.' });
        }
        if (error.response?.status === 403) {
          return res.status(503).json({ error: 'The bot needs Manage Roles, and its highest role must be above the Verified role.' });
        }
        console.error('[API] Verification completion failed:', error.response?.data || error.message);
        return res.status(502).json({ error: 'Could not complete verification right now. Please try again.' });
      }
    });
// Strips undefined values so a $set update never overwrites a field the
// caller didn't send.
function pickDefined(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

// "HH:MM" (UTC) -> node-cron expression, matching how the /autoprayer and
// /autoreflection commands derive their own cron strings.
function timeToCron(hhmm) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm || '');
  if (!match) return null;
  return `${parseInt(match[2], 10)} ${parseInt(match[1], 10)} * * *`;
}

// Posts a message to a Discord channel using the bot's own token — used to
// announce dashboard-driven settings changes in the channel they affect,
// same as the slash commands already announce their own changes.
async function sendDiscordMessage(channelId, payload) {
  if (!channelId) return;
  try {
    await axios.post(`https://discord.com/api/v10/channels/${channelId}/messages`, payload, {
      headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` }
    });
  } catch (err) {
    console.error('[API] Failed to post dashboard announcement:', err.response?.data || err.message);
  }
}

// Discord's /users/@me/guilds endpoint has a tight rate limit, and nearly
// every route below calls getDiscordUserGuilds() again just to re-check admin
// status. A simple time-based cache isn't enough on its own: selecting a
// server fires getGuild()+getGuildChannels() in parallel, so two calls can
// land before either has a chance to populate the cache — a "thundering
// herd" that 429s Discord even with caching. Fix: coalesce concurrent
// requests for the same token into a single in-flight promise, cache
// successes briefly, and honor Discord's own Retry-After on a 429 instead of
// immediately hammering it again.
const guildsCache = new Map();        // accessToken -> { guilds, expiresAt }
const guildsInFlight = new Map();     // accessToken -> Promise (in-progress fetch)
const guildsCooldownUntil = new Map(); // accessToken -> timestamp (Discord-imposed backoff)
const GUILDS_CACHE_TTL_MS = 60_000;

async function getDiscordUserGuilds(accessToken) {
  const cached = guildsCache.get(accessToken);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.guilds;
  }

  const cooldownUntil = guildsCooldownUntil.get(accessToken);
  if (cooldownUntil && cooldownUntil > Date.now()) {
    // Still inside a Discord-imposed rate-limit window — don't add fuel to the fire.
    return cached ? cached.guilds : [];
  }

  if (guildsInFlight.has(accessToken)) {
    return guildsInFlight.get(accessToken);
  }

  const fetchPromise = (async () => {
    try {
      const res = await axios.get('https://discord.com/api/v10/users/@me/guilds', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      guildsCache.set(accessToken, { guilds: res.data, expiresAt: Date.now() + GUILDS_CACHE_TTL_MS });
      guildsCooldownUntil.delete(accessToken);
      return res.data;
    } catch (err) {
      if (err.response?.status === 429) {
        const retryAfterSec = parseFloat(err.response.headers['retry-after']) || 5;
        guildsCooldownUntil.set(accessToken, Date.now() + retryAfterSec * 1000);
        console.error(`[API] Discord rate-limited /users/@me/guilds — backing off ${retryAfterSec}s`);
      } else {
        console.error('[API] Failed to fetch Discord guilds:', err.message);
      }
      // Rather than fail the whole dashboard, fall back to the last known-good list.
      return cached ? cached.guilds : [];
    } finally {
      guildsInFlight.delete(accessToken);
    }
  })();

  guildsInFlight.set(accessToken, fetchPromise);
  return fetchPromise;
}

// Discord's `permissions` bitfield is role-based and does not reliably include
// ADMINISTRATOR for a guild owner unless they hold an explicit admin role —
// ownership is a separate `owner` boolean on the guild object.
function isGuildAdmin(guild) {
  if (!guild) return false;
  if (guild.owner === true) return true;
  const permissions = parseInt(guild.permissions);
  return (permissions & 8) === 8;
}

// ===== ROUTES =====

// Login endpoint — redirect to Discord
app.get('/api/auth/login', (req, res) => {
  console.log('[API] Login request received');
  
  // Validate OAuth credentials
  if (!CLIENT_ID) {
    console.error('[API] DISCORD_CLIENT_ID not configured');
    return res.status(500).json({ 
      error: 'OAuth not configured',
      message: 'DISCORD_CLIENT_ID is missing from .env file',
      instruction: 'See INTEGRATION_SETUP.md for setup steps'
    });
  }
  
  if (!CLIENT_SECRET) {
    console.error('[API] DISCORD_CLIENT_SECRET not configured');
    return res.status(500).json({ 
      error: 'OAuth not configured',
      message: 'DISCORD_CLIENT_SECRET is missing from .env file',
      instruction: 'See INTEGRATION_SETUP.md for setup steps'
    });
  }

  try {
    const scopes = ['identify', 'guilds'].join(' ');
    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: scopes
    });
    
    const url = `https://discord.com/api/oauth2/authorize?${params}`;
    console.log('[API] Redirecting to Discord OAuth:', url.replace(CLIENT_ID, '***'));
    res.redirect(url);
  } catch (err) {
    console.error('[API] Login endpoint error:', err.message);
    res.status(500).json({ error: 'Failed to initiate login', details: err.message });
  }
});

app.get('/api/bot/invite', (req, res) => {
  if (!CLIENT_ID) {
    return res.status(503).json({ error: 'The JesusBot invite link is not configured.' });
  }

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    permissions: BOT_INVITE_PERMISSIONS,
    scope: 'bot applications.commands'
  });
  return res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

// OAuth callback
app.get('/api/auth/callback', async (req, res) => {
  const { code, error, error_description } = req.query;
  
  // Handle Discord errors
  if (error) {
    console.error('[API] Discord OAuth error:', error, error_description);
    const errorMsg = error === 'invalid_scope' 
      ? 'Invalid scopes - make sure "identify" and "guilds" are enabled in Discord Developer Portal'
      : error === 'invalid_grant'
      ? 'Authorization code expired or invalid - try logging in again'
      : error_description || error;
    
    return res.status(400).send(`
      <html>
        <head><title>Login Error</title></head>
        <body style="font-family: sans-serif; padding: 40px; text-align: center;">
          <h1>❌ Login Failed</h1>
          <p><strong>${error}</strong></p>
          <p>${errorMsg}</p>
          <p><a href="${getWebsiteBaseUrl()}">Go back to website</a></p>
        </body>
      </html>
    `);
  }
  
  if (!code) {
    console.error('[API] No authorization code received');
    return res.status(400).json({ error: 'No authorization code provided' });
  }

  try {
    console.log('[API] Exchanging code for token...');
    
    // Exchange code for token
    const tokenRes = await axios.post('https://discord.com/api/oauth2/token',
      new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        code,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
        scope: 'identify guilds'
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    // Discord's access token is what the dashboard uses as its own bearer
    // token going forward — the refresh token isn't needed since we don't
    // keep a server-side session to refresh.
    const { access_token } = tokenRes.data;
    console.log('[API] Token received successfully');

    // Get user
    const user = await getDiscordUser(access_token);
    if (!user) {
      console.error('[API] Failed to fetch user data');
      return res.status(401).json({ error: 'Failed to fetch user' });
    }

    console.log('[API] User authenticated:', user.username);

    // Keep the access token in the URL fragment so it is not sent to the
    // static-site host's request logs or included in referrer headers.
    // The frontend stores it for the tab and immediately removes the fragment.
    res.redirect(`${getWebsiteBaseUrl()}/dashboard.html#token=${encodeURIComponent(access_token)}`);
  } catch (err) {
    console.error('[API] OAuth token exchange failed:', err.response?.data || err.message);
    
    const errorDetail = err.response?.data?.error_description || err.message;
    
    return res.status(500).send(`
      <html>
        <head><title>OAuth Error</title></head>
        <body style="font-family: sans-serif; padding: 40px; text-align: center;">
          <h1>❌ OAuth Error</h1>
          <p><strong>${errorDetail}</strong></p>
          <p>Check the server console for more details.</p>
          <p><a href="${getWebsiteBaseUrl()}">Go back to website</a></p>
        </body>
      </html>
    `);
  }
});

app.post('/api/salvation/prayer', async (req, res) => {
  if (!openai) {
    return res.status(503).json({ error: 'AI prayer generation is not configured on this server.' });
  }

  const now = Date.now();
  for (const [sessionId, session] of salvationSessions) {
    if (session.expiresAt <= now) salvationSessions.delete(sessionId);
  }
  for (const [ip, request] of salvationRequests) {
    if (now - request.startedAt >= 10 * 60 * 1000) salvationRequests.delete(ip);
  }

  const request = salvationRequests.get(req.ip) || { startedAt: now, count: 0 };
  if (request.count >= 20) {
    return res.status(429).json({ error: 'Please wait a little before requesting another prayer.' });
  }
  request.count += 1;
  salvationRequests.set(req.ip, request);
  if (salvationRequests.size > 10000) {
    salvationRequests.delete(salvationRequests.keys().next().value);
  }

  try {
    const prayer = await generateSalvationPrayer(openai);
    const sessionId = crypto.randomUUID();
    const allowedSpeech = new Set([
      ...prayer.steps.map(step => step.sentence),
      prayer.prayerForYou
    ]);
    salvationSessions.set(sessionId, { allowedSpeech, expiresAt: now + 30 * 60 * 1000 });
    if (salvationSessions.size > 1000) {
      const oldestSessionId = salvationSessions.keys().next().value;
      salvationSessions.delete(oldestSessionId);
    }
    return res.json({ ...prayer, sessionId });
  } catch (error) {
    console.error('[API] Failed to generate salvation prayer:', error.message);
    return res.status(502).json({ error: 'Could not prepare your prayer right now. Please try again.' });
  }
});

app.post('/api/salvation/speech', async (req, res) => {
  if (!openai) {
    return res.status(503).json({ error: 'AI speech is not configured on this server.' });
  }

  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const session = salvationSessions.get(sessionId);
  if (!session || session.expiresAt <= Date.now()) {
    if (session) salvationSessions.delete(sessionId);
    return res.status(401).json({ error: 'This prayer session has expired. Please start again.' });
  }
  if (!session.allowedSpeech.has(text)) {
    return res.status(400).json({ error: 'Speech text must belong to this prayer.' });
  }

  try {
    let audio = salvationSpeechCache.get(text);
    if (!audio) {
      audio = await synthesizeSalvationSpeech(openai, text);
      salvationSpeechCache.set(text, audio);
      if (salvationSpeechCache.size > 200) {
        salvationSpeechCache.delete(salvationSpeechCache.keys().next().value);
      }
    }
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'private, no-store');
    return res.send(audio);
  } catch (error) {
    console.error('[API] Failed to synthesize salvation prayer:', error.message);
    return res.status(502).json({ error: 'Could not prepare the spoken prayer right now.' });
  }
});

// Get current user
app.get('/api/auth/me', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  const user = await getDiscordUser(accessToken);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  res.json(user);
});

app.post('/api/transcribe/audio', async (req, res) => {
  if (!openai) {
    return res.status(503).json({ error: 'Transcription is not configured.' });
  }

  const { audio, mimeType } = req.body || {};
  if (typeof audio !== 'string' || !audio) {
    return res.status(400).json({ error: 'Audio data is required.' });
  }

  let buffer;
  try {
    buffer = Buffer.from(audio, 'base64');
  } catch {
    return res.status(400).json({ error: 'Audio data is invalid.' });
  }
  if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
    return res.status(400).json({ error: 'Audio chunk is too large.' });
  }

  const extensionByMime = {
    'audio/webm': 'webm',
    'audio/webm;codecs=opus': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav'
  };
  const extension = extensionByMime[String(mimeType).split(';')[0].trim()] ||
    extensionByMime[String(mimeType).trim()] ||
    'webm';
  const tempPath = path.join(os.tmpdir(), `jesusbot-${crypto.randomUUID()}.${extension}`);

  try {
    await fs.promises.writeFile(tempPath, buffer);
    const transcription = await openai.audio.transcriptions.create({
      file: fs.createReadStream(tempPath),
      model: 'gpt-4o-transcribe',
      language: 'en',
      temperature: 0
    });
    return res.json({ text: String(transcription.text || '').trim() });
  } catch (error) {
    console.error('[API] Browser audio transcription failed:', error.message);
    return res.status(502).json({ error: 'Could not transcribe this audio chunk.' });
  } finally {
    await fs.promises.unlink(tempPath).catch(() => {});
  }
});

app.post('/api/transcribe/analyze', async (req, res) => {
  if (!openai) {
    return res.status(503).json({ error: 'Transcript analysis is not configured.' });
  }

  const text = String(req.body?.text || '').trim();
  if (text.length < 25) {
    return res.json({ christianContent: false, references: [], keyPoints: [], clarity: null });
  }
  if (text.length > 12000) {
    return res.status(400).json({ error: 'Transcript is too long.' });
  }

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Analyze a live transcript. Return valid JSON with exactly these fields: christianContent (boolean), references (array of exact Bible references mentioned or clearly supported by the text), keyPoints (array of 3 concise key points), clarity (object with status: "clear", "mostly-clear", or "needs-revision", and message: one short natural sentence). Do not invent passages or references. For non-Christian, secular, or unrelated text, christianContent must be false and references must be []. Key points must describe what the speaker is saying. Keep each key point concise.'
        },
        { role: 'user', content: text }
      ]
    });
    const parsed = JSON.parse(response.choices[0]?.message?.content || '{}');
    return res.json({
      christianContent: parsed.christianContent === true,
      references: Array.isArray(parsed.references) ? parsed.references.slice(0, 6).map(String) : [],
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 3).map(String) : [],
      clarity: parsed.clarity && typeof parsed.clarity === 'object'
        ? {
            status: ['clear', 'mostly-clear', 'needs-revision'].includes(parsed.clarity.status)
              ? parsed.clarity.status
              : 'mostly-clear',
            message: String(parsed.clarity.message || 'The main idea is understandable.')
          }
        : null
    });
  } catch (error) {
    console.error('[API] Transcript analysis failed:', error.message);
    return res.status(502).json({ error: 'Could not analyze the transcript.' });
  }
});

// Logout — there's no server-side session to tear down (auth is a bearer
// token the browser holds), so this just gives the client a clean endpoint
// to call before it clears its own stored token.
app.get('/api/auth/logout', (req, res) => {
  res.json({ message: 'Logged out' });
});

// Get user guilds
app.get('/api/guilds', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const guilds = await getDiscordUserGuilds(accessToken);
    console.log(`[API] Discord returned ${guilds.length} guild(s) for this user:`,
      guilds.map(g => `${g.name} (perms=${g.permissions})`));

    // Filter: only show guilds where user is admin (or owner)
    const adminGuilds = guilds.filter(isGuildAdmin);
    console.log(`[API] ${adminGuilds.length} of those have Administrator permission (or ownership):`,
      adminGuilds.map(g => g.name));

    // Filter further: only guilds JesusBot is actually in (tracked via BotGuild,
    // kept in sync by the guildCreate/guildDelete events in events/)
    const botGuildDocs = await BotGuild.find({ guildId: { $in: adminGuilds.map(g => g.id) } });
    const botGuildMap = new Map(botGuildDocs.map(bg => [bg.guildId, bg]));
    const availableGuilds = adminGuilds.filter(g => botGuildMap.has(g.id));
    console.log(`[API] ${availableGuilds.length} of those have JesusBot added:`,
      availableGuilds.map(g => g.name));

    // Enrich with bot subscription data — batched with $in instead of one
    // findOne per guild per model, so this stays 4 queries regardless of how
    // many guilds are being shown.
    const guildIds = availableGuilds.map(g => g.id);
    const [subs, settingsList, autoSettingsList, aivoiceSettingsList] = await Promise.all([
      Subscription.find({ guildId: { $in: guildIds } }),
      GuildSettings.find({ guildId: { $in: guildIds } }),
      AutoSettings.find({ guildId: { $in: guildIds } }),
      AivoiceSettings.find({ guildId: { $in: guildIds } })
    ]);
    const subMap = new Map(subs.map(s => [s.guildId, s]));
    const settingsMap = new Map(settingsList.map(s => [s.guildId, s]));
    const autoSettingsMap = new Map(autoSettingsList.map(s => [s.guildId, s]));
    const aivoiceSettingsMap = new Map(aivoiceSettingsList.map(s => [s.guildId, s]));

    const enriched = availableGuilds.map(guild => ({
      ...guild,
      iconURL: botGuildMap.get(guild.id).iconURL,
      subscription: subMap.get(guild.id) || { plan: 'free', expiresAt: null },
      settings: settingsMap.get(guild.id) || {},
      autoSettings: autoSettingsMap.get(guild.id) || {},
      aivoiceSettings: aivoiceSettingsMap.get(guild.id) || {}
    }));

    res.json(enriched);
  } catch (err) {
    console.error('[API] Error fetching guilds:', err.message);
    res.status(500).json({ error: 'Failed to fetch guilds' });
  }
});

// Read-only Radio status for a server dashboard. Only server administrators
// can see the live topic and participant count.
app.get('/api/guilds/:guildId/radio', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(item => item.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    if (quoteFormat === 'canvas' && !hasPremiumAccess(await getPlan(guildId))) {
      return res.status(403).json({ error: 'Image verse cards require a Support or Support Plus plan' });
    }

    const session = await RadioSession.findOne({
      guildId,
      expiresAt: { $gt: new Date() }
    }).select('topic voiceChannelName participantCount startedAt');

    if (!session) return res.json({ active: false });

    res.json({
      active: true,
      topic: session.topic,
      voiceChannelName: session.voiceChannelName,
      participantCount: session.participantCount,
      startedAt: session.startedAt
    });
  } catch (err) {
    console.error('[API] Error fetching Radio status:', err.message);
    res.status(500).json({ error: 'Failed to fetch Radio status' });
  }
});

// Get guild details
app.get('/api/guilds/:guildId', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;

    // Verify user is admin of this guild
    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(g => g.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    // Verify JesusBot is actually in this guild
    const botGuild = await BotGuild.findOne({ guildId });
    if (!botGuild) {
      return res.status(404).json({ error: 'JesusBot is not in this server' });
    }

    // Fetch all settings + voice transcription and AI minute usage in parallel
    const [sub, settings, autoSettings, aivoiceSettings, usage, aiUsage] = await Promise.all([
      Subscription.findOne({ guildId }),
      GuildSettings.findOne({ guildId }),
      AutoSettings.findOne({ guildId }),
      AivoiceSettings.findOne({ guildId }),
      getUsage(guildId),
      getAllAiUsage(guildId)
    ]);

    res.json({
      guildId,
      name: guild.name,
      icon: guild.icon,
      iconURL: botGuild.iconURL,
      subscription: sub || { plan: 'free', expiresAt: null },
      settings: settings || {},
      autoSettings: autoSettings || {},
      aivoiceSettings: aivoiceSettings || {},
      botGuild: botGuild || {},
      usage: { limitMinutes: usage.limitMinutes, usedMinutes: usage.usedMinutes, remainingMinutes: usage.remainingMinutes },
      // Unmetered limits are sent as null because JSON cannot represent Infinity.
      aiUsage: aiUsage.map(u => ({
        feature: u.feature,
        label: u.label,
        usedMinutes: u.usedMinutes,
        limitMinutes: u.unlimited ? null : u.limitMinutes,
        remainingMinutes: u.unlimited ? null : u.remainingMinutes,
        unlimited: u.unlimited
      })),
      aiFreeMinutes: FREE_MINUTES
    });
  } catch (err) {
    console.error('[API] Error fetching guild:', err.message);
    res.status(500).json({ error: 'Failed to fetch guild details' });
  }
});

// Get a guild's real text & voice channels (for settings dropdowns) — this
// needs the bot's own token, since the OAuth `guilds` scope only lists which
// servers the user belongs to, not their channels.
app.get('/api/guilds/:guildId/channels', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;

    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(g => g.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const botGuild = await BotGuild.findOne({ guildId });
    if (!botGuild) {
      return res.status(404).json({ error: 'JesusBot is not in this server' });
    }

    const botAuthHeader = { headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` } };
    const [channelsRes, rolesRes] = await Promise.all([
      axios.get(`https://discord.com/api/v10/guilds/${guildId}/channels`, botAuthHeader),
      axios.get(`https://discord.com/api/v10/guilds/${guildId}/roles`, botAuthHeader)
    ]);

    // Discord channel types: 0 = text, 5 = announcement, 2 = voice, 13 = stage
    const byPosition = (a, b) => a.position - b.position;
    const textChannels = channelsRes.data
      .filter(c => c.type === 0 || c.type === 5)
      .sort(byPosition)
      .map(c => ({ id: c.id, name: c.name }));
    const voiceChannels = channelsRes.data
      .filter(c => c.type === 2 || c.type === 13)
      .sort(byPosition)
      .map(c => ({ id: c.id, name: c.name }));
    // @everyone shares the guild's own ID and isn't a pingable "role" choice here
    const roles = rolesRes.data
      .filter(r => r.name !== '@everyone')
      .sort((a, b) => b.position - a.position)
      .map(r => ({ id: r.id, name: r.name }));

    res.json({ textChannels, voiceChannels, roles });
  } catch (err) {
    console.error('[API] Error fetching channels:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch channels' });
  }
});

app.get('/api/guilds/:guildId/moderation', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const guilds = await getDiscordUserGuilds(accessToken);
    if (!isGuildAdmin(guilds.find(guild => guild.id === guildId))) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!await BotGuild.findOne({ guildId })) {
      return res.status(404).json({ error: 'JesusBot is not in this server.' });
    }

    const [settings, roleData] = await Promise.all([
      ModerationSettings.findOne({ guildId }),
      getGuildBotRoleData(guildId)
    ]);
    const roles = roleData.roles
      .filter(role => isVerificationRoleManageable(role, guildId, roleData))
      .filter(role => (BigInt(role.permissions) & (1n << 3n)) === 0n)
      .sort((a, b) => b.position - a.position)
      .map(role => ({ id: role.id, name: role.name }));

    return res.json({
      settings: settings || {
        verificationEnabled: false,
        verificationRoleId: '',
        reviewNewAccounts: false,
        minimumAccountAgeDays: 7
      },
      roles,
      canManageRoles: roleData.canManageRoles,
      recaptchaConfigured: Boolean(process.env.RECAPTCHA_SITE_KEY && process.env.RECAPTCHA_SECRET_KEY)
    });
  } catch (error) {
    console.error('[API] Failed to load moderation settings:', error.response?.data || error.message);
    return res.status(502).json({ error: 'Could not load roles and moderation settings.' });
  }
});

app.put('/api/guilds/:guildId/moderation', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const guilds = await getDiscordUserGuilds(accessToken);
    if (!isGuildAdmin(guilds.find(guild => guild.id === guildId))) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!await BotGuild.findOne({ guildId })) {
      return res.status(404).json({ error: 'JesusBot is not in this server.' });
    }

    const {
      verificationEnabled,
      verificationRoleId,
      reviewNewAccounts,
      minimumAccountAgeDays
    } = req.body || {};
    if (
      typeof verificationEnabled !== 'boolean' ||
      typeof reviewNewAccounts !== 'boolean' ||
      !Number.isInteger(minimumAccountAgeDays) ||
      minimumAccountAgeDays < 1 ||
      minimumAccountAgeDays > 90
    ) {
      return res.status(400).json({ error: 'Choose valid verification and account-review settings.' });
    }
    if (verificationEnabled && typeof verificationRoleId !== 'string') {
      return res.status(400).json({ error: 'Select the Verified role before enabling verification.' });
    }
    if (verificationEnabled && (!process.env.RECAPTCHA_SITE_KEY || !process.env.RECAPTCHA_SECRET_KEY)) {
      return res.status(400).json({ error: 'Configure RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY on the server before enabling verification.' });
    }

    const roleData = await getGuildBotRoleData(guildId);
    if (verificationEnabled && !roleData.canManageRoles) {
      return res.status(400).json({ error: 'Give JesusBot the Manage Roles permission before enabling verification.' });
    }
    if (verificationEnabled) {
      const selectedRole = roleData.roles.find(role => role.id === verificationRoleId);
      if (
        !isVerificationRoleManageable(selectedRole, guildId, roleData) ||
        (BigInt(selectedRole.permissions) & (1n << 3n)) !== 0n
      ) {
        return res.status(400).json({ error: 'Choose a non-managed Verified role below JesusBot’s highest role.' });
      }
    }

    const settings = await ModerationSettings.findOneAndUpdate(
      { guildId },
      {
        $set: {
          verificationEnabled,
          verificationRoleId: verificationRoleId || null,
          reviewNewAccounts,
          minimumAccountAgeDays
        }
      },
      { upsert: true, new: true, runValidators: true }
    );
    return res.json({ settings });
  } catch (error) {
    console.error('[API] Failed to save moderation settings:', error.response?.data || error.message);
    return res.status(502).json({ error: 'Could not save moderation settings.' });
  }
});

app.get('/api/guilds/:guildId/moderation/reviews', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const guilds = await getDiscordUserGuilds(accessToken);
    if (!isGuildAdmin(guilds.find(guild => guild.id === guildId))) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    const reviews = await ModerationReview.find({ guildId, status: 'open' })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('userId accountCreatedAt verifiedAt createdAt');
    return res.json(reviews);
  } catch (error) {
    console.error('[API] Failed to load moderation reviews:', error.message);
    return res.status(500).json({ error: 'Could not load the review queue.' });
  }
});

app.patch('/api/guilds/:guildId/moderation/reviews/:reviewId', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId, reviewId } = req.params;
    const guilds = await getDiscordUserGuilds(accessToken);
    if (!isGuildAdmin(guilds.find(guild => guild.id === guildId))) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    const review = await ModerationReview.findOneAndUpdate(
      { _id: reviewId, guildId, status: 'open' },
      { $set: { status: 'reviewed' } },
      { new: true }
    );
    if (!review) {
      return res.status(404).json({ error: 'This review item is no longer open.' });
    }
    return res.json({ reviewed: true });
  } catch (error) {
    console.error('[API] Failed to update moderation review:', error.message);
    return res.status(500).json({ error: 'Could not update the review item.' });
  }
});

// Update guild settings
app.put('/api/guilds/:guildId/settings', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const { modLogChannelId, aiChatChannelId } = req.body;

    // Verify authorization
    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(g => g.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    // Update
    const settings = await GuildSettings.findOneAndUpdate(
      { guildId },
      { $set: pickDefined({ modLogChannelId, aiChatChannelId }) },
      { upsert: true, new: true }
    );

    res.json(settings);
  } catch (err) {
    console.error('[API] Error updating settings:', err.message);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// Update auto settings (prayer, verse/"quote", Daily Light, reflection) —
// field names and cron derivation here must match the related commands exactly,
// since utils/scheduler.js re-scans this same
// AutoSettings collection every 5 minutes to run the actual scheduled posts.
app.put('/api/guilds/:guildId/auto-settings', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const {
      prayerEnabled, prayerChannelId, prayerTime, prayerIntervalHours,
      quoteEnabled, quoteChannelId, quoteIntervalHours, quoteTranslation, quoteFormat, quotePingType, quotePingRoleId,
      dailyLightEnabled, dailyLightChannelId, dailyLightIntervalHours, dailyLightFormat, dailyLightColor, dailyLightPingType, dailyLightPingRoleId,
      reflectionEnabled, reflectionChannelId, reflectionTime, reflectionIntervalHours, reflectionPingType, reflectionPingRoleId
    } = req.body;

    // Verify authorization
    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(g => g.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    if (quoteFormat === 'canvas' && !hasPremiumAccess(await getPlan(guildId))) {
      return res.status(403).json({
        error: 'Verse card images require a Support or Support Plus plan.'
      });
    }

    // Core scheduled features are free on every plan. The verse-card format
    // is gated above, matching the slash command behavior.
    const before = await AutoSettings.findOne({ guildId });

    const update = pickDefined({
      prayerEnabled, prayerChannelId, prayerTime, prayerIntervalHours,
      quoteEnabled, quoteChannelId, quoteIntervalHours, quoteTranslation, quoteFormat, quotePingType, quotePingRoleId,
      dailyLightEnabled, dailyLightChannelId, dailyLightIntervalHours, dailyLightFormat, dailyLightColor, dailyLightPingType, dailyLightPingRoleId,
      reflectionEnabled, reflectionChannelId, reflectionTime, reflectionIntervalHours, reflectionPingType, reflectionPingRoleId
    });
    if (update.prayerIntervalHours) update.prayerCron = `0 */${update.prayerIntervalHours} * * *`;
    else if (update.prayerTime) update.prayerCron = timeToCron(update.prayerTime);
    if (update.reflectionIntervalHours) update.reflectionCron = `0 */${update.reflectionIntervalHours} * * *`;
    else if (update.reflectionTime) update.reflectionCron = timeToCron(update.reflectionTime);
    if (update.quoteIntervalHours) update.quoteCron = `0 */${update.quoteIntervalHours} * * *`;
    if (update.dailyLightIntervalHours) {
      update.dailyLightCron = update.dailyLightIntervalHours >= 24
        ? '0 8 * * *'
        : `0 */${update.dailyLightIntervalHours} * * *`;
    }

    const autoSettings = await AutoSettings.findOneAndUpdate(
      { guildId },
      { $set: update },
      { upsert: true, new: true }
    );

    // Announce in each touched feature's channel — but only if the save
    // actually changed something. The dashboard resends every field in a
    // panel on every Save, so without this check, saving reflection would
    // also spam a "nothing changed" announcement for prayer and verse.
    const changed = (fields) => fields.some(f => String(before?.[f] ?? '') !== String(autoSettings[f] ?? ''));

    if (prayerEnabled !== undefined || prayerChannelId !== undefined || prayerTime !== undefined || prayerIntervalHours !== undefined) {
      if (changed(['prayerEnabled', 'prayerChannelId', 'prayerTime', 'prayerIntervalHours'])) {
        sendDiscordMessage(autoSettings.prayerChannelId, {
          embeds: [{
            color: autoSettings.prayerEnabled ? 0x57F287 : 0xFEE75C,
            description: '📊 **Auto-Prayer settings have been updated from the JesusBot Dashboard.**',
            fields: [
              { name: 'Status', value: autoSettings.prayerEnabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
              { name: 'Channel', value: autoSettings.prayerChannelId ? `<#${autoSettings.prayerChannelId}>` : 'Not set', inline: true },
              { name: autoSettings.prayerIntervalHours ? 'Interval' : 'Time (UTC)', value: autoSettings.prayerIntervalHours ? `Every ${autoSettings.prayerIntervalHours}h` : (autoSettings.prayerTime || '08:00'), inline: true }
            ]
          }]
        });
      }
    }
    if (quoteEnabled !== undefined || quoteChannelId !== undefined || quoteIntervalHours !== undefined) {
      if (changed(['quoteEnabled', 'quoteChannelId', 'quoteIntervalHours', 'quoteTranslation', 'quoteFormat', 'quotePingType', 'quotePingRoleId'])) {
        sendDiscordMessage(autoSettings.quoteChannelId, {
          embeds: [{
            color: autoSettings.quoteEnabled ? 0x5865F2 : 0xFEE75C,
            description: '📊 **Auto-Verse settings have been updated from the JesusBot Dashboard.**',
            fields: [
              { name: 'Status', value: autoSettings.quoteEnabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
              { name: 'Channel', value: autoSettings.quoteChannelId ? `<#${autoSettings.quoteChannelId}>` : 'Not set', inline: true },
              { name: 'Interval', value: `Every ${autoSettings.quoteIntervalHours || 6}h`, inline: true }
            ]
          }]
        });
      }
    }
    if (reflectionEnabled !== undefined || reflectionChannelId !== undefined || reflectionTime !== undefined || reflectionIntervalHours !== undefined) {
      if (changed(['reflectionEnabled', 'reflectionChannelId', 'reflectionTime', 'reflectionIntervalHours', 'reflectionPingType', 'reflectionPingRoleId'])) {
        sendDiscordMessage(autoSettings.reflectionChannelId, {
          embeds: [{
            color: autoSettings.reflectionEnabled ? 0x57F287 : 0xFEE75C,
            description: '📊 **Auto-Reflection settings have been updated from the JesusBot Dashboard.**',
            fields: [
              { name: 'Status', value: autoSettings.reflectionEnabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
              { name: 'Channel', value: autoSettings.reflectionChannelId ? `<#${autoSettings.reflectionChannelId}>` : 'Not set', inline: true },
              { name: autoSettings.reflectionIntervalHours ? 'Interval' : 'Time (UTC)', value: autoSettings.reflectionIntervalHours ? `Every ${autoSettings.reflectionIntervalHours}h` : (autoSettings.reflectionTime || '08:00'), inline: true }
            ]
          }]
        });
      }
    }
    if (dailyLightEnabled !== undefined || dailyLightChannelId !== undefined || dailyLightIntervalHours !== undefined) {
      if (changed(['dailyLightEnabled', 'dailyLightChannelId', 'dailyLightIntervalHours', 'dailyLightFormat', 'dailyLightColor', 'dailyLightPingType', 'dailyLightPingRoleId'])) {
        sendDiscordMessage(autoSettings.dailyLightChannelId, {
          embeds: [{
            color: autoSettings.dailyLightEnabled ? 0xF1C40F : 0xFEE75C,
            description: '📊 **Daily Light settings have been updated from the JesusBot Dashboard.**',
            fields: [
              { name: 'Status', value: autoSettings.dailyLightEnabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
              { name: 'Channel', value: autoSettings.dailyLightChannelId ? `<#${autoSettings.dailyLightChannelId}>` : 'Not set', inline: true },
              { name: 'Interval', value: `Every ${autoSettings.dailyLightIntervalHours || 24}h`, inline: true }
            ]
          }]
        });
      }
    }

    res.json(autoSettings);
  } catch (err) {
    console.error('[API] Error updating auto settings:', err.message);
    res.status(500).json({ error: 'Failed to update auto settings' });
  }
});

// Update AI voice settings — readChannelId is the only real, persistent field
// (see models/AivoiceSettings.js and commands/aivoice.js "setup" subcommand):
// it's the text channel JesusBot reads aloud from during a live /aivoice
// start session. There's no "enabled" flag — voice sessions are joined
// on-demand per call, not scheduled.
app.put('/api/guilds/:guildId/aivoice-settings', async (req, res) => {
  const accessToken = getBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const { guildId } = req.params;
    const { readChannelId } = req.body;

    // Verify authorization
    const guilds = await getDiscordUserGuilds(accessToken);
    const guild = guilds.find(g => g.id === guildId);
    if (!isGuildAdmin(guild)) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const aivoiceSettings = await AivoiceSettings.findOneAndUpdate(
      { guildId },
      { $set: pickDefined({ readChannelId }) },
      { upsert: true, new: true }
    );

    res.json(aivoiceSettings);
  } catch (err) {
    console.error('[API] Error updating aivoice settings:', err.message);
    res.status(500).json({ error: 'Failed to update aivoice settings' });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    oauthConfigured: !!(CLIENT_ID && CLIENT_SECRET),
    apiPort: PORT,
    redirectUri: REDIRECT_URI
  });
});

// ===== START SERVER =====
const PORT = process.env.PORT || process.env.API_PORT || 3002;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[API] Server running on port ${PORT}`);
    console.log(`[API] OAuth redirect: ${REDIRECT_URI}`);
  });
}

module.exports = app;
