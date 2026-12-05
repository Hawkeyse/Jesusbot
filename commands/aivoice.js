const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const {
  startSession,
  stopSession,
  getSession,
  cleanupSession,
  waitForSessionChunks
} = require('../utils/voiceSession');
const { voiceChat, generateSermonSegment, readChannelAloud, answerSermonQuestion, pickNextSermonTopic, prayForRequest, generatePrayerSegment } = require('../utils/aiChristian');
const { speakInVoice, stopVoicePlayback, waitForPlaybackDrain } = require('../utils/tts');
const { getPlan, hasPremiumAccess } = require('../utils/subscription');
const { getUsage, addUsage } = require('../utils/transcribeUsage');
const { checkAiAccess, billMinutes, outOfMinutesMessage, FREE_MINUTES } = require('../utils/aiUsage');
const { isFfmpegAvailable } = require('../utils/ffmpegCheck');
const { closeSilently } = require('../utils/interactionHelpers');
const { NO, ENABLE, MIC, CROSS, IN, OUT } = require('../utils/emojis');
const AivoiceSettings = require('../models/AivoiceSettings');

const VOICE_SESSION_TYPES = ['aivoice'];

// Real connected time counts against both the plan's VC transcription budget
// and the server's free AI Voice minutes, so every place a session ends goes
// through here rather than calling addUsage on its own.
async function billVoiceTime(guildId, minutes) {
  await Promise.all([
    addUsage(guildId, minutes).catch(err => console.error('[aivoice] VC usage billing failed:', err)),
    billMinutes(guildId, 'aivoice', minutes).catch(err => console.error('[aivoice] AI Voice billing failed:', err))
  ]);
}

const READ_CHANNEL_MESSAGE_COUNT = 10;
// Safety cap on a single timed-prayer grant/extension, regardless of what a
// moderator asks for — keeps one request from draining a whole plan's budget.
const MAX_TIMED_PRAYER_MINUTES = 60;
// How long to listen for a moderator to grant more time once a timed prayer
// wraps up, before just closing it out.
const TIMED_PRAYER_CONTINUE_WINDOW_MS = 45_000;

// A full sermon is built and spoken as a sequence of segments, not one giant
// request — ElevenLabs caps how much text one call can synthesize, and this
// also lets speech start almost immediately instead of waiting on one huge
// generation. ~10 segments at ~350-450 words each lands in the neighborhood
// of a full 30-minute message at a calm, unhurried speaking pace.
const SERMON_OUTLINE = [
  { instruction: 'Open warmly, greet the listeners like a pastor starting a service, introduce the topic, and include one light, relatable, gently warm moment to put people at ease.' },
  { instruction: 'Deliver the first main point: ground it in a specific Bible passage, explain what it means in plain language, and why it matters today.' },
  { instruction: 'Deliver the second main point, building on the first. Use a relatable everyday story or illustration to make it vivid.' },
  { instruction: 'Deliver the third main point, going deeper — speak to real struggle, doubt, or hardship people carry, and offer genuine comfort from Scripture.' },
  { instruction: "Deliver the fourth main point, focused on hope and God's faithfulness. Include a brief, warm, story-like moment (framed as illustrative, not claimed as a specific real event)." },
  { instruction: 'Deliver the fifth main point on practical application — what should someone actually do this week in response to this message?' },
  { instruction: 'Deliver the sixth point, tying back to the opening theme. It is welcome to include one more light, relatable, warm moment here.' },
  { instruction: 'Deliver the seventh point: a call to trust and surrender to God in whatever they are facing right now.' },
  { instruction: 'Deliver the eighth point: cast vision for what walking this out looks like, with real encouragement and warmth.' },
  { instruction: 'Bring the message to a close: summarize the heart of it in a few sentences, then move into a heartfelt closing prayer on behalf of the listeners, ending with "Amen."' }
];

async function resolveDisplayName(guild, userId) {
  let member = guild.members.cache.get(userId);
  if (!member) member = await guild.members.fetch(userId).catch(() => null);
  return member ? member.displayName : 'Someone';
}

function estimateSpokenSeconds(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return (words / 130) * 60; // ~130 words per minute at a calm, unhurried pace
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aivoice')
    .setDescription('Talk with the AI using voice chat')
    .addSubcommand(sub =>
      sub.setName('start')
        .setDescription('Join your voice channel and talk with the AI')
    )
    .addSubcommand(sub =>
      sub.setName('setup')
        .setDescription('Choose a text channel the AI can read aloud on request')
        .addChannelOption(opt =>
          opt.setName('channel')
            .setDescription('Text channel for prayer requests or questions')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('stop')
        .setDescription('End the voice chat and leave the channel')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show whether an AI voice chat is active')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    // ---------- SETUP ----------
    if (sub === 'setup') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: `${NO} You need Manage Server permission to do that.`, ephemeral: true });
      }
      const channel = interaction.options.getChannel('channel');

      await interaction.deferReply({ ephemeral: true });

      await AivoiceSettings.findOneAndUpdate(
        { guildId },
        { guildId, readChannelId: channel.id },
        { upsert: true }
      );

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(`${ENABLE} I'll read from ${channel} when a moderator asks me to during a voice session.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    // ---------- START ----------
    if (sub === 'start') {
      if (!isFfmpegAvailable()) {
        return interaction.reply({
          content:
            `${NO} Voice AI is unavailable right now — the audio converter (ffmpeg) isn't installed ` +
            `correctly on this bot's host.\nAsk the bot owner to run \`npm install\` fresh **on the host itself** ` +
            `(not copy \`node_modules\` from another machine/OS), then try again.`,
          ephemeral: true
        });
      }

      const access = await checkAiAccess(guildId, 'aivoice');
      if (!access.allowed) {
        return interaction.reply({ content: `${NO} ${outOfMinutesMessage('aivoice')}`, ephemeral: true });
      }

      const voiceChannel = interaction.member.voice.channel;
      if (!voiceChannel) {
        return interaction.reply({ content: `${NO} You need to be in a voice channel first.`, ephemeral: true });
      }

      if (getSession(guildId)) {
        return interaction.reply({ content: '⚠️ A voice session is already in progress in this server.', ephemeral: true });
      }

      // Free servers run on their 40 free AI Voice minutes; paid plans draw
      // this time from the plan's monthly VC allowance instead.
      const usage = await getUsage(guildId);
      if (access.paid && usage.remainingMinutes <= 0) {
        return interaction.reply({
          content:
            `${NO} **Voice minutes exhausted.** This server has used all **${usage.limitMinutes} min** of VC time ` +
            `for this billing period. Upgrade with \`/subscribemenu\` to keep going.`,
          ephemeral: true
        });
      }
      const budgetMinutes = access.paid ? usage.remainingMinutes : access.remainingMinutes;
      const budgetLabel = !Number.isFinite(budgetMinutes)
        ? 'unlimited access'
        : access.paid
          ? `${usage.limitMinutes} min/mo plan limit`
          : `${FREE_MINUTES} free AI Voice min`;

      const guild = interaction.guild;
      const textChannel = interaction.channel;
      const history = [];

      await interaction.deferReply({ ephemeral: true });

      // ---------- Full sermon, triggered mid-conversation ----------
      // Runs in the same live session (still listening the whole time) so
      // someone can speak up mid-sermon with a question. Rather than cutting
      // the bot off mid-sentence, whatever's said while a segment is playing
      // is queued and answered right after that point finishes, then the
      // sermon continues — the way an actual pastor would field a question.
      async function runSermon(explicitTopic) {
        const plan = await getPlan(guildId);
        if (!hasPremiumAccess(plan)) {
          const decline =
            `A full sermon like that takes real time, so that one's a paid-plan feature — but I'm glad to ` +
            `keep talking with you, or share a shorter word right now if you'd like.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        const sermonUsage = await getUsage(guildId);
        if (sermonUsage.remainingMinutes < 5) {
          const decline =
            `I don't have enough voice minutes left this period to preach a full message right now — ` +
            `an admin can check \`/subscribemenu\` for more.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        const active = getSession(guildId);
        if (!active || active !== session) return;

        active.preaching = true;
        active.pendingQuestions = [];

        const budgetSeconds = sermonUsage.remainingMinutes * 60;

        // No topic requested — continue the ongoing series instead of
        // repeating the last message. An explicit topic always overrides it.
        const seriesSettings = await AivoiceSettings.findOne({ guildId });
        const topic = explicitTopic || (seriesSettings && seriesSettings.nextSermonTopic) || undefined;
        const isContinuation = !explicitTopic && seriesSettings && seriesSettings.lastSermonTopic;

        let nextTopic = null;
        try {
          nextTopic = await pickNextSermonTopic(topic);
        } catch (err) {
          console.error('[aivoice] next topic pick failed:', err.message);
        }

        await textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x57F287)
              .setTitle(`${MIC} Preaching Now`)
              .setDescription(
                `Settling in for a full message${topic ? ` on **${topic}**` : ''}.\n\n` +
                `This runs long (aiming for a full sermon-length message) — speak up or @mention me in ` +
                `chat any time and I'll answer right after finishing the point I'm on.`
              )
          ]
        }).catch(() => {});

        let previousText = '';
        let estimatedSecondsSoFar = 0;
        let segmentsDelivered = 0;

        for (let i = 0; i < SERMON_OUTLINE.length; i++) {
          if (getSession(guildId) !== session) break; // stopped externally

          const isLastOutline = i === SERMON_OUTLINE.length - 1;
          // Running low on the plan's remaining minutes — jump straight to the
          // closing segment instead of an abrupt cutoff mid-sermon.
          const forceClose = !isLastOutline && estimatedSecondsSoFar > budgetSeconds - 90;
          const segment = forceClose ? SERMON_OUTLINE[SERMON_OUTLINE.length - 1] : SERMON_OUTLINE[i];
          const isLast = forceClose || isLastOutline;

          let instruction = segment.instruction;
          if (i === 0 && isContinuation) {
            instruction += ` Briefly and warmly reference that last time together the message was about ` +
              `"${seriesSettings.lastSermonTopic}", like picking back up with old friends, before moving into today's topic.`;
          }
          if (isLast && nextTopic) {
            instruction += ` Before the closing prayer, warmly tell them that on your next visit together ` +
              `you'll be talking about "${nextTopic}" — build a little natural anticipation for it, then move ` +
              `into the heartfelt closing prayer ending with "Amen."`;
          }

          let text;
          try {
            text = await generateSermonSegment({
              topic,
              instruction,
              isFirst: i === 0,
              isLast,
              previousText
            });
          } catch (err) {
            console.error('[aivoice] sermon segment generation failed:', err.message);
            break;
          }

          if (getSession(guildId) !== session) break; // stopped while generating

          previousText = text;
          estimatedSecondsSoFar += estimateSpokenSeconds(text);
          segmentsDelivered++;

          try {
            await speakInVoice(session.connection, guildId, text);
            await waitForPlaybackDrain(guildId);
          } catch (err) {
            console.error('[aivoice] sermon speak failed:', err.message);
          }

          if (getSession(guildId) !== session) break; // stopped while speaking

          // Natural pause between points — this is where a real pastor would
          // take a question. Anything asked (out loud, or @mentioned in chat)
          // while that last point was being delivered gets answered now,
          // before moving on. Not done after the closing segment — a
          // question right after "Amen" would step on the ending.
          if (!isLast && active.pendingQuestions.length) {
            const questions = active.pendingQuestions.splice(0);
            let prayersInThisPause = 0;
            for (const q of questions) {
              if (getSession(guildId) !== session) break;

              let result;
              try {
                result = await answerSermonQuestion(q.text);
              } catch (err) {
                console.error('[aivoice] sermon Q&A failed:', err.message);
                continue;
              }

              // A prayer request mid-sermon gets an actual prayer, not a quick
              // reply — finish it fully before moving on to anything else queued.
              if (result.tool === 'pray_for_request') {
                let prayerText;
                try {
                  prayerText = await prayForRequest((result.args && result.args.request) || q.text, q.askedBy, prayersInThisPause > 0);
                  prayersInThisPause++;
                } catch (err) {
                  console.error('[aivoice] sermon prayer failed:', err.message);
                  continue;
                }

                estimatedSecondsSoFar += estimateSpokenSeconds(prayerText);
                textChannel.send({
                  embeds: [
                    new EmbedBuilder()
                      .setColor(0x5865F2)
                      .setTitle(`${MIC} Praying for ${q.askedBy}`)
                      .setDescription(prayerText.length > 1000 ? `${prayerText.slice(0, 1000)}...` : prayerText)
                  ]
                }).catch(() => {});

                try {
                  await speakInVoice(session.connection, guildId, prayerText);
                  await waitForPlaybackDrain(guildId);
                  await speakInVoice(session.connection, guildId, "Alright — now, let's pick back up where we were.");
                  await waitForPlaybackDrain(guildId);
                } catch (err) {
                  console.error('[aivoice] sermon prayer speak failed:', err.message);
                }
                continue;
              }

              const answer = result.text;
              estimatedSecondsSoFar += estimateSpokenSeconds(answer);

              textChannel.send(`${CROSS} **Jesus Bot** (to ${q.askedBy}): ${answer}`).catch(() => {});

              try {
                await speakInVoice(session.connection, guildId, answer);
                await waitForPlaybackDrain(guildId);
              } catch (err) {
                console.error('[aivoice] sermon Q&A speak failed:', err.message);
              }
            }
          }

          if (isLast) break;
        }

        await waitForPlaybackDrain(guildId);

        const durationMinutes = Math.max(1, Math.round(estimatedSecondsSoFar / 60));

        if (segmentsDelivered > 0) {
          await AivoiceSettings.findOneAndUpdate(
            { guildId },
            { guildId, lastSermonTopic: topic || "God's faithfulness", nextSermonTopic: nextTopic || null },
            { upsert: true }
          ).catch(() => {});
        }

        const stillActive = getSession(guildId);
        if (stillActive === session) {
          stillActive.preaching = false;
          stillActive.pendingQuestions = [];

          textChannel.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x5865F2)
                .setDescription(
                  segmentsDelivered > 0
                    ? `${OUT} Sermon complete — about **${durationMinutes} minute(s)**. 🙏`
                    : `${NO} The sermon couldn't be generated. Check the error logs.`
                )
            ]
          }).catch(() => {});
        }
      }

      // ---------- Pray over a specific request, triggered mid-conversation ----------
      async function runPrayer(request, askedBy, isFollowUp = false) {
        let prayerText;
        try {
          prayerText = await prayForRequest(request, askedBy, isFollowUp);
        } catch (err) {
          console.error('[aivoice] prayer generation failed:', err.message);
          return;
        }

        if (getSession(guildId) !== session) return;

        textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865F2)
              .setTitle(`${MIC} Praying for ${askedBy}`)
              .setDescription(prayerText.length > 1000 ? `${prayerText.slice(0, 1000)}...` : prayerText)
          ]
        }).catch(() => {});

        try {
          await speakInVoice(session.connection, guildId, prayerText);
          await waitForPlaybackDrain(guildId);
        } catch (err) {
          console.error('[aivoice] prayer speak failed:', err.message);
        }
      }

      // Listens for a moderator to say something like "continue"/"keep going"
      // (by voice, mid-timed-prayer interruptions land in pendingQuestions the
      // same way sermon interruptions do) within the given window. Resolves
      // true only if an affirmative response from an actual moderator arrives.
      function waitForModContinue(timeoutMs) {
        return new Promise(resolve => {
          const deadline = Date.now() + timeoutMs;

          const poll = setInterval(async () => {
            const active = getSession(guildId);
            if (!active || active !== session) {
              clearInterval(poll);
              resolve(false);
              return;
            }

            if (active.pendingQuestions.length) {
              const items = active.pendingQuestions.splice(0);
              for (const item of items) {
                const isAffirmative = /\b(continue|keep going|more time|extend|go ahead|please continue)\b/i.test(item.text)
                  || /^\s*yes\b/i.test(item.text);
                if (!isAffirmative) continue;

                const member = item.requestedByUserId
                  ? (guild.members.cache.get(item.requestedByUserId) || await guild.members.fetch(item.requestedByUserId).catch(() => null))
                  : null;
                if (member && member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
                  clearInterval(poll);
                  resolve(true);
                  return;
                }
              }
            }

            if (Date.now() >= deadline) {
              clearInterval(poll);
              resolve(false);
            }
          }, 2000);
        });
      }

      // ---------- Extended, timed prayer (mods only), triggered mid-conversation ----------
      // Same segmented-loop shape as runSermon, but for one sustained prayer
      // instead of an outline of points. When the requested time runs out, it
      // asks whether a moderator wants it to keep going rather than just
      // stopping cold or running forever unchecked.
      async function runTimedPrayer(request, askedBy, requestedMinutes) {
        const plan = await getPlan(guildId);
        if (!hasPremiumAccess(plan)) {
          const decline =
            `An extended, timed prayer like that is a paid-plan feature — but I'm glad to pray for this right now.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          return runPrayer(request, askedBy);
        }

        const prayerUsage = await getUsage(guildId);
        if (prayerUsage.remainingMinutes < 2) {
          const decline =
            `I don't have enough voice minutes left this period for an extended prayer — but let me pray for this now.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          return runPrayer(request, askedBy);
        }

        const active = getSession(guildId);
        if (!active || active !== session) return;

        const targetMinutes = Math.max(1, Math.min(requestedMinutes, prayerUsage.remainingMinutes, MAX_TIMED_PRAYER_MINUTES));
        const budgetSeconds = targetMinutes * 60;

        active.timedPraying = true;
        active.pendingQuestions = [];

        await textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x57F287)
              .setTitle(`${MIC} Extended Prayer — about ${targetMinutes} min`)
              .setDescription(`Praying for ${askedBy}${request ? ` — ${request}` : ''}.`)
          ]
        }).catch(() => {});

        let previousText = '';
        let estimatedSecondsSoFar = 0;
        let segmentsDelivered = 0;

        while (true) {
          if (getSession(guildId) !== session) break;

          const isFirst = segmentsDelivered === 0;
          const isLast = estimatedSecondsSoFar > budgetSeconds - 60;

          let text;
          try {
            text = await generatePrayerSegment({ request, askedBy, isFirst, isLast, previousText });
          } catch (err) {
            console.error('[aivoice] timed prayer segment failed:', err.message);
            break;
          }

          if (getSession(guildId) !== session) break;

          previousText = text;
          estimatedSecondsSoFar += estimateSpokenSeconds(text);
          segmentsDelivered++;

          try {
            await speakInVoice(session.connection, guildId, text);
            await waitForPlaybackDrain(guildId);
          } catch (err) {
            console.error('[aivoice] timed prayer speak failed:', err.message);
          }

          if (getSession(guildId) !== session) break;
          if (isLast) break;

          // Same natural-pause pattern as the sermon: anything asked while
          // that segment was playing gets a quick answer before continuing.
          if (active.pendingQuestions.length) {
            const questions = active.pendingQuestions.splice(0);
            for (const q of questions) {
              if (getSession(guildId) !== session) break;
              let qa;
              try {
                qa = await answerSermonQuestion(q.text);
              } catch (err) {
                console.error('[aivoice] timed prayer Q&A failed:', err.message);
                continue;
              }
              const answer = qa.tool ? null : qa.text;
              if (!answer) continue;
              estimatedSecondsSoFar += estimateSpokenSeconds(answer);
              textChannel.send(`${CROSS} **Jesus Bot** (to ${q.askedBy}): ${answer}`).catch(() => {});
              try {
                await speakInVoice(session.connection, guildId, answer);
                await waitForPlaybackDrain(guildId);
              } catch (err) {
                console.error('[aivoice] timed prayer Q&A speak failed:', err.message);
              }
            }
          }
        }

        await waitForPlaybackDrain(guildId);

        const durationMinutes = Math.max(1, Math.round(estimatedSecondsSoFar / 60));

        if (getSession(guildId) !== session) return;

        const timeUpMsg =
          "I think my time is up for this one — if a moderator wants me to keep going, just say so, " +
          "otherwise I'll leave it there.";
        textChannel.send(`${CROSS} **Jesus Bot:** ${timeUpMsg}`).catch(() => {});
        try {
          await speakInVoice(session.connection, guildId, timeUpMsg);
          await waitForPlaybackDrain(guildId);
        } catch (err) {
          console.error('[aivoice] timed prayer wrap-up speak failed:', err.message);
        }

        const activeForWait = getSession(guildId);
        if (activeForWait === session) activeForWait.pendingQuestions = [];

        const granted = await waitForModContinue(TIMED_PRAYER_CONTINUE_WINDOW_MS);

        if (granted && getSession(guildId) === session) {
          const freshUsage = await getUsage(guildId);
          const extraMinutes = Math.min(requestedMinutes, freshUsage.remainingMinutes, MAX_TIMED_PRAYER_MINUTES);
          if (extraMinutes >= 1) {
            const okMsg = "Alright — let's keep going.";
            textChannel.send(`${CROSS} **Jesus Bot:** ${okMsg}`).catch(() => {});
            try {
              await speakInVoice(session.connection, guildId, okMsg);
              await waitForPlaybackDrain(guildId);
            } catch (err) {
              console.error('[aivoice] timed prayer continue speak failed:', err.message);
            }
            return runTimedPrayer(request, askedBy, extraMinutes);
          }
        }

        const closeActive = getSession(guildId);
        if (closeActive === session) {
          closeActive.timedPraying = false;
          closeActive.pendingQuestions = [];

          textChannel.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x5865F2)
                .setDescription(
                  segmentsDelivered > 0
                    ? `${OUT} Extended prayer complete — about **${durationMinutes} minute(s)**. 🙏`
                    : `${NO} The prayer couldn't be generated. Check the error logs.`
                )
            ]
          }).catch(() => {});
        }
      }

      // ---------- Sing a hymn/verse, triggered mid-conversation ----------
      async function runSing(lyrics, title) {
        textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865F2)
              .setTitle(`${MIC} Singing${title ? `: ${title}` : ''}`)
              .setDescription(lyrics.length > 1000 ? `${lyrics.slice(0, 1000)}...` : lyrics)
          ]
        }).catch(() => {});

        try {
          await speakInVoice(session.connection, guildId, lyrics, { sing: true });
        } catch (err) {
          console.error('[aivoice] sing failed:', err.message);
        }
      }

      // ---------- Read a channel aloud, triggered mid-conversation ----------
      async function runReadChannel(requestedByUserId) {
        const member = guild.members.cache.get(requestedByUserId) || await guild.members.fetch(requestedByUserId).catch(() => null);
        if (!member || !member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
          const decline = `That's something only one of the moderators can ask me to do — sorry about that.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        const settings = await AivoiceSettings.findOne({ guildId });
        if (!settings || !settings.readChannelId) {
          const decline = `No channel's been set up yet for me to read from — an admin can run \`/aivoice setup\` to pick one.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        const targetChannel = await guild.channels.fetch(settings.readChannelId).catch(() => null);
        if (!targetChannel) {
          const decline = `The channel set up for me to read from doesn't seem to exist anymore — an admin can run \`/aivoice setup\` again.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        const fetched = await targetChannel.messages.fetch({ limit: READ_CHANNEL_MESSAGE_COUNT }).catch(() => null);
        const messages = fetched
          ? [...fetched.values()]
              .filter(m => !m.author.bot && m.content.trim())
              .reverse()
              .map(m => ({ author: m.member?.displayName || m.author.username, content: m.content }))
          : [];

        if (!messages.length) {
          const decline = `I didn't find anything to read in ${targetChannel} right now.`;
          textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
          try { await speakInVoice(session.connection, guildId, decline); } catch {}
          return;
        }

        let spoken;
        try {
          spoken = await readChannelAloud(targetChannel.name, messages);
        } catch (err) {
          console.error('[aivoice] readchannel generation failed:', err.message);
          return;
        }

        textChannel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865F2)
              .setTitle(`${MIC} Read Aloud: #${targetChannel.name}`)
              .setDescription(spoken.length > 1000 ? `${spoken.slice(0, 1000)}...` : spoken)
          ]
        }).catch(() => {});

        try {
          await speakInVoice(session.connection, guildId, spoken);
        } catch (err) {
          console.error('[aivoice] readchannel speak failed:', err.message);
        }
      }

      // ---------- Dispatch one request (voice or @mention) to the right action ----------
      // Shared by live speech and text @mentions so both go through the same
      // busy/queue discipline: only one thing is ever spoken at a time, and
      // anything that arrives while busy waits its turn instead of talking
      // over whatever's already in progress.
      async function handleUserRequest(text, askedBy, requestedByUserId, isFollowUp = false) {
        const active = getSession(guildId);
        if (!active || active !== session) return;
        active.busy = true;

        try {
          history.push({ role: 'user', content: text });

          let result;
          try {
            result = await voiceChat(text, history, { toolsEnabled: true });
          } catch (err) {
            console.error('[aivoice] chat failed:', err.message);
            return;
          }

          if (result.tool === 'start_sermon') {
            history.push({ role: 'assistant', content: '(started preaching a full sermon)' });
            while (history.length > 16) history.shift();
            await runSermon(result.args && result.args.topic);
            return;
          }

          if (result.tool === 'read_channel') {
            history.push({ role: 'assistant', content: '(read the channel aloud)' });
            while (history.length > 16) history.shift();
            await runReadChannel(requestedByUserId);
            return;
          }

          if (result.tool === 'sing_hymn') {
            const lyrics = (result.args && result.args.lyrics) || '';
            const title = result.args && result.args.title;
            history.push({ role: 'assistant', content: `(sang${title ? ` "${title}"` : ' a hymn'})` });
            while (history.length > 16) history.shift();
            if (lyrics.trim()) await runSing(lyrics, title);
            return;
          }

          if (result.tool === 'pray_for_request') {
            history.push({ role: 'assistant', content: '(prayed over a request)' });
            while (history.length > 16) history.shift();

            const requestText = (result.args && result.args.request) || text;
            const durationMinutes = result.args && result.args.durationMinutes;

            if (durationMinutes && durationMinutes > 0) {
              const member = requestedByUserId
                ? (guild.members.cache.get(requestedByUserId) || await guild.members.fetch(requestedByUserId).catch(() => null))
                : null;

              if (member && member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
                await runTimedPrayer(requestText, askedBy, Math.round(durationMinutes));
                return;
              }

              const decline =
                `An extended, timed prayer like that is something only a moderator can ask for — but I'm glad to pray for this right now.`;
              textChannel.send(`${CROSS} **Jesus Bot:** ${decline}`).catch(() => {});
            }

            await runPrayer(requestText, askedBy, isFollowUp);
            return;
          }

          const reply = result.text;
          history.push({ role: 'assistant', content: reply });
          while (history.length > 16) history.shift();

          textChannel.send(`${CROSS} **Jesus Bot:** ${reply}`).catch(() => {});

          try {
            await speakInVoice(session.connection, guildId, reply);
          } catch (err) {
            console.error('[aivoice] speak failed:', err.message);
          }
        } finally {
          const stillActive = getSession(guildId);
          if (stillActive === session) {
            stillActive.busy = false;
          }
          drainQueue();
        }
      }

      // Once whatever was busy (a prayer, a reply, a channel read) finishes,
      // pick up the next thing that got queued while it was busy — one at a
      // time, in order, so a second prayer request always waits for the first
      // to actually finish instead of talking over it.
      function drainQueue() {
        const active = getSession(guildId);
        if (!active || active !== session) return;
        if (active.busy || active.preaching || active.timedPraying) return;
        if (!active.pendingRequests || !active.pendingRequests.length) return;
        const next = active.pendingRequests.shift();
        handleUserRequest(next.text, next.askedBy, next.requestedByUserId, true);
      }

      let session;
      try {
        session = await startSession(voiceChannel, interaction.user, {
          onLiveTranscript: async (userId, text) => {
            const name = await resolveDisplayName(guild, userId);
            textChannel.send(`${MIC} **${name}:** ${text}`).catch(() => {});
            session.handleMention(text, name, userId);
          },

          onSilenceRemind: () => {
            textChannel.send(
              `⏳ No one has spoken for **4 minutes**. Still listening — say something or use \`/aivoice stop\`.`
            ).catch(() => {});
          },

          onSilenceLeave: async () => {
            const active = getSession(guildId);
            if (!active) return;

            stopVoicePlayback(guildId);
            const durationMinutes = Math.max(1, Math.round((Date.now() - active.startedAt) / 60000));
            const stopped = stopSession(guildId);
            await waitForSessionChunks(stopped);
            cleanupSession(active);
            await billVoiceTime(guildId, durationMinutes);

            textChannel.send(`${OUT} Left the voice channel after **5 minutes** of silence.`).catch(() => {});
          },

          onDisconnect: async stopped => {
            stopVoicePlayback(guildId);
            const durationMinutes = Math.max(1, Math.round((Date.now() - stopped.startedAt) / 60000));
            await waitForSessionChunks(stopped);
            cleanupSession(stopped);
            await billVoiceTime(guildId, durationMinutes);
            textChannel.send(`${OUT} AI voice session ended because the voice connection was lost.`).catch(() => {});
          }
        }, 'aivoice');
      } catch (err) {
        console.error('[aivoice] startSession failed:', err.message);
        return interaction.editReply({
          content:
            `${NO} Could not join the voice channel.\n` +
            `\`\`\`${String(err.message).slice(0, 400)}\`\`\`\n` +
            `**Fix:** Node **≥ 22.12**, install \`@discordjs/voice@^0.19\` + \`@snazzah/davey\`, and allow outbound UDP.`
        });
      }

      session.busy = false;
      session.preaching = false;
      session.timedPraying = false;
      session.hasSpoken = false;
      session.pendingQuestions = [];
      session.pendingRequests = [];
      // Lets a text @mention anywhere in the server reach this same session
      // (see messageCreate.js) without that file needing to know anything
      // about sermons, prayer, or how busy/queueing works internally.
      session.handleMention = (text, askedBy, requestedByUserId) => {
        const active = getSession(guildId);
        if (!active || active !== session) return;
        active.hasSpoken = true;
        if (active.preaching || active.timedPraying) {
          active.pendingQuestions.push({ text, askedBy, requestedByUserId });
          return;
        }
        if (active.busy) {
          active.pendingRequests.push({ text, askedBy, requestedByUserId });
          return;
        }
        handleUserRequest(text, askedBy, requestedByUserId);
      };

      // If nobody's said anything shortly after joining, speak up first
      // instead of just waiting — like actually walking into the room.
      const greetTimer = setTimeout(async () => {
        const active = getSession(guildId);
        if (!active || active !== session || active.hasSpoken) return;

        const names = voiceChannel.members
          .filter(m => !m.user.bot)
          .map(m => m.displayName);

        const greeting = names.length
          ? `Hey, anyone here? I see ${names.join(', ')} — what are y'all up to?`
          : `Hey, anyone here?`;

        textChannel.send(`${CROSS} **Jesus Bot:** ${greeting}`).catch(() => {});
        try {
          await speakInVoice(session.connection, guildId, greeting);
        } catch (err) {
          console.error('[aivoice] greeting speak failed:', err.message);
        }
      }, 12_000);
      greetTimer.unref();

      // Enforce whichever budget applies — auto-stop when it's reached
      const capTimer = Number.isFinite(budgetMinutes) ? setTimeout(async () => {
        const active = getSession(guildId);
        if (!active) return;

        stopVoicePlayback(guildId);
        stopSession(guildId);
        await waitForSessionChunks(active);
        cleanupSession(active);
        await billVoiceTime(guildId, budgetMinutes);

        textChannel.send(
          `${OUT} Stopped — this server's ${budgetLabel} was reached.\n` +
          `Upgrade with \`/subscribemenu\` for more.`
        ).catch(() => {});
      }, budgetMinutes * 60 * 1000) : null;
      if (capTimer) {
        capTimer.unref();
        session.capTimer = capTimer;
      }

      await textChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle(`${MIC} AI Voice Chat Started`)
            .setDescription(
              `${IN} Joined **${voiceChannel.name}** — say something and I'll reply out loud.\n\n` +
              `• Speak naturally, I'll respond after you pause\n` +
              `• Ask me to preach a full sermon, pray over something specific, sing a hymn, or (mods) read a channel aloud\n` +
              `• Mods can ask for an extended, timed prayer (e.g. "pray for 30 minutes")\n` +
              `• @mention me in any text channel too — a prayer request works even mid-sermon\n` +
              `• Reminder after 4 min silence · leave after 5 min\n` +
              `• Remaining: **${Number.isFinite(budgetMinutes) ? `${budgetMinutes} min` : 'unlimited'}** (${budgetLabel})\n` +
              `• Use \`/aivoice stop\` to end the session`
            )
        ]
      }).catch(() => {});

      return closeSilently(interaction);
    }

    // ---------- STOP ----------
    if (sub === 'stop') {
      const session = getSession(guildId);
      if (!session || !VOICE_SESSION_TYPES.includes(session.type)) {
        return interaction.reply({
          content: session
            ? `${NO} A \`/transcribe\` session is active in this server, not AI voice — use \`/transcribe stop\` instead.`
            : `${NO} No active AI voice session in this server.`,
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      stopVoicePlayback(guildId);
      const durationMinutes = Math.max(1, Math.round((Date.now() - session.startedAt) / 60000));
      const stopped = stopSession(guildId);
      await waitForSessionChunks(stopped);
      cleanupSession(stopped);
      await billVoiceTime(guildId, durationMinutes);

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setDescription(`${OUT} AI voice session ended — **${durationMinutes} minute(s)** used.`);

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }

    // ---------- STATUS ----------
    if (sub === 'status') {
      await interaction.deferReply({ ephemeral: true });
      const session = getSession(guildId);

      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(`${MIC} AI Voice Status`);

      if (!session || !VOICE_SESSION_TYPES.includes(session.type)) {
        embed.setDescription('No active AI voice session.');
      } else {
        const minutes = Math.round((Date.now() - session.startedAt) / 60000);
        const label = session.preaching ? 'Preaching' : (session.timedPraying ? 'Praying (extended)' : 'Active');
        embed.setDescription(`${label} for ${minutes} minute(s) in <#${session.connection.joinConfig.channelId}>.`);
      }

      await interaction.channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    }
  }
};
