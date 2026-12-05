const test = require('node:test');
const assert = require('node:assert/strict');
const { isSentenceRecognized } = require('../assets/js/salvationPrayer');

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
