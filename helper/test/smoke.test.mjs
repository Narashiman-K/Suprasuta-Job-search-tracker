// End-to-end check of the helper's own API against a throw-away folder. Run: npm test
import test from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
const PORT = 4890 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`;
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sjt-')), HOME = path.join(tmp, 'home'), A = path.join(tmp, 'a'), B = path.join(tmp, 'b');
let proc, token;
const call = async (method, url, body) => { const r = await fetch(BASE + url, { method, headers: { 'x-suprasuta-token': token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json() }; };
const job = (n, status = 'New') => ({ id: 'id' + n, company: 'Co' + n, title: 'Role' + n, url: 'https://x/' + n, status, desc: '', found: '2026-12-01' });
test.before(async () => {
  proc = spawn(process.execPath, [path.resolve(import.meta.dirname, '../src/server.js')], { env: { ...process.env, SUPRASUTA_HOME: HOME, SUPRASUTA_PORT: String(PORT), SUPRASUTA_NO_OPEN: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { const h = await (await fetch(BASE + '/')).text(); token = h.match(/name="suprasuta-token" content="([^"]+)/)?.[1]; if (token) return; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('helper did not start');
});
test.after(async () => { proc?.kill(); await fs.rm(tmp, { recursive: true, force: true }); });
test('rejects calls without the token', async () => { const r = await fetch(BASE + '/api/state'); assert.equal(r.status, 401); });
test('profiles: create, open, remove', async () => {
  const a = (await call('POST', '/api/profile', { name: 'A', type: 'local', folder: A })).json.id, b = (await call('POST', '/api/profile', { name: 'B', type: 'local', folder: B })).json.id;
  assert.equal((await call('GET', '/api/state')).json.profiles.length, 2);
  assert.equal((await call('POST', '/api/open', { id: a, passphrase: 'abc' })).status, 400); // too short
  assert.equal((await call('POST', '/api/open', { id: a, passphrase: 'secret1' })).status, 200);
  await fs.mkdir(path.join(A, 'data'), { recursive: true });
  await fs.writeFile(path.join(A, 'data/jobs.json'), JSON.stringify([job(1), job(2, 'Applied'), job(3, 'Ghosted')]));
  await fs.mkdir(path.join(B, 'data'), { recursive: true });
  await fs.writeFile(path.join(B, 'data/jobs.json'), JSON.stringify([job(3, 'Applied'), job(4)]));
  assert.equal((await call('GET', '/api/jobs')).json.jobs.length, 3);
  const st = await call('POST', '/api/status', { id: 'id1', status: 'Interview', note: 'call' }); assert.equal(st.json.status, 'Interview');
  assert.equal((await call('POST', '/api/status', { id: 'id1', status: 'Nope' })).status, 400);
  assert.equal((await call('PUT', '/api/text?name=facts', { text: 'hello' })).status, 200);
  assert.equal((await call('GET', '/api/text?name=facts')).json.text, 'hello');
  assert.equal((await call('POST', '/api/clear-search', {})).json.removed, 0);
  const m = await call('POST', '/api/merge', { from: b, to: a, fromPass: 'x', toPass: 'x' }); assert.equal(m.json.added, 1); assert.equal(m.json.total, 4);
  const jobs = (await call('GET', '/api/jobs')).json.jobs; assert.equal(jobs.find((j) => j.id === 'id3').status, 'Ghosted'); // furthest status wins, ties go to the newer change
  assert.equal((await call('DELETE', '/api/profile?id=' + b)).status, 200);
  assert.equal((await call('DELETE', '/api/profile?id=nope')).status, 400);
  assert.equal((await call('GET', '/api/state')).json.profiles.length, 1);
});
test('a damaged roles file is reported, never overwritten', async () => {
  await fs.writeFile(path.join(A, 'data/jobs.json'), '{ broken');
  const r = await call('POST', '/api/status', { id: 'id1', status: 'Applied' }); assert.equal(r.status, 400);
  assert.equal(await fs.readFile(path.join(A, 'data/jobs.json'), 'utf8'), '{ broken');
});
test('files outside applications/ cannot be read', async () => { assert.equal((await call('GET', '/api/file?path=../secret')).status, 400); });
