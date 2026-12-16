const crypto = require('node:crypto');

const SECTION_TITLES = Object.freeze([
  'Coming to God',
  'Trusting Jesus',
  'Turning to God',
  'Surrendering My Life',
  'Asking for Strength',
  'Following Jesus',
  'Living a New Life',
  'Giving Thanks'
]);

const previousPrayers = new Set();

function normalizeText(text) {
  return text.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function validatePrayer(candidate) {
  if (!candidate || !Array.isArray(candidate.steps) || candidate.steps.length !== SECTION_TITLES.length) {
    throw new Error(`Generated salvation prayer must have ${SECTION_TITLES.length} sections.`);
  }

  const steps = candidate.steps.map((step, index) => {
    const title = typeof step?.title === 'string' ? step.title.trim() : '';
    const sentence = typeof step?.sentence === 'string' ? step.sentence.trim() : '';
    if (title !== SECTION_TITLES[index]) {
      throw new Error('Generated salvation prayer section headings were invalid.');
    }
    if (!sentence || sentence.length > 300 || sentence.split(/\s+/).length > 26 || !/[.!?]$/.test(sentence)) {
      throw new Error('Generated salvation prayer contained an invalid section.');
    }
    return { title, sentence };
  });

  const prayerForYou = typeof candidate.prayerForYou === 'string' ? candidate.prayerForYou.trim() : '';
  const personalPrayerSentences = prayerForYou.match(/[.!?](?=\s|$)/g) || [];
  if (!prayerForYou || prayerForYou.length > 450 || personalPrayerSentences.length !== 2) {
    throw new Error('Generated personal prayer was invalid.');
  }

  const texts = [...steps.map(step => step.sentence), prayerForYou];
  const normalizedTexts = texts.map(normalizeText);
  if (new Set(normalizedTexts).size !== normalizedTexts.length) {
    throw new Error('Generated prayer repeated a sentence.');
  }

  return { steps, prayerForYou };
}

async function generateSalvationPrayer(openai) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: [
            'Write an original Christian prayer for someone choosing to follow Jesus, inspired by themes of grace, forgiveness, trust, surrender, strength, guidance, and gratitude.',
            'Return only a JSON object with exactly these keys: steps and prayerForYou.',
            'steps must contain exactly eight objects, each with title and sentence.',
            `Use these exact section titles in this order: ${SECTION_TITLES.join(', ')}.`,
            'Each section sentence should be first-person, heartfelt, specific, warm, clear, and easy to speak aloud in one breath, with no more than 24 words.',
            'Naturally include one or two relevant references from this verified list across the prayer: Hebrews 4:16, Romans 10:9, Ephesians 2:8-9, Psalm 34:18, James 1:5, John 13:34-35, 2 Corinthians 5:17, Romans 8:38-39, Romans 15:13.',
            'Paraphrase the listed passages accurately, never present a paraphrase as an exact Bible quote, and do not invent or add references.',
            'Write prayerForYou as exactly two gentle sentences praying for the visitor, without assuming their circumstances or making guarantees; it may include one fitting reference from the list.',
            'Use fresh wording on every visit; do not copy the example prayer, quote Bible text, repeat phrases, or duplicate any sentence.',
            'Keep the language suitable for people new to Christianity. Do not pressure, shame, or promise specific outcomes.'
          ].join(' ')
        },
        {
          role: 'user',
          content: `Create fresh wording for this visit. Variation reference: ${crypto.randomUUID()}. Do not include the reference.`
        }
      ],
      temperature: 0.9,
      max_tokens: 650
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) throw new Error('OpenAI returned an empty salvation prayer.');
    let candidate;
    try {
      candidate = JSON.parse(content);
    } catch {
      throw new Error('OpenAI returned an invalid salvation prayer format.');
    }
    const prayer = validatePrayer(candidate);
    const signature = normalizeText([
      ...prayer.steps.map(step => step.sentence),
      prayer.prayerForYou
    ].join(' '));
    if (previousPrayers.has(signature)) continue;

    previousPrayers.add(signature);
    if (previousPrayers.size > 500) previousPrayers.delete(previousPrayers.values().next().value);
    return prayer;
  }

  throw new Error('OpenAI repeated a recent salvation prayer; please try again.');
}

async function synthesizeSalvationSpeech(openai, text) {
  const response = await openai.audio.speech.create({
    model: 'gpt-4o-mini-tts',
    voice: 'onyx',
    input: text,
    instructions: 'Speak each sentence clearly in a warm, calm English voice at a measured pace. Articulate every word and pause naturally at punctuation. Avoid dramatic or exaggerated delivery.',
    response_format: 'mp3',
    speed: 0.88
  });
  return Buffer.from(await response.arrayBuffer());
}

module.exports = {
  SECTION_TITLES,
  generateSalvationPrayer,
  normalizeText,
  synthesizeSalvationSpeech,
  validatePrayer
};
