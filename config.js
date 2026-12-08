module.exports = {
  SUPPORT_SERVER_ID: '1536018921084293211',
  TOPGG_VOTE_CHANNEL_ID: '1579795499899166810',
  DEV_ID: '1045400374313484419',

  // These are for YOUR support server only (bot owner logs)
  LOG_CHANNELS: {
    join: '1536019622124462190',
    leave: '1536019670274940988',
    error: '1536019727808209026',
    bug: '1536019782162194493',
    transaction: '1536020044214177824',
    system: '1536020148102627438'
  },

  SUPPORT_SERVER_INVITE: 'https://discord.gg/s6gtgQVXTC',
  X_HANDLE: 'JesusB0T',

  // Channel where new members are greeted with the welcome banner/message
  WELCOME_CHANNEL_ID: '1536080485686452264',

  // ---------- Support tickets (support server only) ----------
  // Any of these roles counts as a ticket moderator (access/close/delete/
  // transcript/readd, and /ticket add|remove).
  TICKET_MOD_ROLE_IDS: [
    '1536112652919767141',
    '1537470783704662147',
    '1537470902868901939'
  ],
  // Where saved ticket transcripts get posted.
  TICKET_TRANSCRIPT_CHANNEL_ID: '1537470614682730497',
  // Role auto-assigned to new members of the support server.
  SUPPORT_SERVER_JOIN_ROLE_ID: '1537468850247835679',

  // Banner images (Imgur direct-link convention)
  RULES_BANNER_URL: 'https://i.imgur.com/ETyOSNx.png',
  WELCOME_BANNER_URL: 'https://i.imgur.com/qJNOOKU.png',
  TICKET_PANEL_BANNER_URL: 'https://i.imgur.com/vLEzoDz.png',
  BOTINFO_BANNER_URL: 'https://i.imgur.com/5ok9m4y.png',

  // false = public bot — anyone can add it to their own server, commands
  // work everywhere, and it no longer auto-leaves non-support servers.
  // true = locked to SUPPORT_SERVER_ID only (used during early dev/testing).
  SUPPORT_SERVER_ONLY: false
};
