const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { SUPPORT_SERVER_ID } = require('../config');
const { CATEGORIES, buildOverviewEmbed, buildCategoryEmbed } = require('../utils/helpMenu');

const client = { user: { displayAvatarURL: () => 'https://example.com/avatar.png' } };

test('overview presents each category as a concise card and points to the selector', () => {
  const embed = buildOverviewEmbed(client).toJSON();

  assert.equal(embed.fields.length, CATEGORIES.length);
  assert.ok(embed.fields.every(field => field.inline && field.value));
  assert.match(embed.description, /Select a category below/);
});

test('moderation menu omits support-only ticket commands even on the support server', () => {
  const commands = new Collection([
    ['warn', { data: { name: 'warn', description: 'Warn a member' } }],
    ['ticket', { data: { name: 'ticket', description: 'Manage a ticket' }, guildOnly: true }],
    ['ticketpanel', { data: { name: 'ticketpanel', description: 'Create a ticket panel' }, guildOnly: true }]
  ]);
  const embed = buildCategoryEmbed(client, commands, 'moderation', SUPPORT_SERVER_ID);

  assert.match(embed.data.description, /`\/warn`/);
  assert.doesNotMatch(embed.data.description, /ticket/i);
});

test('audio menu labels Radio as unavailable during beta while keeping transcription listed', () => {
  const commands = new Collection([
    ['transcribe', { data: { name: 'transcribe', description: 'Create a transcript' } }],
    ['radio', { data: { name: 'radio', description: 'Radio is in beta testing and is not currently available' } }]
  ]);
  const embed = buildCategoryEmbed(client, commands, 'transcription', 'public-guild');

  assert.match(embed.data.description, /Radio is in beta testing and is not currently available/);
  assert.match(embed.data.description, /`\/transcribe`/);
});
