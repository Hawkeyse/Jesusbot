const { EmbedBuilder } = require('discord.js');
const { RULES_BANNER_URL, WELCOME_BANNER_URL } = require('../config');
const { PRAYING, CROSS } = require('./emojis');

function buildRulesEmbed() {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setImage(RULES_BANNER_URL)
    .setTitle('📜 Server Rules')
    .setDescription(
      'Welcome to the Jesus Bot Support Server. ✝️\n' +
      'Please follow these rules to keep the community safe, respectful, and helpful for everyone.'
    )
    .addFields(
      { name: '🤝 Respect Everyone', value: 'Treat members, staff, and developers with respect. Harassment, insults, bullying, discrimination, or unnecessary drama will not be tolerated.' },
      { name: '🚫 No Spam', value: 'Do not spam messages, mentions, emojis, commands, or repeated content. Avoid flooding support channels.' },
      { name: '📢 No Unsolicited Advertising', value: 'Advertising other servers, bots, products, services, or social media without permission is not allowed.' },
      { name: '🔒 No NSFW or Inappropriate Content', value: 'Sexual, excessively violent, disturbing, or otherwise inappropriate content is prohibited.' },
      { name: '🛠️ Use Support Channels Correctly', value: 'Please use the appropriate channel when asking for help. Provide as much information as possible when reporting an issue.' },
      { name: '🐛 Bug Reports', value: 'Before reporting a bug, check whether it has already been reported. Do not intentionally abuse or exploit bugs.' },
      { name: '🔐 Protect Your Information', value: 'Never share passwords, tokens, API keys, payment information, or other private credentials. Staff will never ask for your password or token.' },
      { name: '💳 Payments & Subscriptions', value: 'Do not attempt to bypass payments, abuse subscription features, or falsely claim that you have paid. Contact support if you have a payment issue.' },
      { name: '🤖 Bot Abuse', value: 'Do not attempt to crash, exploit, spam, reverse engineer, or otherwise abuse Jesus Bot or its systems.' },
      { name: '✝️ Keep Discussions Respectful', value: 'This is a Christian community. Respect different beliefs and opinions. Do not use faith, Scripture, or religious beliefs as an excuse to attack others.' },
      { name: '👮 Respect Staff', value: 'Please respect staff decisions. If you believe a moderation action was incorrect, use the appropriate appeal or support process instead of arguing publicly.' },
      { name: "⚠️ Follow Discord's Rules", value: "You must follow the Discord Terms of Service and Community Guidelines while using this server." },
      { name: '📌 Use Common Sense', value: 'Not every situation can be covered by written rules. Staff may take action against behavior that clearly harms the community or disrupts the server.' },
      { name: '⚖️ Rule Enforcement', value: 'Failure to follow these rules may result in a warning, timeout, kick, or ban, depending on the severity of the violation. Staff may take immediate action when necessary to protect the community.' },
      { name: '\u200b', value: '*"Do not be deceived: God cannot be mocked. A man reaps what he sows."*\n— Galatians 6:7' }
    )
    .setFooter({ text: '✝️ May the Lord bless you, guide you, and give you wisdom. By remaining in this server, you agree to follow these rules.' });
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
