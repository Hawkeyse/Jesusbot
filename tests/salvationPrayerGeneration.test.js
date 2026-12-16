const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SECTION_TITLES,
  generateSalvationPrayer,
  synthesizeSalvationSpeech,
  validatePrayer
} = require('../utils/salvationPrayer');

function createPrayer(suffix = '') {
  return {
    steps: SECTION_TITLES.map((title, index) => ({
      title,
      sentence: [
        `Heavenly Father, I come to You with hope${suffix}.`,
        `I trust Jesus and receive His love${suffix}.`,
        `Please forgive me and guide me toward what is good${suffix}.`,
        `I surrender my life and choices to You${suffix}.`,
        `Give me strength and wisdom for each day${suffix}.`,
        `Teach me to follow Jesus faithfully${suffix}.`,
        `Help me grow in faith and compassion${suffix}.`,
        `Thank You for Your mercy and love${suffix}.`
      ][index]
    })),
    prayerForYou: `Father, give this person peace and help them grow in faith${suffix}. May they feel Your love as they take each next step.`
  };
}

test('salvation prayer has eight ordered, concise sections and a separate prayer for the visitor', () => {
  const prayer = validatePrayer(createPrayer());
  assert.deepEqual(prayer.steps.map(step => step.title), SECTION_TITLES);
  assert.ok(prayer.steps.every(step => step.sentence.length <= 300));
  assert.match(prayer.prayerForYou, /this person/);
});

test('salvation prayer rejects repeated text and incorrect section order', () => {
  const duplicated = createPrayer();
  duplicated.steps[1].sentence = duplicated.steps[0].sentence;
  assert.throws(() => validatePrayer(duplicated), /repeated a sentence/);

  const reordered = createPrayer();
  reordered.steps[0].title = 'Forgiveness';
  assert.throws(() => validatePrayer(reordered), /headings were invalid/);
});

test('OpenAI prayer generation retries an exact duplicate and returns fresh wording', async () => {
  const completions = [createPrayer(), createPrayer(' today')];
  const openai = {
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content: JSON.stringify(completions.shift()) } }]
        })
      }
    }
  };

  const first = await generateSalvationPrayer(openai);
  const second = await generateSalvationPrayer(openai);
  assert.notEqual(first.steps[0].sentence, second.steps[0].sentence);
});

test('salvation speech uses a clear, measured voice and returns playable audio bytes', async () => {
  let speechOptions;
  const openai = {
    audio: {
      speech: {
        create: async options => {
          speechOptions = options;
          return { arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer };
        }
      }
    }
  };

  const audio = await synthesizeSalvationSpeech(openai, 'A short prayer.');
  assert.deepEqual([...audio], [1, 2, 3]);
  assert.equal(speechOptions.voice, 'onyx');
  assert.equal(speechOptions.speed, 0.88);
  assert.match(speechOptions.instructions, /Articulate every word/);
});
