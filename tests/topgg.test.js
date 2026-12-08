const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { postTopggStats } = require('../utils/topgg');
const { createTopggWebhookHandler, verifyTopggSignature } = require('../api/topggWebhook');

const WEBHOOK_SECRET = 'test-webhook-secret';
const DISCORD_USER_ID = '123456789012345678';
const DISCORD_CLIENT_ID = '234567890123456789';
const VOTER_ROLE_ID = '345678901234567890';

function signPayload(payload, timestamp = Math.floor(Date.now() / 1000)) {
  const rawBody = Buffer.from(JSON.stringify(payload));
  const digest = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');

  return {
    rawBody,
    body: payload,
    get: name => name.toLowerCase() === 'x-topgg-signature' ? `t=${timestamp},v1=${digest}` : undefined
  };
}

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    }
  };
}

function votePayload(projectId = DISCORD_CLIENT_ID) {
  return {
    type: 'vote.create',
    data: {
      id: '456789012345678901',
      weight: 2,
      project: { platform: 'discord', type: 'bot', platform_id: projectId },
      user: { platform_id: DISCORD_USER_ID }
    }
  };
}

test('Top.gg server stats use the v1 bearer metrics endpoint', async () => {
  let request;
  const posted = await postTopggStats(
    { guilds: { cache: { size: 12 } } },
    {
      apiToken: 'topgg-test-token',
      fetchImpl: async (url, options) => {
        request = { url, options };
        return { ok: true, status: 204 };
      },
      logger: { log() {}, error() {} }
    }
  );

  assert.equal(posted, true);
  assert.equal(request.url, 'https://top.gg/api/v1/projects/@me/metrics');
  assert.equal(request.options.method, 'PATCH');
  assert.equal(request.options.headers.Authorization, 'Bearer topgg-test-token');
  assert.deepEqual(JSON.parse(request.options.body), { server_count: 12 });
});

test('Top.gg stats posting is a no-op without an API token', async () => {
  let requested = false;
  const posted = await postTopggStats(
    { guilds: { cache: { size: 12 } } },
    { apiToken: '', fetchImpl: async () => { requested = true; } }
  );

  assert.equal(posted, false);
  assert.equal(requested, false);
});

test('Top.gg signatures reject stale or modified payloads', () => {
  const request = signPayload(votePayload());
  const signature = request.get('x-topgg-signature');

  assert.equal(verifyTopggSignature(request.rawBody, signature, WEBHOOK_SECRET), true);
  assert.equal(
    verifyTopggSignature(request.rawBody, signature, WEBHOOK_SECRET, Date.now() + 301000),
    false
  );
  assert.equal(
    verifyTopggSignature(Buffer.from('modified'), signature, WEBHOOK_SECRET),
    false
  );
});

test('verified Top.gg votes award the configured support-server role', async () => {
  const calls = [];
  const handler = createTopggWebhookHandler({
    webhookSecret: WEBHOOK_SECRET,
    voterRoleId: VOTER_ROLE_ID,
    botToken: 'discord-test-token',
    discordClientId: DISCORD_CLIENT_ID,
    supportServerId: '456789012345678901',
    axiosClient: {
      put: async (...args) => calls.push({ method: 'put', args }),
      post: async (...args) => calls.push({ method: 'post', args })
    },
    logger: { log() {}, warn() {}, error() {} }
  });
  const response = makeResponse();

  await handler(signPayload(votePayload()), response);

  assert.equal(response.statusCode, 204);
  assert.equal(calls.length, 2);
  const roleCall = calls.find(call => call.method === 'put').args;
  assert.equal(
    roleCall[0],
    `https://discord.com/api/v10/guilds/456789012345678901/members/${DISCORD_USER_ID}/roles/${VOTER_ROLE_ID}`
  );
  assert.equal(roleCall[2].headers.Authorization, 'Bot discord-test-token');

  const announcement = calls.find(call => call.method === 'post').args;
  assert.equal(announcement[0], 'https://discord.com/api/v10/channels/1579795499899166810/messages');
  assert.match(announcement[1].content, /vote weight: 2/);
  assert.deepEqual(announcement[1].allowed_mentions, { parse: [] });
  assert.equal(announcement[1].nonce, '456789012345678901');
  assert.equal(announcement[1].enforce_nonce, true);
});

test('invalid Top.gg signatures never grant a role', async () => {
  let assigned = false;
  const handler = createTopggWebhookHandler({
    webhookSecret: WEBHOOK_SECRET,
    voterRoleId: VOTER_ROLE_ID,
    botToken: 'discord-test-token',
    discordClientId: DISCORD_CLIENT_ID,
    axiosClient: { put: async () => { assigned = true; } },
    logger: { log() {}, warn() {}, error() {} }
  });
  const request = signPayload(votePayload());
  request.get = () => 't=123,v1=invalid';
  const response = makeResponse();

  await handler(request, response);

  assert.equal(response.statusCode, 401);
  assert.equal(assigned, false);
});

test('Top.gg test webhooks are acknowledged without assigning a role', async () => {
  let assigned = false;
  const handler = createTopggWebhookHandler({
    webhookSecret: WEBHOOK_SECRET,
    axiosClient: { put: async () => { assigned = true; } },
    logger: { log() {}, warn() {}, error() {} }
  });
  const response = makeResponse();

  await handler(signPayload({ type: 'webhook.test' }), response);

  assert.equal(response.statusCode, 204);
  assert.equal(assigned, false);
});
