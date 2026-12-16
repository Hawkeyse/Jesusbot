const test = require('node:test');
const assert = require('node:assert/strict');
const { getFallbackPrayer, isSentenceRecognized } = require('../assets/js/salvationPrayer');
const { validatePrayer } = require('../utils/salvationPrayer');

test('voice recognition accepts a clear repetition and rejects unclear or empty speech', () => {
  assert.equal(
    isSentenceRecognized('I believe Jesus Christ is the Son of God.', 'I believe Jesus Christ is the Son of God'),
    true
  );
  assert.equal(
    isSentenceRecognized('I believe Jesus Christ is the Son of God.', 'I believe we should be kind to everyone'),
    false
  );
  assert.equal(isSentenceRecognized('I believe Jesus Christ is the Son of God.', ''), false);
});

test('built-in salvation prayer is valid and can be copied without mutating its source', () => {
  const prayer = getFallbackPrayer();
  assert.deepEqual(validatePrayer(prayer), prayer);
  assert.equal(prayer.steps.length, 8);
  assert.ok(prayer.steps.some(step => step.sentence.includes('Hebrews 4:16')));
  assert.ok(prayer.steps.some(step => step.sentence.includes('2 Corinthians 5:17')));
  assert.ok(prayer.steps.some(step => step.sentence.includes('Romans 8:38–39')));
  assert.match(prayer.prayerForYou, /Romans 15:13/);

  prayer.steps[0].sentence = 'Changed locally.';
  assert.notEqual(getFallbackPrayer().steps[0].sentence, prayer.steps[0].sentence);
});
