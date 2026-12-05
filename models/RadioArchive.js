const mongoose = require('mongoose');

const radioArchiveSchema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  guildId: { type: String, required: true, index: true },
  guildName: { type: String, required: true },
  guildIconUrl: { type: String, default: null },
  preacherName: { type: String, default: 'Session host' },
  preacherAvatarUrl: { type: String, default: null },
  startedBy: { type: String, required: true },
  topic: { type: String, default: null, maxlength: 100 },
  startedAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true, min: 1 },
  filePath: { type: String, required: true },
  speakerIds: { type: [String], required: true },
  approvedSpeakerIds: { type: [String], default: [] },
  status: {
    type: String,
    enum: ['pending-publish', 'awaiting-approval', 'published', 'rejected'],
    default: 'pending-publish',
    index: true
  },
  approvalRequestedAt: { type: Date, default: null },
  publishedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('RadioArchive', radioArchiveSchema);
