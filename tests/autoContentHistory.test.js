const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chooseUnseen,
  generateFresh,
  isRecentContent,
  reserveAutoContent
} = require('../utils/autoContentHistory');

test('auto content matching ignores case and punctuation', () => {
  assert.equal(isRecentContent('A verse, for today!', ['a verse for today']), true);
});

test('fallback selection returns an unused item or skips when all were used', () => {
  assert.equal(chooseUnseen(['John 3:16', 'Psalm 23:1'], ['john 3:16'], () => 0), 'Psalm 23:1');
  assert.equal(chooseUnseen(['John 3:16'], ['john 3:16']), null);
});

test('generated content retries a recent result and skips if it repeats again', async () => {
  const generated = ['Repeat this prayer.', 'New prayer.'];
  let attempts = 0;
  const fresh = await generateFresh(async () => generated[attempts++], ['Repeat this prayer.']);

  assert.equal(fresh, 'New prayer.');
  assert.equal(attempts, 2);

  const skipped = await generateFresh(async () => 'Repeat this prayer.', ['Repeat this prayer.']);
  assert.equal(skipped, null);
});

test('an atomic reservation lets only one concurrent automatic post use the same content', async () => {
  const keys = new Set();
  const AutoSettings = {
    async updateOne(filter, update) {
      const key = update.$push.recentAutoContentKeys.$each[0];
      if (keys.has(key)) return { modifiedCount: 0 };
      keys.add(key);
      return { modifiedCount: 1 };
    }
  };

  const results = await Promise.all([
    reserveAutoContent(AutoSettings, 'guild', 'Daily verse card!'),
    reserveAutoContent(AutoSettings, 'guild', 'daily verse card')
  ]);
  assert.deepEqual(results.sort(), [false, true]);
});
