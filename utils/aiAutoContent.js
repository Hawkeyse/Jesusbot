const OpenAI = require('openai');
const { BOOK_ALIASES } = require('./bible');
const AutoSettings = require('../models/AutoSettings');
const {
  generateFresh,
  getRecent,
  rememberRecent,
  reserveAutoContent
} = require('./autoContentHistory');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

/** Picks a random item from `pool`, steering away from whatever's in `recent` when possible. */
function pickAvoiding(pool, recent, avoidLastN = 3) {
  const avoidSet = new Set(recent.slice(-avoidLastN));
  const usable = pool.filter(item => !avoidSet.has(item.key));
  const chooseFrom = usable.length ? usable : pool;
  return chooseFrom[Math.floor(Math.random() * chooseFrom.length)];
}

// ---------------------------------------------------------------------------
// Daily prayer
// ---------------------------------------------------------------------------

// A prayer that tries to cover gratitude AND guidance AND community AND hope
// every single time reads like the same template with different words. Real
// prayers usually center on ONE thing. Rotating a genuine focus is what
// actually makes consecutive prayers feel different, not just reworded.
const PRAYER_FOCUSES = [
  { key: 'gratitude', prompt: "Center this prayer on gratitude and thanksgiving for God's blessings, big and small." },
  { key: 'guidance', prompt: "Center this prayer on seeking God's wisdom and direction for decisions ahead." },
  { key: 'intercession', prompt: 'Center this prayer on interceding for others in the community — the hurting, the sick, the lost, those far from God.' },
  { key: 'surrender', prompt: "Center this prayer on surrender and trust — letting go of worry and control into God's hands." },
  { key: 'praise', prompt: "Center this prayer on praise and worship — who God is, His character and greatness." },
  { key: 'strength', prompt: 'Center this prayer on strength and courage for a hard season or a difficult task ahead.' },
  { key: 'peace', prompt: 'Center this prayer on peace amid anxiety, fear, or a restless heart.' },
  { key: 'unity', prompt: 'Center this prayer on unity, love, and belonging within the church community.' },
  { key: 'growth', prompt: 'Center this prayer on spiritual growth — becoming more like Christ, breaking old patterns.' },
  { key: 'hope', prompt: "Center this prayer on hope for the future and God's faithfulness through uncertainty." },
  { key: 'forgiveness', prompt: 'Center this prayer on forgiveness — receiving it from God and extending it to others.' },
  { key: 'protection', prompt: 'Center this prayer on protection and safety, physically and spiritually, for the day ahead.' }
];

const PRAYER_SYSTEM = `You write a daily prayer for a Christian Discord server community, in the voice of a caring, authentic pastor.

Write a substantial, heartfelt prayer — roughly 150-250 words across 2-4 short paragraphs (length and shape can vary). Let the specific focus you're given shape the WHOLE prayer — a real prayer doesn't touch gratitude AND guidance AND community AND hope every single time, it usually stays with one thing and goes deep. Ground it in Scripture's spirit without necessarily quoting a verse directly. Vary your closing line naturally each time (not always "In Jesus' name, Amen" word-for-word — stay reverent, but don't reuse the exact same sign-off every day).

Respond with ONLY the prayer text — no title, no markdown, no quotes around it.`;

async function generateDailyPrayer(guildId) {
  const [recentTexts, recentFocuses] = await Promise.all([
    getRecent(guildId, 'recentPrayerTexts'),
    getRecent(guildId, 'recentPrayerFocuses')
  ]);

  const focus = pickAvoiding(PRAYER_FOCUSES, recentFocuses);
  const avoidNote = recentTexts.length
    ? `Do not repeat the wording, opening line, or structure of these recent prayers:\n${recentTexts.map((p, i) => `${i + 1}. ${p.slice(0, 120)}...`).join('\n')}`
    : '';

  try {
    const prayer = await generateFresh(async attempt => {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: PRAYER_SYSTEM },
          {
            role: 'user',
            content: `Write today's prayer. ${focus.prompt}\n${avoidNote}${attempt ? '\nYour previous draft repeated a recent prayer. Write a clearly different prayer.' : ''}`
          }
        ],
        temperature: 0.9,
        max_tokens: 500
      });
      return completion.choices[0].message.content.trim();
    }, recentTexts, value => value, value => reserveAutoContent(AutoSettings, guildId, value));
    if (!prayer) {
      console.warn(`Auto prayer skipped for guild ${guildId}: generated content repeated recently`);
      return null;
    }

    await Promise.all([
      rememberRecent(AutoSettings, guildId, 'recentPrayerTexts', prayer),
      rememberRecent(AutoSettings, guildId, 'recentPrayerFocuses', focus.key)
    ]);
    return prayer;
  } catch (err) {
    console.error('generateDailyPrayer failed:', err.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Daily Light
// ---------------------------------------------------------------------------

const DAILY_LIGHT_THEMES = [
  { key: 'waiting', prompt: 'Reflect on Isaiah 40:31 and how hope can sustain someone while they wait, without promising an easy outcome.' },
  { key: 'courage', prompt: 'Reflect on Joshua 1:9 and the kind of courage that can take one small step while still feeling afraid.' },
  { key: 'grace', prompt: 'Reflect on Ephesians 2:8-10 and how grace frees people from believing they must earn their worth.' },
  { key: 'grief', prompt: 'Reflect gently on Psalm 34:18 for someone carrying grief; do not rush them toward a silver lining.' },
  { key: 'purpose', prompt: 'Reflect on Colossians 3:23 and the dignity of doing ordinary work with care and love.' },
  { key: 'rest', prompt: 'Reflect on Matthew 11:28-30 and rest as an invitation to bring burdens honestly, not pretend they are gone.' },
  { key: 'forgiveness', prompt: 'Reflect on Colossians 3:13 and the difficult, gradual work of forgiveness without minimizing harm.' },
  { key: 'hope', prompt: 'Reflect on Romans 5:3-5 and hope that can grow through hardship without calling suffering good.' },
  { key: 'identity', prompt: 'Reflect on Ephesians 2:10 and a sense of worth that is not measured by achievement or approval.' },
  { key: 'perseverance', prompt: 'Reflect on Galatians 6:9 and continuing to do good when results are slow or unseen.' },
  { key: 'compassion', prompt: 'Reflect on Luke 10:25-37 and choosing practical compassion over judging someone from a distance.' },
  { key: 'self-control', prompt: 'Reflect on Ephesians 5:18: explain the wisdom of staying clear-minded and seeking life-giving comfort instead of numbing pain. Be compassionate and never shame people facing addiction.' },
  { key: 'presence', prompt: 'Reflect on Psalm 23:4 and the comfort of not being alone in a frightening or uncertain season.' }
];

const DAILY_LIGHT_MAX_WORDS = 45;

const DAILY_LIGHT_SYSTEM = `Write a concise Daily Light reflection for a Christian community, like a thoughtful, compassionate person speaking plainly to someone they care about.

Write one short paragraph of about 30 to 45 words, usually two or three short sentences. Never exceed 45 words. Start from the biblical teaching or passage provided, connect it to an everyday struggle or choice, and offer one clear, kind insight. Sound human and warm, not like a sermon or a generic motivational quote. A brief accurate Bible reference is welcome, but do not invent references or present a verse by itself. Do not shame people or promise that faith makes every problem disappear. Do not use hyphens, dashes, or semicolons. Use plain wording with commas and periods. No title, quotation marks, or prayer.

Respond with only the reflection text.`;

function cleanDailyLightMessage(text) {
  const cleaned = text
    .replace(/^["']|["']$/g, '')
    .replace(/(\d)\s*[-‐‑‒–—−]\s*(\d)/g, '$1 to $2')
    .replace(/[-‐‑‒–—−]/g, ' ')
    .replace(/\s*;\s*/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ');
  if (words.length <= DAILY_LIGHT_MAX_WORDS) return cleaned;

  const shortened = words.slice(0, DAILY_LIGHT_MAX_WORDS).join(' ');
  const sentenceEnd = Math.max(
    shortened.lastIndexOf('.'),
    shortened.lastIndexOf('!'),
    shortened.lastIndexOf('?')
  );
  if (sentenceEnd >= 0) return shortened.slice(0, sentenceEnd + 1).trim();
  return `${shortened.replace(/[,:]+$/, '')}.`;
}

async function generateDailyLightMessage(guildId) {
  const [recentTexts, recentThemes] = await Promise.all([
    getRecent(guildId, 'recentDailyLightTexts'),
    getRecent(guildId, 'recentDailyLightThemes')
  ]);
  const theme = pickAvoiding(DAILY_LIGHT_THEMES, recentThemes);
  const avoidNote = recentTexts.length
    ? `Avoid repeating these recent messages or their imagery:\n${recentTexts.join('\n')}`
    : '';

  try {
    const message = await generateFresh(async attempt => {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: DAILY_LIGHT_SYSTEM },
          {
            role: 'user',
            content: `Write today's Daily Light reflection. ${theme.prompt}\n${avoidNote}${attempt ? '\nYour previous reflection repeated recent content. Write a clearly different reflection.' : ''}`
          }
        ],
        temperature: 0.95,
        max_tokens: 120
      });
      return cleanDailyLightMessage(completion.choices[0].message.content.trim());
    }, recentTexts, value => value, value => reserveAutoContent(AutoSettings, guildId, value));
    if (!message) {
      console.warn(`Daily Light skipped for guild ${guildId}: generated content repeated recently`);
      return null;
    }

    await Promise.all([
      rememberRecent(AutoSettings, guildId, 'recentDailyLightTexts', message),
      rememberRecent(AutoSettings, guildId, 'recentDailyLightThemes', theme.key)
    ]);
    return message;
  } catch (err) {
    console.error('generateDailyLightMessage failed:', err.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Daily verse
// ---------------------------------------------------------------------------

const CANONICAL_BOOKS = [...new Set(Object.values(BOOK_ALIASES))];

const VERSE_THEMES = [
  { key: 'hope', prompt: 'Pick a verse about hope.' },
  { key: 'love', prompt: "Pick a verse about God's love or loving others." },
  { key: 'perseverance', prompt: 'Pick a verse about perseverance or endurance through trials.' },
  { key: 'gratitude', prompt: 'Pick a verse about gratitude or thanksgiving.' },
  { key: 'trust', prompt: 'Pick a verse about trusting God.' },
  { key: 'peace', prompt: 'Pick a verse about peace.' },
  { key: 'strength', prompt: 'Pick a verse about strength or courage.' },
  { key: 'guidance', prompt: "Pick a verse about God's guidance or wisdom." },
  { key: 'forgiveness', prompt: 'Pick a verse about forgiveness or grace.' },
  { key: 'identity', prompt: 'Pick a verse about identity in Christ.' },
  { key: 'community', prompt: 'Pick a verse about community, fellowship, or loving one another.' },
  { key: 'provision', prompt: "Pick a verse about God's provision or faithfulness." }
];

const VERSE_SYSTEM = `You select a single Bible verse reference (not the verse text) to encourage a Christian Discord community today.

Pick something uplifting and relevant to daily faith, matching the theme you're given. Draw from across the whole Bible — Old and New Testament, well-known and lesser-known books alike — don't default to the most famous verses every time.

Respond with ONLY valid JSON, no markdown fences, no commentary:
{"book": "Exact Book Name", "chapter": 3, "verse": 16}

"book" must be EXACTLY one of these canonical names: ${CANONICAL_BOOKS.join(', ')}`;

async function generateVerseReference(guildId) {
  const [recentRefs, recentThemes] = await Promise.all([
    getRecent(guildId, 'recentVerseRefs'),
    getRecent(guildId, 'recentVerseThemes')
  ]);

  const theme = pickAvoiding(VERSE_THEMES, recentThemes);
  const avoidNote = recentRefs.length ? `Avoid repeating these recent references: ${recentRefs.join(', ')}.` : '';

  try {
    const ref = await generateFresh(async attempt => {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: VERSE_SYSTEM },
          {
            role: 'user',
            content: `${theme.prompt} ${avoidNote}${attempt ? ' Choose a different reference from every reference listed above.' : ''}`
          }
        ],
        temperature: 1,
        max_tokens: 100
      });

      const raw = completion.choices[0].message.content.trim().replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(raw);
      if (!CANONICAL_BOOKS.includes(parsed.book) || !Number.isInteger(parsed.chapter) || !Number.isInteger(parsed.verse)) {
        return null;
      }
      return { book: parsed.book, chapter: parsed.chapter, verse: parsed.verse };
    }, recentRefs, value => `${value.book} ${value.chapter}:${value.verse}`, value => (
      reserveAutoContent(AutoSettings, guildId, `${value.book} ${value.chapter}:${value.verse}`)
    ));
    if (!ref) {
      console.warn(`Auto verse skipped for guild ${guildId}: generated reference repeated recently`);
      return null;
    }

    await Promise.all([
      rememberRecent(AutoSettings, guildId, 'recentVerseRefs', `${ref.book} ${ref.chapter}:${ref.verse}`),
      rememberRecent(AutoSettings, guildId, 'recentVerseThemes', theme.key)
    ]);
    return ref;
  } catch (err) {
    console.error('generateVerseReference failed:', err.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Daily reflection question
// ---------------------------------------------------------------------------

const REFLECTION_TOPICS = [
  { key: 'gratitude', prompt: 'Topic: gratitude.' },
  { key: 'prayer', prompt: 'Topic: prayer.' },
  { key: 'scripture', prompt: 'Topic: a favorite or meaningful Bible verse/passage.' },
  { key: 'testimony', prompt: 'Topic: personal testimony or how God has worked in their life.' },
  { key: 'forgiveness', prompt: 'Topic: forgiveness.' },
  { key: 'hope', prompt: 'Topic: hope.' },
  { key: 'community', prompt: 'Topic: church community or fellowship.' },
  { key: 'growth', prompt: 'Topic: spiritual growth or change over time.' },
  { key: 'worship', prompt: 'Topic: worship.' },
  { key: 'trust', prompt: 'Topic: trusting God.' },
  { key: 'doubt', prompt: 'Topic: doubt or a season of struggling with faith.' },
  { key: 'obedience', prompt: 'Topic: obedience or following God even when it is hard.' },
  { key: 'identity', prompt: 'Topic: identity in Christ.' },
  { key: 'service', prompt: 'Topic: serving others or generosity.' }
];

const REFLECTION_SYSTEM = `You write short daily faith/reflection discussion questions for a Christian Discord community, matching this exact style:

🙏 Has God ever done something for you that you thought was impossible?
❤️ What are you praying for today?
✝️ What Bible verse has helped you through a difficult time?

Rules:
- Exactly one question, one line, matching the topic you're given.
- Start with a single relevant emoji, then the question.
- Warm, personal, inviting reflection — not preachy, not generic.

Respond with ONLY that single line — no quotes, no extra text.`;

async function generateReflectionQuestion(guildId) {
  const [recentQuestions, recentTopics] = await Promise.all([
    getRecent(guildId, 'recentReflections'),
    getRecent(guildId, 'recentReflectionTopics')
  ]);

  const topic = pickAvoiding(REFLECTION_TOPICS, recentTopics);
  const avoidNote = recentQuestions.length ? `Do not repeat these recent questions:\n${recentQuestions.join('\n')}` : '';

  try {
    const question = await generateFresh(async attempt => {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: REFLECTION_SYSTEM },
          {
            role: 'user',
            content: `Write today's question. ${topic.prompt}\n${avoidNote}${attempt ? '\nYour previous question repeated a recent question. Write a clearly different question.' : ''}`
          }
        ],
        temperature: 1,
        max_tokens: 80
      });
      return completion.choices[0].message.content.trim().replace(/^["']|["']$/g, '');
    }, recentQuestions, value => value, value => reserveAutoContent(AutoSettings, guildId, value));
    if (!question) {
      console.warn(`Auto reflection skipped for guild ${guildId}: generated content repeated recently`);
      return null;
    }

    await Promise.all([
      rememberRecent(AutoSettings, guildId, 'recentReflections', question),
      rememberRecent(AutoSettings, guildId, 'recentReflectionTopics', topic.key)
    ]);
    return question;
  } catch (err) {
    console.error('generateReflectionQuestion failed:', err.message);
    return null;
  }
}

module.exports = {
  generateDailyPrayer,
  generateDailyLightMessage,
  cleanDailyLightMessage,
  generateVerseReference,
  generateReflectionQuestion
};
