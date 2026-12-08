// Fix DNS for MongoDB Atlas SRV lookups (common on some Windows/networks)
const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const apiEnvPath = path.join(__dirname, 'api', '.env');
if (fs.existsSync(apiEnvPath)) {
  const apiEnvValues = require('dotenv').parse(fs.readFileSync(apiEnvPath));
  if (!process.env.TOPGG_API_TOKEN && apiEnvValues.TOPGG_API_TOKEN) {
    process.env.TOPGG_API_TOKEN = apiEnvValues.TOPGG_API_TOKEN;
  }
}
const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const mongoose = require('mongoose');

// ---------- CLIENT ----------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [Partials.Channel]
});

// ---------- MONGO ----------
mongoose.set('bufferTimeoutMS', 30000);

mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 15000,
  tls: true
})
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.error('MongoDB connection error:', err));

// ---------- LOAD SLASH COMMANDS ----------
client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.existsSync(commandsPath)
  ? fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))
  : [];

for (const file of commandFiles) {
  try {
    const command = require(path.join(commandsPath, file));
    if (!command?.data?.name || typeof command.execute !== 'function') {
      console.warn(`Skipping ${file}: missing data.name or execute()`);
      continue;
    }
    client.commands.set(command.data.name, command);
    console.log(`Loaded command: ${command.data.name}`);
  } catch (err) {
    console.error(`Failed to load command ${file}:`, err.message);
  }
}

// ---------- LOAD EVENTS ----------
const eventsPath = path.join(__dirname, 'events');
const eventFiles = fs.existsSync(eventsPath)
  ? fs.readdirSync(eventsPath).filter(f => f.endsWith('.js'))
  : [];

for (const file of eventFiles) {
  try {
    const event = require(path.join(eventsPath, file));
    if (!event?.name || typeof event.execute !== 'function') {
      console.warn(`Skipping ${file}: missing name or execute()`);
      continue;
    }
    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => event.execute(...args));
    }
    console.log(`Loaded event: ${event.name}`);
  } catch (err) {
    console.error(`Failed to load event ${file}:`, err.message);
  }
}

// ---------- GLOBAL ERROR LOGGING ----------
// Wired directly (not through events/) since these fire outside the Discord client lifecycle.
const { EmbedBuilder } = require('discord.js');
const { sendLog } = require('./utils/logger');

process.on('unhandledRejection', err => {
  console.error('Unhandled rejection:', err);
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('⚠️ Unhandled Rejection')
    .setDescription(`\`\`\`${String(err).slice(0, 1000)}\`\`\``);
  sendLog(client, 'error', embed);
});

process.on('uncaughtException', err => {
  console.error('Uncaught exception:', err);
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('⚠️ Uncaught Exception')
    .setDescription(`\`\`\`${String(err).slice(0, 1000)}\`\`\``);
  sendLog(client, 'error', embed);
});

// ---------- GRACEFUL SHUTDOWN ----------
async function shutdown(signal) {
  console.log(`Received ${signal}, shutting down...`);
  try {
    client.destroy();
    await mongoose.connection.close();
  } catch (err) {
    console.error('Error during shutdown:', err);
  } finally {
    process.exit(0);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// ---------- LOGIN ----------
client.login(process.env.DISCORD_TOKEN);
