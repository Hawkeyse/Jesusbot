const mongoose = require('mongoose');

const ticketSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  channelId: { type: String, required: true, unique: true },
  openerId: { type: String, required: true },
  category: { type: String, required: true, enum: ['general', 'subscription', 'bug'] },
  // 'open' = applicant has access, 'closed' = applicant has been kicked from
  // the ticket channel and it's awaiting a mod decision (delete/save/readd).
  status: { type: String, default: 'open', enum: ['open', 'closed'] },
  accessGrantedTo: { type: [String], default: [] },
  transcriptSaved: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  closedAt: { type: Date, default: null }
});

module.exports = mongoose.model('Ticket', ticketSchema);
