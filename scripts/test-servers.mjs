// Runs src/servers.test.ts against a real ntfy and a real Gotify in Docker,
// on free local ports, and removes both containers afterwards (also on
// Ctrl-C or a failure):
//
//   npm run test:servers
//
// The ntfy has a user `phil` (password `secret123`), an access token for
// him and topics `private*` that only he may read: test credentials only,
// for a container that lives a minute on 127.0.0.1.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NTFY_IMAGE = process.env.NTFY_IMAGE ?? 'binwiederhier/ntfy';
const GOTIFY_IMAGE = process.env.GOTIFY_IMAGE ?? 'gotify/server';
const TOKEN = 'tk_kioskotestkioskotestkiosko012';
// bcrypt of "secret123" (ntfy user hash).
const HASH = '$2a$10$eKl/su5LnUkruI8i0FexxugV9BwXjTSCXny9jIivoRVsnprHXSwwK';

const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

if (docker('version').status !== 0) {
  console.error('Docker is needed for these tests.');
  process.exit(1);
}

const suffix = `${process.pid}`;
const names = [`kiosko-ntfy-test-${suffix}`, `kiosko-gotify-test-${suffix}`];
const dir = mkdtempSync(join(tmpdir(), 'kiosko-ntfy-servers-'));
const cleanup = () => {
  for (const n of names) docker('rm', '-f', n);
  rmSync(dir, { recursive: true, force: true });
};
process.on('SIGINT', () => (cleanup(), process.exit(130)));

let code = 1;
try {
  const [ntfyPort, gotifyPort] = [await freePort(), await freePort()];
  const ntfy = `http://127.0.0.1:${ntfyPort}`;
  const gotify = `http://127.0.0.1:${gotifyPort}`;
  writeFileSync(
    join(dir, 'server.yml'),
    [
      `base-url: "${ntfy}"`,
      'listen-http: ":80"',
      'cache-file: "/var/cache/ntfy/cache.db"',
      'attachment-cache-dir: "/var/cache/ntfy/attachments"',
      'auth-file: "/var/cache/ntfy/user.db"',
      'auth-default-access: "read-write"',
      'auth-users:',
      `  - "phil:${HASH}:user"`,
      'auth-access:',
      '  - "phil:private*:rw"',
      '  - "everyone:private*:deny"',
      'auth-tokens:',
      `  - "phil:${TOKEN}:kiosko-test"`,
      '',
    ].join('\n'),
  );
  const run = (name, port, image, extra) => {
    const r = docker('run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${port}:80`, ...extra, image, ...(image === NTFY_IMAGE ? ['serve'] : []));
    if (r.status !== 0) throw new Error(`docker run ${image}: ${r.stderr}`);
  };
  run(names[0], ntfyPort, NTFY_IMAGE, ['-v', `${join(dir, 'server.yml')}:/etc/ntfy/server.yml:ro`, '--tmpfs', '/var/cache/ntfy']);
  run(names[1], gotifyPort, GOTIFY_IMAGE, ['--tmpfs', '/app/data']);
  for (const url of [`${ntfy}/v1/health`, `${gotify}/health`]) {
    const end = Date.now() + 60_000;
    for (;;) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {
        /* not yet */
      }
      if (Date.now() > end) throw new Error(`${url} never answered`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const env = { ...process.env, NTFY_TEST_URL: ntfy, NTFY_TEST_TOKEN: TOKEN, NTFY_TEST_USER: 'phil', NTFY_TEST_PASSWORD: 'secret123', GOTIFY_TEST_URL: gotify, GOTIFY_TEST_ADMIN: 'admin:admin' };
  code = spawnSync(process.execPath, ['--conditions=source', '--test', 'src/servers.test.ts'], { stdio: 'inherit', env }).status ?? 1;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
} finally {
  cleanup();
}
process.exit(code);
