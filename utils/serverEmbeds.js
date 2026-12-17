const { EmbedBuilder } = require('discord.js');
const {
  RULES_BANNER_URL,
  WELCOME_BANNER_URL,
  SUPPORT_SERVER_INVITE
} = require('../config');
const { PRAYING, CROSS } = require('./emojis');

function buildRulesEmbed() {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setImage(RULES_BANNER_URL)
    .setTitle('📜 Community Terms & Server Rules')
    .setDescription(
      'Welcome to the Jesus Bot Support Server. ✝️\n' +
      'These rules apply in every channel, voice call, thread, direct message, bot interaction, and community-linked activity. ' +
      'They exist to keep this community safe, respectful, lawful, and helpful for everyone.'
    )
    .addFields(
      { name: '🤝 Respect & Conduct', value: 'Treat every member, guest, staff member, and developer with respect. Harassment, bullying, insults, discrimination, hate, targeted ridicule, unwanted attention, impersonation, or personal attacks are not allowed.' },
      { name: '⚠️ No Trolling or Disruption', value: 'Do not troll members or intentionally disturb conversations, support sessions, events, prayers, radio rooms, or voice chats. Repeated trolling, baiting, fake reports, mic abuse, disruptive sounds, or deliberately wasting staff time may result in a warning, timeout, voice restriction, removal of JesusBot access, kick, or ban.' },
      { name: '🎙️ JesusBot Voice & AI Use', value: 'Use JesusBot voice features and AI responsibly. Do not interrupt others, deliberately misuse voice commands, generate harmful or deceptive content, impersonate JesusBot or staff, or turn religious conversations into spam or harassment. Serious or repeated misuse may be restricted at bot level or reported to server staff.' },
      { name: '🚫 No Spam or Raiding', value: 'Do not send spam, repeated messages, excessive mentions, emoji floods, mass reactions, unsolicited direct messages, command flooding, coordinated disruption, raid activity, or repeated low-value posts.' },
      { name: '📢 No Unauthorized Advertising', value: 'Do not advertise servers, bots, websites, products, social media, fundraisers, paid services, or promotions unless staff has given permission. This includes advertisements sent through DMs, links, embeds, profiles, or bot commands.' },
      { name: '🔒 Mature or Dangerous Content', value: 'Sexual, graphic, excessively violent, self-harm, illegal, extremist, fraudulent, or otherwise disturbing content is prohibited. Do not encourage dangerous behavior or exploit others, especially minors.' },
      { name: '🛡️ Safety & Privacy', value: 'Never share or solicit passwords, tokens, recovery codes, API keys, payment details, private addresses, phone numbers, personal records, or another person\'s identifying information. Staff will never ask for your password or bot token.' },
      { name: '👤 Consent & Doxxing', value: 'Do not share private conversations, screenshots, recordings, personal details, or identifying information without informed consent. Doxxing, stalking, blackmail, threats, or encouraging others to target someone will lead to immediate enforcement.' },
      { name: '🛠️ Support Channel Use', value: 'Use the appropriate channel or ticket for help. Describe the issue clearly, include useful evidence, and keep replies relevant. Do not use support channels to argue, advertise, ping staff repeatedly, or demand immediate action.' },
      { name: '🐛 Bug Reports & Exploitation', value: 'Report bugs privately or through the proper support process. Do not intentionally exploit bugs, bypass limitations, test attacks, manipulate permissions, or disclose a security issue publicly. Valid reports should include steps to reproduce and no sensitive data.' },
      { name: '🤖 Bot Abuse & Automation', value: 'Do not crash, flood, reverse engineer, bypass, manipulate, or exploit JesusBot or any service used by it. Unauthorized bots, self-bots, account automation, API abuse, and attempts to evade limits or bans are prohibited.' },
      { name: '💳 Payments & Subscriptions', value: 'Do not bypass payments, abuse trials or refunds, share paid access, misrepresent subscription status, or falsify receipts. Report billing problems privately through the designated support process.' },
      { name: '✝️ Faith & Belief', value: 'This is a Christian community, but respectful disagreement is allowed. Do not use Scripture or faith as an excuse to attack, mock, shame, threaten, or harass another person. No deceptive or manipulative religious claims may be used to intimidate members.' },
      { name: '📚 Honest & Lawful Use', value: 'Do not impersonate staff or officials, use false identities, submit forged evidence, commit fraud, promote illegal activity, facilitate piracy, or violate copyright, licensing, platform, or local laws.' },
      { name: '👥 Account Responsibility', value: 'You are responsible for every action taken from your account. Sharing accounts, using alternate accounts to evade moderation, evading bans or restrictions, ban evasion, and coordinated rule breaking are prohibited.' },
      { name: '👮 Respect Moderation', value: 'Follow lawful staff instructions and remain calm during enforcement. Do not argue in public channels, retaliate against staff or reporters, leak moderation information, or campaign against a member for a moderation decision.' },
      { name: '📝 Appeals & False Reports', value: `If you believe an action was made in error, join the support server at ${SUPPORT_SERVER_INVITE} and submit an appeal or ticket with a concise explanation and any relevant evidence. False, malicious, or repeated bad-faith reports may be punished. Appeals are reviewed fairly but are not guaranteed to succeed.` },
      { name: "⚠️ Discord Rules", value: "All members must also follow Discord's Terms of Service, Community Guidelines, and applicable age, privacy, and acceptable-use policies." },
      { name: '📌 Staff Judgment', value: 'Staff may address behavior not specifically listed when it clearly harms users, damages trust, threatens safety, or disrupts the community. Context, intent, severity, and prior behavior may be considered.' },
      { name: '⚖️ Enforcement', value: 'Consequences may include a deleted message, correction, warning, mute or timeout, feature restriction, voice restriction, loss of JesusBot access, kick, temporary ban, or permanent ban. Immediate bans or reports may be used for severe or urgent violations.' },
      { name: '🔄 Policy Updates', value: 'Rules may be updated as the bot, Discord, legal requirements, or community needs change. The latest rules and staff announcements apply. Continued use of the community or JesusBot means that you accept the current rules.' },
      { name: '\u200b', value: '*"Do not be deceived: God cannot be mocked. A man reaps what he sows."*\n— Galatians 6:7' }
    )
    .setFooter({ text: '✝️ May the Lord bless you and guide you. By using this server or JesusBot, you agree to follow these terms.' });
}

function buildWelcomeEmbed(member) {
  return new EmbedBuilder()
    .setColor(0x57F287)
    .setImage(WELCOME_BANNER_URL)
    .setTitle('✝️ Welcome to Jesus Bot!')
    .setDescription(
      `Welcome ${member}! 🙏\n\n` +
      "You are warmly welcome in the name of the Lord! We are happy to have you join the Jesus Bot community.\n\n" +
      'Please take a moment to read the rules and check the announcements to stay updated with the latest news, changes, and important information.\n\n' +
      'If you need any help with Jesus Bot, feel free to ask in the appropriate support channel. Our team will be happy to assist you.\n\n' +
      'We hope you enjoy your time here, meet great people, and find this community helpful and encouraging.\n\n' +
      'God bless you for joining us, and may the Lord guide and protect you always. ✝️🙏'
    )
    .setFooter({ text: 'Jesus Bot Support Server' });
}

const SERVER_INTRODUCTION_TITLE = "✝️ **Peace be with you! I'm JesusBot.**";

function buildServerIntroductionText(guildName) {
  return `${SERVER_INTRODUCTION_TITLE}

Thank you so much for inviting me to **${guildName}**! I'm truly happy to be here and I look forward to becoming part of your wonderful community.

I'm here to help us grow in faith, explore God's Word, pray together, encourage one another and build a community centered on Christ. Whether you want to learn more about the Bible, ask questions, share a prayer request or simply spend time fellowshipping with others, you're always welcome!

📖 **Explore God's Word**

Use \`/help\` to discover all my commands. You can also try \`/biblequiz\` for a fun Scripture challenge with your friends or use \`/aichat\` to ask questions about the Bible, Christianity and matters of faith.

🙏 **Prayer & Daily Encouragement**

Let's keep God's Word alive in our daily lives! You can schedule prayers, Bible verses, daily reflections and words of encouragement for your community using \`/autoprayer\`, \`/autoverse\`, \`/autoreflection\`, and \`/dailylight\`.

These features are here to help keep everyone encouraged, strengthen their faith and remind them of God's love and promises every day.

🎙️ **Talk to JesusBot in Voice Channels!**

Yes, you can actually talk to me in a voice channel using \`/aivoice\`!

You can ask me to preach, share an encouraging message, lead a prayer, discuss Scripture, or simply have a meaningful conversation about matters of faith. Whatever helps spread God's Word, strengthen someone's faith, or encourage others, let's do it! After all, we're here to be part of God's work.

🛡️ **Moderation & Server Management**

I also come with moderation features to help keep your server safe, organized, and welcoming for everyone. I want to make things easier for server owners while allowing communities to focus on what truly matters.

❤️ **A Little Something About JesusBot's Future**

JesusBot will initially be free to use! Our premium plans will officially take effect on **February 1st, 2027**.

The support from premium subscriptions will go towards hosting costs, maintaining the bot, introducing new features, and making continuous improvements.

As the developer, I want you to know that I'm committed to making JesusBot better. There are still so many ideas and features I want to bring to life, and this is only the beginning. I'm genuinely excited about what's ahead!

**I promise you, you'll enjoy having JesusBot in your server!** I'll keep working hard to improve the bot and make it even more useful and enjoyable for your community.

Once again, thank you for welcoming me. I'm grateful to be part of your community, and I pray that this server becomes a place where people can grow in faith, find encouragement, support one another, and draw closer to Jesus Christ.

**May God bless you, your members, and everything you do here.**

*The Lord bless you and keep you. ❤️🙏*

**With love,**
**JesusBot** ✝️`;
}

function buildServerIntroductionEmbed(guild) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setThumbnail(guild.client.user.displayAvatarURL())
    .setTitle("✝️ Peace be with you! I'm JesusBot.")
    .setDescription(buildServerIntroductionText(guild.name));
}

function buildGoodbyeEmbed(member) {
  return new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle(`👋 See you around, ${member.user.tag}!`)
    .setDescription(
      `Thanks for being part of our community. We hope to see you again sometime!\n\n` +
      `May God bless you and guide you wherever you go. ${PRAYING}\n` +
      `Stay blessed! ${CROSS}`
    );
}

module.exports = {
  buildRulesEmbed,
  buildWelcomeEmbed,
  buildServerIntroductionText,
  buildServerIntroductionEmbed,
  buildGoodbyeEmbed
};
