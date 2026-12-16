const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType } = require('discord.js');
const { isBroadcastTextChannel } = require('../commands/broadcast');

test('broadcast channel filtering safely skips null entries', () => {
  const textChannel = { type: ChannelType.GuildText };
  const channels = [null, undefined, textChannel, { type: ChannelType.GuildVoice }];

  assert.deepEqual(channels.filter(isBroadcastTextChannel), [textChannel]);
});
