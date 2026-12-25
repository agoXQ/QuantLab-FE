import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, symlink, rename, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { preview } from 'vite';

const execute = promisify(execFile);
const verify = server => execute('bash', ['deploy/verify-web.sh'], {
  env: { ...process.env, QUANTLAB_URL: 'http://127.0.0.1:' + server.address().port },
});

test('verify built pages and fail closed on blank SPA fallback', async t => {
  const server = await preview({
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'fixture-seasons',
      configurePreviewServer(s) {
        s.middlewares.use('/api', (_, res) => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ code: 0, data: { items: [] } }));
        });
      },
    }],
  });
  t.after(() => server.close());
  await verify(server.httpServer);
  const empty = createServer((_, res) => res.end('<html></html>'));
  await new Promise(resolve => empty.listen(0, '127.0.0.1', resolve));
  t.after(() => empty.close());
  const dir = await mkdtemp(join(tmpdir(), 'forward-switch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const current = join(dir, 'current');
  const swap = async target => {
    await symlink(target, join(dir, 'next'));
    await rename(join(dir, 'next'), current);
  };
  await swap('previous');
  const previous = await readlink(current);
  await swap('candidate');
  await assert.rejects(verify(empty), /Timeout|waiting for navigation/);
  assert.equal(await readlink(current), 'candidate');
  await swap(previous);
  assert.equal(await readlink(current), 'previous');
  await verify(server.httpServer);
});
