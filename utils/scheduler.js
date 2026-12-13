const cron = require('node-cron');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const AutoSettings = require('../models/AutoSettings');
const { fetchVerse } = require('./bible');
const { BIBLE, MEGAPHONE } = require('./emojis');
const {
  generateDailyPrayer,
  generateDailyLightMessage,
  generateVerseReference,
  generateReflectionQuestion
} = require('./aiAutoContent');
const { generateVerseCard } = require('./verseCard');
const { COLORS, generateDailyLightCard } = require('./dailyLightCard');
const { getPlan, hasPremiumAccess } = require('./subscription');
const {
  chooseUnseen,
  getRecent,
  rememberRecent,
  reserveAutoContent
} = require('./autoContentHistory');

// Active cron jobs: key = `${guildId}:${type}` -> task
const jobs = new Map();

// Fallback pool — only used if AI verse selection (generateVerseReference) fails
const QUOTE_VERSES = [
  { book: 'John', chapter: 3, verse: 16 },
  { book: 'Philippians', chapter: 4, verse: 13 },
  { book: 'Romans', chapter: 8, verse: 28 },
  { book: 'Jeremiah', chapter: 29, verse: 11 },
  { book: 'Psalms', chapter: 23, verse: 1 },
  { book: 'Isaiah', chapter: 41, verse: 10 },
  { book: 'Matthew', chapter: 11, verse: 28 },
  { book: 'Proverbs', chapter: 3, verse: 5 },
  { book: '2 Timothy', chapter: 1, verse: 7 },
  { book: 'Joshua', chapter: 1, verse: 9 },
  { book: 'Psalms', chapter: 46, verse: 1 },
  { book: 'Romans', chapter: 12, verse: 2 },
  { book: 'Hebrews', chapter: 11, verse: 1 },
  { book: '1 Corinthians', chapter: 13, verse: 4 },
  { book: 'Galatians', chapter: 5, verse: 22 },
  { book: 'Ephesians', chapter: 2, verse: 8 },
  { book: 'Colossians', chapter: 3, verse: 23 },
  { book: '1 Peter', chapter: 5, verse: 7 },
  { book: 'James', chapter: 1, verse: 2 },
  { book: 'Revelation', chapter: 21, verse: 4 }
];

// Fallback pool — only used if AI question generation (generateReflectionQuestion) fails
const REFLECTION_QUESTIONS = [
  '🙏 Has God ever done something for you that you thought was impossible?',
  '❤️ What are you praying for today?',
  '✝️ What Bible verse has helped you through a difficult time?',
  "🙌 What is one thing you're thankful to God for today?",
  '🕊️ When was the last time you felt God’s presence?',
  '📖 What is your favorite Bible verse, and why?',
  '💭 What is something God has taught you recently?',
  "🙏 Is there something you've been trusting God with lately?",
  '❤️ What is one blessing you sometimes take for granted?',
  '🌅 What gives you hope when life gets difficult?',
  '✝️ Has your faith ever helped you through a difficult situation?',
  '🙌 What is one prayer God has answered for you?',
  '💬 What would you tell someone who is struggling with their faith?',
  '🕊️ What does having faith in God mean to you?',
  '🌱 How has your relationship with God changed over the years?',
  "🤲 What's one act of kindness you could do for someone today, in Jesus' name?",
  '🔥 What is God stirring in your heart right now?',
  '🌿 How do you find peace in the middle of a busy or stressful week?',
  '📜 Which Bible story do you find yourself returning to, and why?',
  '🙋 Who in your life pointed you toward God, and how did they do it?',
  "💡 What's one lesson from a sermon that has stuck with you?",
  '🎶 What worship song speaks to your heart right now?',
  '🌊 Have you ever felt far from God? What brought you back?',
  '🤍 Who is someone you need to forgive, and what’s holding you back?',
  '🌟 What does it mean to you to walk by faith and not by sight?',
  '🕯️ How do you make space for God in your daily routine?',
  "🧭 What's one area of your life you're asking God for direction in?",
  "🤝 How has your church family shown you God's love?",
  '🌤️ What are you trusting God for this week?',
  "📿 What's your go-to prayer when you don't know what to say?",
  "💪 What Bible character's story encourages you the most, and why?",
  '🫶 Who could use your prayers today?',
  '🌈 How has God turned a hard season into something good in your life?',
  "🎁 What's a gift or talent you feel God has given you to use for others?",
  "🕊️ What does surrendering to God's will look like for you right now?",
  "🙏 What's one prayer request you'd like this community to lift up for you?",
  "📖 Is there a verse you've been memorizing or want to memorize?",
  "❤️‍🔥 What does God's grace mean to you personally?",
  '🌙 How do you end your day with God?',
  '☀️ How do you start your day with God?'
];

// Fallback pool — only used if AI prayer generation (generateDailyPrayer) fails
const PRAYERS = [
  'Heavenly Father, thank You for this new day. Guide our steps, protect our hearts, and fill us with Your peace. In Jesus\' name, Amen.',
  'Lord, we come before You with grateful hearts. Help us to love one another as You have loved us. Strengthen our faith today. Amen.',
  'Dear God, grant us wisdom in our decisions, patience in our trials, and joy in Your presence. May everything we do bring glory to You. Amen.',
  'Father, bless this community. Heal the sick, comfort the brokenhearted, and draw the lost to Yourself. We trust in Your perfect plan. Amen.',
  'Lord Jesus, thank You for the cross and the empty tomb. Help us walk in the light of Your resurrection power today. Amen.',
  'Holy Spirit, fill us afresh. Give us boldness to share the Gospel and compassion for those around us. Amen.',
  'God of all comfort, be near to those who are hurting. Remind us that Your grace is sufficient for every need. Amen.'
];

async function chooseAndRememberFallback(guildId, field, items, keyOf = value => value) {
  const recent = await getRecent(AutoSettings, guildId, field);
  const remaining = [...items];
  while (remaining.length) {
    const item = chooseUnseen(remaining, recent, Math.random, keyOf);
    if (!item) break;

    remaining.splice(remaining.indexOf(item), 1);
    const key = keyOf(item);
    if (await reserveAutoContent(AutoSettings, guildId, key)) {
      await rememberRecent(AutoSettings, guildId, field, key);
      return item;
    }
    recent.push(key);
  }

  console.warn(`Automatic content skipped for guild ${guildId}: no unused fallback remains`);
  return null;
}

function stopJob(key) {
  const task = jobs.get(key);
  if (task) {
    task.stop();
    jobs.delete(key);
  }
}

async function startPrayerJob(client, settings) {
  const key = `${settings.guildId}:prayer`;
  stopJob(key);

  if (!settings.prayerEnabled || !settings.prayerChannelId) return;

  const cronExpr = settings.prayerCron || '0 8 * * *';
  if (!cron.validate(cronExpr)) {
    console.error(`Invalid prayer cron for guild ${settings.guildId}: ${cronExpr}`);
    return;
  }

  const task = cron.schedule(cronExpr, async () => {
    try {
      const channel = await client.channels.fetch(settings.prayerChannelId).catch(() => null);
      if (!channel) return;

      const prayer = (await generateDailyPrayer(settings.guildId))
        || await chooseAndRememberFallback(settings.guildId, 'recentPrayerTexts', PRAYERS);
      if (!prayer) return;
      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('🙏 Daily Prayer')
        .setDescription(prayer)
        .setFooter({ text: 'Jesus Bot • Auto Prayer' });

      await channel.send({ embeds: [embed] });
    } catch (err) {
      console.error('Auto prayer error:', err.message);
    }
  }, { timezone: 'UTC' });

  jobs.set(key, task);
}

async function startReflectionJob(client, settings) {
  const key = `${settings.guildId}:reflection`;
  stopJob(key);

  if (!settings.reflectionEnabled || !settings.reflectionChannelId) return;

  const cronExpr = settings.reflectionCron || '0 8 * * *';
  if (!cron.validate(cronExpr)) {
    console.error(`Invalid reflection cron for guild ${settings.guildId}: ${cronExpr}`);
    return;
  }

  const task = cron.schedule(cronExpr, async () => {
    try {
      const channel = await client.channels.fetch(settings.reflectionChannelId).catch(() => null);
      if (!channel) return;

      const question = (await generateReflectionQuestion(settings.guildId))
        || await chooseAndRememberFallback(settings.guildId, 'recentReflections', REFLECTION_QUESTIONS);
      if (!question) return;
      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('💭 Daily Reflection')
        .setDescription(question)
        .setFooter({ text: 'Jesus Bot • Auto Reflection — reply below and share with the community' });

      let content = null;
      const pingType = settings.reflectionPingType || 'none';
      if (pingType === 'everyone') {
        content = `${MEGAPHONE} @everyone`;
      } else if (pingType === 'role' && settings.reflectionPingRoleId) {
        content = `${MEGAPHONE} <@&${settings.reflectionPingRoleId}>`;
      }

      const payload = { embeds: [embed] };
      if (content) {
        payload.content = content;
        payload.allowedMentions = pingType === 'everyone'
          ? { parse: ['everyone'] }
          : { roles: [settings.reflectionPingRoleId] };
      }

      await channel.send(payload);
    } catch (err) {
      console.error('Auto reflection error:', err.message);
    }
  }, { timezone: 'UTC' });

  jobs.set(key, task);
}

async function startQuoteJob(client, settings) {
  const key = `${settings.guildId}:quote`;
  stopJob(key);

  if (!settings.quoteEnabled || !settings.quoteChannelId) return;

  const cronExpr = settings.quoteCron || '0 */6 * * *';
  if (!cron.validate(cronExpr)) {
    console.error(`Invalid quote cron for guild ${settings.guildId}: ${cronExpr}`);
    return;
  }

  const task = cron.schedule(cronExpr, async () => {
    try {
      const channel = await client.channels.fetch(settings.quoteChannelId).catch(() => null);
      if (!channel) return;

      const translation = settings.quoteTranslation || 'web';
      let ref = await generateVerseReference(settings.guildId);
      let verse = ref ? await fetchVerse({ ...ref, translation }) : null;

      // AI pick was invalid/unfetchable, or generation failed outright — fall back
      if (!verse) {
        ref = await chooseAndRememberFallback(
          settings.guildId,
          'recentVerseRefs',
          QUOTE_VERSES,
          value => `${value.book} ${value.chapter}:${value.verse}`
        );
        if (!ref) return;
        verse = await fetchVerse({ ...ref, translation });
      }
      if (!verse) return;

      // Build content for optional ping
      let content = null;
      const pingType = settings.quotePingType || 'none';
      if (pingType === 'everyone') {
        content = `${MEGAPHONE} @everyone`;
      } else if (pingType === 'role' && settings.quotePingRoleId) {
        content = `${MEGAPHONE} <@&${settings.quotePingRoleId}>`;
      }

      // Post format is mutually exclusive: either the plain-text embed, or
      // the rendered image card — never both.
      const payload = {};
      const useImageCard = settings.quoteFormat === 'canvas' &&
        hasPremiumAccess(await getPlan(settings.guildId));
      if (useImageCard) {
        const buffer = await generateVerseCard(verse);
        payload.files = [new AttachmentBuilder(buffer, { name: 'verse.png' })];
      } else {
        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`${BIBLE} Daily Verse`)
          .setDescription(`**${verse.reference}**\n\n${verse.text}`)
          .setFooter({ text: `${verse.translation} • Jesus Bot Auto Verse` });
        payload.embeds = [embed];
      }

      if (content) {
        payload.content = content;
        payload.allowedMentions = pingType === 'everyone'
          ? { parse: ['everyone'] }
          : { roles: [settings.quotePingRoleId] };
      }

      await channel.send(payload);
    } catch (err) {
      console.error('Auto quote error:', err.message);
    }
  }, { timezone: 'UTC' });

  jobs.set(key, task);
}

async function startDailyLightJob(client, settings) {
  const key = `${settings.guildId}:dailylight`;
  stopJob(key);

  if (!settings.dailyLightEnabled || !settings.dailyLightChannelId) return;

  const cronExpr = settings.dailyLightCron || '0 8 * * *';
  if (!cron.validate(cronExpr)) {
    console.error(`Invalid Daily Light cron for guild ${settings.guildId}: ${cronExpr}`);
    return;
  }

  const task = cron.schedule(cronExpr, async () => {
    try {
      const channel = await client.channels.fetch(settings.dailyLightChannelId).catch(() => null);
      if (!channel) return;

      const message = await generateDailyLightMessage(settings.guildId);
      if (!message) {
        console.error(`Daily Light skipped for guild ${settings.guildId}: no reflection was generated`);
        return;
      }

      let content = null;
      const pingType = settings.dailyLightPingType || 'none';
      if (pingType === 'everyone') {
        content = `${MEGAPHONE} @everyone`;
      } else if (pingType === 'role' && settings.dailyLightPingRoleId) {
        content = `${MEGAPHONE} <@&${settings.dailyLightPingRoleId}>`;
      }

      const payload = {};
      if (settings.dailyLightFormat === 'canvas') {
        const requestedColor = settings.dailyLightColor || 'random';
        const color = requestedColor === 'random'
          ? COLORS[Math.floor(Math.random() * COLORS.length)]
          : requestedColor;
        const buffer = await generateDailyLightCard(message, color);
        payload.files = [new AttachmentBuilder(buffer, { name: `${color}-daily-light.png` })];
      } else {
        payload.embeds = [
          new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle('✝️ Daily Light')
            .setDescription(message)
            .setFooter({ text: 'Jesus Bot • Daily Light' })
        ];
      }

      if (content) {
        payload.content = content;
        payload.allowedMentions = pingType === 'everyone'
          ? { parse: ['everyone'] }
          : { roles: [settings.dailyLightPingRoleId] };
      }

      await channel.send(payload);
    } catch (err) {
      console.error('Daily Light error:', err.message);
    }
  }, { timezone: 'UTC' });

  jobs.set(key, task);
}

/**
 * Load all enabled auto settings and start their jobs. Called once after the
 * client is ready, and then periodically re-run to pick up dashboard changes
 * (see ready.js) — pass `silent: true` for those periodic re-scans so normal
 * operation doesn't spam the console every few minutes.
 */
async function loadAllJobs(client, { silent = false } = {}) {
  try {
    const all = await AutoSettings.find({
      $or: [
        { prayerEnabled: true },
        { quoteEnabled: true },
        { dailyLightEnabled: true },
        { reflectionEnabled: true }
      ]
    });

    for (const settings of all) {
      await startPrayerJob(client, settings);
      await startQuoteJob(client, settings);
      await startDailyLightJob(client, settings);
      await startReflectionJob(client, settings);
    }
    if (!silent) console.log(`Scheduler: loaded ${all.length} guild auto-settings`);
  } catch (err) {
    console.error('Failed to load auto jobs:', err);
  }
}

/**
 * Refresh jobs for a single guild after settings change.
 */
async function refreshGuildJobs(client, guildId) {
  const settings = await AutoSettings.findOne({ guildId });
  if (!settings) {
    stopJob(`${guildId}:prayer`);
    stopJob(`${guildId}:quote`);
    stopJob(`${guildId}:dailylight`);
    stopJob(`${guildId}:reflection`);
    return;
  }
  await startPrayerJob(client, settings);
  await startQuoteJob(client, settings);
  await startDailyLightJob(client, settings);
  await startReflectionJob(client, settings);
}

module.exports = { loadAllJobs, refreshGuildJobs, stopJob };
