const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const { createRadioStreamRouter } = require('../api/radioStreams');

function archiveQuery(archives) {
  return {
    select() {
      return this;
    },
    sort() {
      return this;
    },
    lean() {
      return Promise.resolve(archives);
    }
  };
}

async function createServer(t, archives) {
  const app = express();
  app.use(createRadioStreamRouter({
    RadioArchive: {
      find: filter => archiveQuery(archives.filter(archive =>
        archive.status === filter.status
      )),
      findOne: filter => ({
        select: () => Promise.resolve(archives.find(archive =>
          archive.publicId === filter.publicId && archive.status === filter.status
        ))
      })
    }
  }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('public Radio archive lists only approved recordings and their preacher identity', async t => {
  const baseUrl = await createServer(t, [
    {
      publicId: 'published',
      status: 'published',
      guildName: 'Grace Church',
      guildIconUrl: 'https://cdn.example.test/church.png',
      preacherName: 'Pastor Jordan',
      preacherAvatarUrl: 'https://cdn.example.test/pastor.png',
      topic: 'A Shepherd’s Heart',
      startedAt: new Date('2026-01-01T12:00:00Z'),
      durationMinutes: 32,
      publishedAt: new Date('2026-01-02T12:00:00Z')
    },
    {
      publicId: 'pending',
      status: 'awaiting-approval',
      guildName: 'Private Church'
    }
  ]);

  const response = await fetch(`${baseUrl}/api/radio/archives`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{
    id: 'published',
    guildName: 'Grace Church',
    guildIconUrl: 'https://cdn.example.test/church.png',
    preacherName: 'Pastor Jordan',
    preacherAvatarUrl: 'https://cdn.example.test/pastor.png',
    topic: 'A Shepherd’s Heart',
    startedAt: '2026-01-01T12:00:00.000Z',
    durationMinutes: 32,
    publishedAt: '2026-01-02T12:00:00.000Z'
  }]);

  const liveResponse = await fetch(`${baseUrl}/api/radio`);
  assert.equal(liveResponse.status, 404);
});
