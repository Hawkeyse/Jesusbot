const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, PermissionFlagsBits, PermissionsBitField, Collection } = require('discord.js');
const {
  findIntroductionChannel,
  splitIntroductionText,
  sendServerIntroduction
} = require('../utils/serverIntroduction');
const {
  buildServerIntroductionText,
  buildServerIntroductionEmbed
} = require('../utils/serverEmbeds');

function makeChannel(type, permissions) {
  return {
    type,
    permissionsFor: () => new PermissionsBitField(permissions)
  };
}

function makeGuild(systemChannel, channels) {
  return {
    systemChannel,
    channels: { cache: new Collection(channels.map((channel, index) => [String(index), channel])) }
  };
}

test('introduction uses the system channel when it can send embeds', () => {
  const systemChannel = makeChannel(ChannelType.GuildText, [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]);
  const otherChannel = makeChannel(ChannelType.GuildText, [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]);

  assert.deepEqual(findIntroductionChannel(makeGuild(systemChannel, [otherChannel]), {}), {
    channel: systemChannel,
    canEmbed: true
  });
});

test('introduction falls back to a sendable channel when embeds are not allowed', () => {
  const unavailableChannel = makeChannel(ChannelType.GuildText, [PermissionFlagsBits.ViewChannel]);
  const sendOnlyChannel = makeChannel(ChannelType.GuildText, [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages
  ]);

  assert.deepEqual(findIntroductionChannel(makeGuild(unavailableChannel, [sendOnlyChannel]), {}), {
    channel: sendOnlyChannel,
    canEmbed: false
  });
});

test('introduction is skipped when no text channel allows sending', () => {
  const channel = makeChannel(ChannelType.GuildText, [PermissionFlagsBits.ViewChannel]);

  assert.equal(findIntroductionChannel(makeGuild(channel, []), {}), null);
});

test('introduction includes the server name and fits Discord embed limits', () => {
  const guild = {
    name: 'Faith Community',
    client: { user: { displayAvatarURL: () => 'https://example.com/avatar.png' } }
  };
  const embed = buildServerIntroductionEmbed(guild).toJSON();
  const text = buildServerIntroductionText(guild.name);

  assert.equal(embed.title, "✝️ Peace be with you! I'm JesusBot.");
  assert.match(text, /inviting me to \*\*Faith Community\*\*/);
  assert.match(text, /February 1st, 2027/);
  assert.equal(embed.description, text);
  assert.ok(embed.description.length <= 4096);
});

test('plain-text introduction is split into Discord-sized messages', () => {
  const text = buildServerIntroductionText('Faith Community');
  const chunks = splitIntroductionText(text);

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 2000));
});

test('sending an introduction posts the embed to the selected system channel', async () => {
  const botMember = {};
  const sent = [];
  const systemChannel = makeChannel(ChannelType.GuildText, [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]);
  systemChannel.send = async payload => sent.push(payload);

  const guild = {
    ...makeGuild(systemChannel, []),
    id: 'guild-id',
    name: 'Faith Community',
    client: { user: { displayAvatarURL: () => 'https://example.com/avatar.png' } },
    members: { me: botMember }
  };

  await sendServerIntroduction(guild);

  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].data.description, /Faith Community/);
});

test('sending an introduction uses mention-safe text when embeds are not allowed', async () => {
  const botMember = {};
  const sent = [];
  const systemChannel = makeChannel(ChannelType.GuildText, [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages
  ]);
  systemChannel.send = async payload => sent.push(payload);

  const guild = {
    ...makeGuild(systemChannel, []),
    id: 'guild-id',
    name: 'Faith Community',
    members: { me: botMember }
  };

  await sendServerIntroduction(guild);

  assert.ok(sent.length > 1);
  assert.ok(sent.every(message => message.content.length <= 2000));
  assert.ok(sent.every(message => message.allowedMentions.parse.length === 0));
  assert.match(sent.map(message => message.content).join('\n'), /Faith Community/);
});
