const test = require('node:test');
const assert = require('node:assert/strict');
const { countHumanParticipants } = require('../utils/radioPresence');

test('Radio participant count includes humans and excludes the bot', () => {
  const members = [
    { user: { bot: false } },
    { user: { bot: false } },
    { user: { bot: true } }
  ];
  const channel = {
    members: {
      filter(predicate) {
        return { size: members.filter(predicate).length };
      }
    }
  };

  assert.equal(countHumanParticipants(channel), 2);
});

test('Radio participant count is zero when the voice channel is unavailable', () => {
  assert.equal(countHumanParticipants(null), 0);
});
