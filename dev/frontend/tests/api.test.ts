import { test } from 'vitest';
import assert from 'node:assert/strict';
import { backendFixture, importFixtureModule } from './support/runtime.js';

test('file API validates read and save responses and preserves request shapes', async () => {
  const { createFiles } = await importFixtureModule('api/files.js');
  let result: unknown = { content: 'text', revision: 'original' };
  const calls: (import('../src/types.js').BackendOptions & { path: string })[] = [];
  const files = createFiles(
    backendFixture({
      async call(path, options) {
        calls.push({ path, ...options });
        return result;
      },
    }),
    'project',
  );
  assert.deepEqual(await files.read('/workspace/note.txt'), result);
  result = { revision: 'saved' };
  assert.deepEqual(await files.save('/workspace/note.txt', 'edited', 'original'), result);
  assert.deepEqual(calls, [
    { path: 'file', projectId: 'project', method: 'POST', body: { path: '/workspace/note.txt' } },
    {
      path: 'file',
      projectId: 'project',
      method: 'POST',
      body: { path: '/workspace/note.txt', content: 'edited', revision: 'original', save: true },
    },
  ]);
  calls.length = 0;
  await files.save('/workspace/note.txt', 'back', 'original', true);
  assert.deepEqual(calls[0]?.body, {
    path: '/workspace/note.txt',
    content: 'back',
    revision: 'original',
    save: true,
    create: true,
  });
  for (const invalid of [
    null,
    [],
    {},
    { content: 42, revision: 'r' },
    { content: 'text', revision: 42 },
  ]) {
    result = invalid;
    await assert.rejects(files.read('/workspace/note.txt'), /Unexpected file response/);
  }
  for (const invalid of [null, [], {}, { revision: 42 }]) {
    result = invalid;
    await assert.rejects(
      files.save('/workspace/note.txt', 'text', 'r'),
      /Unexpected save response/,
    );
  }
});

test('directory API uses the project backend after Remote removes chat listings', async () => {
  const { createDirectories } = await importFixtureModule('api/directories.js');
  const requests: unknown[] = [];
  const signal = new AbortController().signal;
  let result: unknown = { entries: [{ name: 'app.ts', path: 'src/app.ts', isDir: false }] };
  const directories = createDirectories(
    backendFixture({
      async call(path, options) {
        requests.push({ path, ...options });
        return result;
      },
    }),
    'project',
  );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: 'not found' }, { status: 404 });
  try {
    assert.deepEqual(await directories.list('chat', 'src', signal), [
      { name: 'app.ts', path: 'src/app.ts', isDir: false },
    ]);
    await directories.list('other-chat', '', signal);
    assert.deepEqual(requests, [
      {
        path: 'file',
        projectId: 'project',
        method: 'POST',
        body: { list: true, path: '/workspace/src' },
        signal,
      },
      {
        path: 'file',
        projectId: 'project',
        method: 'POST',
        body: { list: true, path: '/workspace/' },
        signal,
      },
    ]);
    assert.equal(
      directories.downloadUrl('chat 1', 'src/app.ts'),
      '/api/chats/chat%201/files/download?path=src%2Fapp.ts',
    );
    result = { entries: [{ name: 42, path: 'bad', isDir: false }] };
    assert.deepEqual(await directories.list('chat', '', signal), []);
    result = { entries: null };
    await assert.rejects(directories.list('chat', '', signal), /Unexpected folder response/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
