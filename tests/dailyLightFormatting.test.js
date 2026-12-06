const test = require('node:test');
const assert = require('node:assert/strict');

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test';
const { cleanDailyLightMessage } = require('../utils/aiAutoContent');

test('Daily Light formatting removes dashes and semicolons', () => {
  const message = cleanDailyLightMessage('Stay clear-minded; God is near — even in hard seasons.');

  assert.doesNotMatch(message, /[-‐‑‒–—−;]/);
  assert.match(message, /clear minded\. God/);
});

test('Daily Light formatting preserves number ranges and caps long reflections', () => {
  const longMessage = `${Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ')}.`;
  const message = cleanDailyLightMessage(`Read Ephesians 2:8-10. ${longMessage}`);

  assert.match(message, /2:8 to 10/);
  assert.ok(message.split(/\s+/).length <= 45);
  assert.match(message, /[.!?]$/);
});
