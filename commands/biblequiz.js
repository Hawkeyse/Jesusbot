const {
  SlashCommandBuilder,
  EmbedBuilder
} = require('discord.js');
const { BIBLE, MIC } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

/*
  Each question:
  - verse: the scripture shown
  - reference: book chapter:verse
  - question: what we ask
  - keywords: words/phrases that must appear for a "correct" (case-insensitive)
  - hint: optional gentle nudge
  - explain: short explanation shown after they answer
*/

const QUIZ_BANK = [
  {
    reference: 'John 3:16',
    verse: 'For God so loved the world, that he gave his only Son, that whoever believes in him should not perish but have eternal life.',
    question: 'In your own words — what is this verse really saying?',
    keywords: ['love', 'god', 'son', 'believe', 'eternal', 'life', 'jesus', 'world', 'saved', 'save'],
    need: 2,
    explain: 'God’s love is so great He gave Jesus so that anyone who believes is saved and receives eternal life.'
  },
  {
    reference: 'Psalm 23:1',
    verse: 'The Lord is my shepherd; I shall not want.',
    question: 'What does it mean that the Lord is your shepherd?',
    keywords: ['guide', 'care', 'protect', 'provide', 'lead', 'shepherd', 'need', 'lack', 'trust'],
    need: 1,
    explain: 'A shepherd guides, protects, and provides. Trusting God as shepherd means you won’t lack what you truly need.'
  },
  {
    reference: 'Philippians 4:13',
    verse: 'I can do all things through him who strengthens me.',
    question: 'What is Paul actually claiming here?',
    keywords: ['strength', 'christ', 'jesus', 'god', 'power', 'able', 'through', 'help'],
    need: 1,
    explain: 'Not “I can do anything I want” — but “with Christ’s strength I can endure and fulfill what God calls me to.”'
  },
  {
    reference: 'Romans 8:28',
    verse: 'And we know that for those who love God all things work together for good, for those who are called according to his purpose.',
    question: 'Does this mean everything that happens is good? What does it mean?',
    keywords: ['good', 'purpose', 'god', 'love', 'together', 'plan', 'work', 'called'],
    need: 2,
    explain: 'Not everything is good, but God can weave even hard things together for good for those who love Him.'
  },
  { 
    reference: 'Jeremiah 29:11',
    verse: 'For I know the plans I have for you, declares the Lord, plans for welfare and not for evil, to give you a future and a hope.',
    question: 'What kind of plans does God say He has?',
    keywords: ['hope', 'future', 'good', 'welfare', 'peace', 'not evil', 'plan'],
    need: 1,
    explain: 'God’s plans are for your good — a future filled with hope, not destruction.'
  },
  {
    reference: 'Matthew 11:28',
    verse: 'Come to me, all who labor and are heavy laden, and I will give you rest.',
    question: 'Who is Jesus inviting, and what does He offer?',
    keywords: ['rest', 'come', 'tired', 'burden', 'weary', 'heavy', 'jesus', 'labor'],
    need: 1,
    explain: 'Jesus invites the tired and burdened to come to Him and receive true rest.'
  },
  {
    reference: 'Proverbs 3:5-6',
    verse: 'Trust in the Lord with all your heart, and do not lean on your own understanding. In all your ways acknowledge him, and he will make straight your paths.',
    question: 'What are we told NOT to lean on?',
    keywords: ['own', 'understanding', 'self', 'wisdom', 'yourself', 'trust'],
    need: 1,
    explain: 'Don’t rely only on your own wisdom — trust God fully and He will direct your path.'
  },
  {
    reference: 'Isaiah 41:10',
    verse: 'Fear not, for I am with you; be not dismayed, for I am your God; I will strengthen you, I will help you, I will uphold you with my righteous right hand.',
    question: 'Why does God say “fear not”?',
    keywords: ['with', 'god', 'strengthen', 'help', 'uphold', 'present', 'not alone'],
    need: 1,
    explain: 'Because He is with you — He strengthens, helps, and upholds you.'
  },
  {
    reference: 'Joshua 1:9',
    verse: 'Have I not commanded you? Be strong and courageous. Do not be frightened, and do not be dismayed, for the Lord your God is with you wherever you go.',
    question: 'What reason does God give for being strong and courageous?',
    keywords: ['with', 'god', 'wherever', 'present', 'not alone'],
    need: 1,
    explain: 'Courage comes from knowing God goes with you wherever you go.'
  },
  {
    reference: '1 Corinthians 13:4',
    verse: 'Love is patient and kind; love does not envy or boast; it is not arrogant.',
    question: 'Name two things this verse says love IS or is NOT.',
    keywords: ['patient', 'kind', 'envy', 'boast', 'arrogant', 'proud'],
    need: 2,
    explain: 'Biblical love is patient and kind — not jealous, boastful, or arrogant.'
  },
  {
    reference: 'Ephesians 2:8-9',
    verse: 'For by grace you have been saved through faith. And this is not your own doing; it is the gift of God, not a result of works, so that no one may boast.',
    question: 'How are we saved according to this verse?',
    keywords: ['grace', 'faith', 'gift', 'not works', 'god', 'not own'],
    need: 2,
    explain: 'Salvation is by grace through faith — a gift from God, not earned by works.'
  },
  {
    reference: 'Hebrews 11:1',
    verse: 'Now faith is the assurance of things hoped for, the conviction of things not seen.',
    question: 'How does this verse define faith?',
    keywords: ['hope', 'assurance', 'conviction', 'not seen', 'trust', 'believe'],
    need: 1,
    explain: 'Faith is confident trust in what we hope for and evidence of what we cannot yet see.'
  },
  {
    reference: 'Matthew 22:37',
    verse: 'And he said to him, “You shall love the Lord your God with all your heart and with all your soul and with all your mind.”',
    question: 'How completely does Jesus say we should love God?',
    keywords: ['all', 'heart', 'soul', 'mind', 'everything', 'whole'],
    need: 1,
    explain: 'With everything — heart, soul, and mind. Total devotion.'
  },
  {
    reference: 'Galatians 5:22-23',
    verse: 'But the fruit of the Spirit is love, joy, peace, patience, kindness, goodness, faithfulness, gentleness, self-control; against such things there is no law.',
    question: 'Name at least two fruits of the Spirit listed here.',
    keywords: ['love', 'joy', 'peace', 'patience', 'kindness', 'goodness', 'faithfulness', 'gentleness', 'self-control', 'self control'],
    need: 2,
    explain: 'The Spirit produces character like love, joy, peace, patience, kindness, and more in a believer’s life.'
  },
  {
    reference: 'Romans 12:2',
    verse: 'Do not be conformed to this world, but be transformed by the renewal of your mind, that by testing you may discern what is the will of God, what is good and acceptable and perfect.',
    question: 'What should happen to our mind instead of copying the world?',
    keywords: ['renew', 'transform', 'mind', 'not conform', 'will of god'],
    need: 1,
    explain: 'Don’t copy the world’s pattern — let God renew your mind so you can know His will.'
  },
  {
    reference: '2 Timothy 1:7',
    verse: 'For God gave us a spirit not of fear but of power and love and self-control.',
    question: 'What did God NOT give us, and what DID He give?',
    keywords: ['fear', 'power', 'love', 'self-control', 'self control', 'discipline'],
    need: 2,
    explain: 'God didn’t give a spirit of fear — He gave power, love, and self-control.'
  },
  {
    reference: 'Psalm 46:1',
    verse: 'God is our refuge and strength, a very present help in trouble.',
    question: 'When is God a help, according to this verse?',
    keywords: ['trouble', 'present', 'refuge', 'strength', 'help', 'always'],
    need: 1,
    explain: 'In trouble — God is a present refuge and strength, not distant.'
  },
  {
    reference: 'John 14:6',
    verse: 'Jesus said to him, “I am the way, and the truth, and the life. No one comes to the Father except through me.”',
    question: 'What three things does Jesus claim to be?',
    keywords: ['way', 'truth', 'life'],
    need: 2,
    explain: 'Jesus is the only way to the Father — the way, the truth, and the life.'
  },
  {
    reference: 'Matthew 5:14',
    verse: 'You are the light of the world. A city set on a hill cannot be hidden.',
    question: 'What does Jesus call His followers here, and what does that imply?',
    keywords: ['light', 'world', 'visible', 'shine', 'city', 'hill', 'example'],
    need: 1,
    explain: 'Believers are light — meant to be visible and point others to God, not hidden.'
  },
  {
    reference: '1 Peter 5:7',
    verse: 'Casting all your anxieties on him, because he cares for you.',
    question: 'Why can we cast our anxieties on God?',
    keywords: ['care', 'cares', 'love', 'concern', 'him'],
    need: 1,
    explain: 'Because He cares for you — your worries matter to Him.'
  }
];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function scoreAnswer(answer, q) {
  const lower = answer.toLowerCase();
  let hits = 0;
  for (const kw of q.keywords) {
    if (lower.includes(kw.toLowerCase())) hits++;
  }
  return hits >= (q.need || 1);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('biblequiz')
    .setDescription('Fun Bible quiz — read a verse, type what it means!')
    .addIntegerOption(opt =>
      opt.setName('questions')
        .setDescription('How many questions? (3–15, default 7)')
        .setMinValue(3)
        .setMaxValue(15)
        .setRequired(false)
    ),

  async execute(interaction) {
    const count = interaction.options.getInteger('questions') || 7;
    const questions = shuffle(QUIZ_BANK).slice(0, Math.min(count, QUIZ_BANK.length));
    const userId = interaction.user.id;
    const channel = interaction.channel;

    await interaction.deferReply({ ephemeral: true });
    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`${BIBLE} Bible Quiz`)
          .setDescription(
            `**${interaction.user.displayName}**, let's go!\n\n` +
            `I'll drop a verse. **Type what it means** in your own words.\n` +
            `${questions.length} questions · ~45 seconds each\n\n` +
            `No multiple choice — just you and the Word 📖`
          )
      ]
    });
    await closeSilently(interaction);

    let score = 0;

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];

      const qEmbed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`${BIBLE} Question ${i + 1} / ${questions.length}`)
        .setDescription(
          `**${q.reference}**\n\n` +
          `*“${q.verse}”*\n\n` +
          `**${q.question}**\n\n` +
          `_Type your answer in chat…_`
        );

      await channel.send({ embeds: [qEmbed] });

      let answered = false;
      let userAnswer = '';

      try {
        const collected = await channel.awaitMessages({
          filter: m => m.author.id === userId && !m.author.bot && m.content.trim().length > 0,
          max: 1,
          time: 45_000,
          errors: ['time']
        });
        userAnswer = collected.first().content.trim();
        answered = true;
      } catch {
        answered = false;
      }

      if (!answered) {
        await channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xFEE75C)
              .setDescription(`⏰ Time's up on **${q.reference}**!\n\n💡 ${q.explain}`)
          ]
        });
      } else {
        const correct = scoreAnswer(userAnswer, q);
        if (correct) score++;

        await channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(correct ? 0x57F287 : 0xED4245)
              .setTitle(correct ? '✅ Solid!' : '❌ Not quite')
              .setDescription(
                `You said: *“${userAnswer.slice(0, 200)}${userAnswer.length > 200 ? '…' : ''}”*\n\n` +
                `💡 ${q.explain}`
              )
          ]
        });
      }

      // small pause between questions
      if (i < questions.length - 1) {
        await new Promise(r => setTimeout(r, 1200));
      }
    }

    const percent = Math.round((score / questions.length) * 100);
    let verdict = 'Keep digging into the Word — growth is the goal! 📖';
    if (percent === 100) verdict = 'Perfect score! You know the Word 🔥';
    else if (percent >= 80) verdict = 'Excellent — well done! 🙌';
    else if (percent >= 60) verdict = 'Good job! Keep growing 💪';
    else if (percent >= 40) verdict = 'Nice effort — review those verses and try again!';

    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`${BIBLE} Quiz Complete`)
          .setDescription(
            `**${interaction.user.displayName}** scored **${score}/${questions.length}** (${percent}%)\n\n${verdict}`
          )
          .setFooter({ text: 'Jesus Bot Bible Quiz' })
      ]
    });
  }
};
