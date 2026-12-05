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

module.exports = { buildRulesEmbed, buildWelcomeEmbed, buildGoodbyeEmbed };
