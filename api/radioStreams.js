const fs = require('fs/promises');
const express = require('express');

function createRadioStreamRouter({ RadioArchive }) {
  const router = express.Router();

  router.get('/api/radio/archives', async (req, res) => {
    try {
      const archives = await RadioArchive.find({ status: 'published' })
        .select('publicId guildName guildIconUrl preacherName preacherAvatarUrl topic startedAt durationMinutes publishedAt')
        .sort({ publishedAt: -1 })
        .lean();
      res.json(archives.map(archive => ({
        id: archive.publicId,
        guildName: archive.guildName,
        guildIconUrl: archive.guildIconUrl,
        preacherName: archive.preacherName || 'Session host',
        preacherAvatarUrl: archive.preacherAvatarUrl,
        topic: archive.topic,
        startedAt: archive.startedAt,
        durationMinutes: archive.durationMinutes,
        publishedAt: archive.publishedAt
      })));
    } catch (err) {
      console.error('[API] Error listing published Radio recordings:', err);
      res.status(500).json({ error: 'Failed to load published Radio recordings' });
    }
  });

  router.get('/api/radio/archives/:publicId/audio', async (req, res) => {
    try {
      const archive = await RadioArchive.findOne({
        publicId: req.params.publicId,
        status: 'published'
      }).select('filePath');
      if (!archive) return res.status(404).json({ error: 'Published recording not found' });

      await fs.access(archive.filePath);
      res.set({
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.sendFile(archive.filePath, err => {
        if (err && !res.headersSent) {
          console.error('[API] Could not serve Radio recording:', err);
          res.status(500).end();
        }
      });
    } catch (err) {
      if (err.code === 'ENOENT') return res.status(404).json({ error: 'Published recording is unavailable' });
      console.error('[API] Error serving published Radio recording:', err);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to serve Radio recording' });
    }
  });

  return router;
}

module.exports = { createRadioStreamRouter };
