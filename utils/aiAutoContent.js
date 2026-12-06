const OpenAI = require('openai');
const { BOOK_ALIASES } = require('./bible');
const AutoSettings = require('../models/AutoSettings');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Repeat-avoidance memory is persisted in AutoSettings (not just in-memory)
// so a bot restart doesn't wipe it and start the cycle of duplicates over —
// each capped to the most recent RECENT_LIMIT entries per guild.
const RECENT_LIMIT = 10;

async function getRecent(guildId, field) {
  const doc = await AutoSettings.findOne({ guildId }, { [field]: 1 }).lean().catch(() => null);
  return (doc && doc[field]) || [];
}

async function pushRecent(guildId, field, value) {
  await AutoSettings.findOneAndUpdate(
    { guildId },
    { $push: { [field]: { $each: [value], $slice: -RECENT_LIMIT } } },
    { upsert: true }
  ).catch(err => console.error(`Failed to persist ${field} for ${guildId}:`, err.message));
}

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
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: PRAYER_SYSTEM },
        { role: 'user', content: `Write today's prayer. ${focus.prompt}\n${avoidNote}` }
      ],
      temperature: 0.9,
      max_tokens: 500
    });

    const prayer = completion.choices[0].message.content.trim();
    if (!prayer) return null;

    await Promise.all([
      pushRecent(guildId, 'recentPrayerTexts', prayer.slice(0, 300)),
      pushRecent(guildId, 'recentPrayerFocuses', focus.key)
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
  { key: 'waiting', prompt: 'Reflect on what can grow in a season of waiting.' },
  { key: 'courage', prompt: 'Reflect on quiet courage when the next step feels difficult.' },
  { key: 'grace', prompt: 'Reflect on receiving grace without needing to earn it.' },
  { key: 'grief', prompt: 'Offer a gentle, honest reflection for someone carrying grief.' },
  { key: 'purpose', prompt: 'Reflect on finding meaning in small acts of faithfulness.' },
  { key: 'rest', prompt: 'Reflect on rest as trust rather than giving up.' },
  { key: 'forgiveness', prompt: 'Reflect on the slow, freeing work of forgiveness.' },
  { key: 'hope', prompt: 'Reflect on hope that can exist alongside uncertainty.' },
  { key: 'identity', prompt: 'Reflect on worth that is not measured by achievement or approval.' },
  { key: 'perseverance', prompt: 'Reflect on continuing through a hard season one honest step at a time.' },
  { key: 'compassion', prompt: 'Reflect on choosing compassion when it would be easier to judge.' },
  { key: 'presence', prompt: 'Reflect on noticing God’s presence in ordinary moments.' }
];

const DAILY_LIGHT_SYSTEM = `Write an original Daily Light reflection for a Christian community.

Write 1-3 thoughtful sentences, about 20-45 words total. Make it deep, powerful, compassionate, and specific—not a generic motivational slogan. It may be spiritually rooted and draw on Christian hope, but it must NOT quote, paraphrase, cite, or sound like a Bible verse. Do not include a reference, title, quotation marks, or a prayer. Keep it suitable for someone who may be hurting or uncertain.

Respond with only the reflection text.`;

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
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: DAILY_LIGHT_SYSTEM },
        { role: 'user', content: `${theme.prompt}\n${avoidNote}` }
      ],
      temperature: 0.95,
      max_tokens: 120
    });

    const message = completion.choices[0].message.content.trim().replace(/^["']|["']$/g, '');
    if (!message) return null;

    await Promise.all([
      pushRecent(guildId, 'recentDailyLightTexts', message),
      pushRecent(guildId, 'recentDailyLightThemes', theme.key)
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
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: VERSE_SYSTEM },
        { role: 'user', content: `${theme.prompt} ${avoidNote}` }
      ],
      temperature: 1,
      max_tokens: 100
    });

    const raw = completion.choices[0].message.content.trim().replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(raw);

    if (!CANONICAL_BOOKS.includes(parsed.book) || !Number.isInteger(parsed.chapter) || !Number.isInteger(parsed.verse)) {
      return null;
    }

    await Promise.all([
      pushRecent(guildId, 'recentVerseRefs', `${parsed.book} ${parsed.chapter}:${parsed.verse}`),
      pushRecent(guildId, 'recentVerseThemes', theme.key)
    ]);
    return { book: parsed.book, chapter: parsed.chapter, verse: parsed.verse };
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
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: REFLECTION_SYSTEM },
        { role: 'user', content: `Write today's question. ${topic.prompt}\n${avoidNote}` }
      ],
      temperature: 1,
      max_tokens: 80
    });

    const question = completion.choices[0].message.content.trim().replace(/^["']|["']$/g, '');
    if (!question) return null;

    await Promise.all([
      pushRecent(guildId, 'recentReflections', question),
      pushRecent(guildId, 'recentReflectionTopics', topic.key)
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
  generateVerseReference,
  generateReflectionQuestion
};
