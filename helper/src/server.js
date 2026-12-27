// Local helper. Listens on this computer only (127.0.0.1). Nothing here talks to Vercel or any Suprasuta server.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeStorage } from './storage.js';
import { testStorage } from './cloud.js';
import { startAuth, finishAuth, oauthConfig } from './oauth.js';
import { encrypt, decrypt } from './crypto.js';
import { PROVIDERS, setupKey, ollamaStatus, ollamaPull, configureAi } from './ai.js';
import { runSearch, CAREER_LINKS } from './search.js';
import { STATUSES, DEFAULT_SETTINGS, withJobs, loadJobs, saveJobs, logEvent, addNew, searchMemory, removeJobs, undoRemove, restoreJobs, loadRemoved, setStatus, markGhosted, migrateStatuses, scoreJobs, readAdvert, addOwn, generatePack } from './core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SUPRASUTA_PORT || 4783);
const CONF_DIR = process.env.SUPRASUTA_HOME || path.join(os.homedir(), '.suprasuta-job-tracker');
const CONF = path.join(CONF_DIR, 'config.json');
const WEB = path.resolve(HERE, '../../web/public');
const THEME = path.resolve(HERE, '../../theme/suprasuta-theme.css');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

async function conf() { try { return JSON.parse(await fs.readFile(CONF, 'utf8')); } catch { return { token: crypto.randomBytes(24).toString('hex'), profiles: [], allowedOrigins: [] }; } }
async function saveConf(c) { await fs.mkdir(CONF_DIR, { recursive: true }); await fs.writeFile(CONF, JSON.stringify(c, null, 1)); }
const S = { profile: null, st: null, pass: null, keys: [], settings: DEFAULT_SETTINGS, progress: { running: false, kind: '', done: 0, total: 0, note: '', result: '' } };

async function keysSave() { await S.st.write('keys.enc', encrypt({ keys: S.keys }, S.pass)); }
async function openProfile(c, id, pass) {
  const p = c.profiles.find((x) => x.id === id); if (!p) throw new Error('Profile not found');
  if (!pass || pass.length < 6) throw new Error('Use a passphrase of at least 6 characters. It protects your AI keys.');
  let scfg = p.storage;
  if (p.storage.enc) { try { scfg = { type: p.storage.type, ...decrypt(p.storage.enc, pass) }; } catch { throw new Error('Wrong passphrase.'); } }
  const onRotate = async (rt) => { const cc = await conf(); const pp = cc.profiles.find((x) => x.id === p.id); if (pp) { pp.storage.enc = encrypt({ refreshToken: rt }, pass); await saveConf(cc); } };
  const st = makeStorage(scfg, onRotate); let keys = [];
  const enc = await st.read('keys.enc');
  if (enc) { try { keys = decrypt(enc, pass).keys || []; } catch { throw new Error('Wrong passphrase.'); } }
  S.profile = p; S.st = st; S.pass = pass; S.keys = keys;
  S.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(await st.read('settings.json', '{}')) };
  configureAi({ rotate: S.settings.rotateKeys !== false });
  if (!enc) await keysSave();
  await migrateStatuses(st).catch((e) => console.error(e.message)); // a damaged roles file is reported when the roles load
  setTimeout(daily, 20e3).unref();
}
const mask = (k) => (k ? '••••' + k.slice(-4) : '(none)');
const need = () => { if (!S.st) throw Object.assign(new Error('Open your profile first.'), { code: 401 }); };
async function bg(kind, fn) {
  if (S.progress.running) throw new Error('Another task is running. Wait for it to finish.');
  S.progress = { running: true, kind, done: 0, total: 0, note: 'Starting', result: '' };
  (async () => { try { S.progress.result = await fn((p) => Object.assign(S.progress, p)); } catch (e) { S.progress.result = 'Failed: ' + e.message; } S.progress.running = false; })();
}
const search = () => bg('search', async (p) => { const mem = await searchMemory(S.st, S.settings), { jobs: f, failed } = await runSearch({ ...S.settings, known: mem.known, unfit: mem.unfit }, (x) => p({ ...x, note: x.note })); const n = await addNew(S.st, f); await mem.save(); await markGhosted(S.st, S.settings.ghostedAfterDays); return `Search finished: ${f.length} matching roles, ${n} new.${failed.length ? ` No answer from: ${failed.join(', ')}.` : ''}`; });
// Once a day while the app is open, after the first search the user starts. A search only adds roles that are not in the list yet.
const daily = async () => { try { if (S.st && S.settings.autoSearch && !S.progress.running) { const { at } = await searchMemory(S.st, S.settings); if (at && Date.now() - at > 20 * 36e5) await search(); } } catch (e) { console.error(e.message); } };
setInterval(daily, 10 * 60e3).unref();
const body = (req) => new Promise((res, rej) => { let d = ''; req.on('data', (c) => { d += c; if (d.length > 2e6) req.destroy(); }); req.on('end', () => { try { res(d ? JSON.parse(d) : {}); } catch { rej(new Error('Bad request body')); } }); });

const routes = {
  'GET /api/state': async (c) => ({ profiles: c.profiles.map((p) => ({ id: p.id, name: p.name, where: p.storage.type === 'local' ? p.storage.root : ({ azure: 'Azure Blob', s3: 'AWS S3', gcs: 'Google Cloud Storage', gdrive: 'Google Drive', onedrive: 'OneDrive' }[p.storage.type] || p.storage.type) })), open: S.profile ? { id: S.profile.id, name: S.profile.name } : null, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, model: v.model, noKey: !!v.noKey, needsAccount: !!v.needsAccount, needsUrl: !!v.needsUrl }])), statuses: STATUSES, oauth: { google: !!oauthConfig().google.clientId, microsoft: !!oauthConfig().microsoft.clientId } }),
  'POST /api/profile': async (c, b) => {
    if (!b.name) throw new Error('Give the profile a name.');
    const type = b.type || 'local', p = { id: crypto.randomBytes(5).toString('hex'), name: String(b.name).slice(0, 40) };
    if (type === 'local') {
      if (!b.folder) throw new Error('Choose a folder.');
      p.storage = { type, root: path.resolve(String(b.folder)) }; await fs.mkdir(p.storage.root, { recursive: true });
    } else {
      if (!b.passphrase || b.passphrase.length < 6) throw new Error('Choose a passphrase of at least 6 characters. It protects your cloud access details on this computer.');
      const f = (x) => String(x || '').trim();
      const cfg = type === 'azure' ? { sasUrl: f(b.sasUrl) } : type === 's3' ? { bucket: f(b.bucket), region: f(b.region), accessKey: f(b.accessKey), secretKey: f(b.secretKey), prefix: f(b.prefix), endpoint: f(b.endpoint) }
        : type === 'gcs' ? { bucket: f(b.bucket), accessKey: f(b.accessKey), secretKey: f(b.secretKey), prefix: f(b.prefix) } : null;
      if (!cfg) throw new Error('That storage type is not available yet.');
      await testStorage(makeStorage({ type, ...cfg })); // fails with a clear message if the details are wrong
      p.storage = { type, enc: encrypt(cfg, b.passphrase) };
    }
    c.profiles.push(p); await saveConf(c); return { id: p.id };
  },
  'POST /api/oauth/start': async (c, b) => {
    if (!['google', 'microsoft'].includes(b.provider)) throw new Error('Unknown provider');
    if (!b.name) throw new Error('Give the profile a name.'); if (!b.passphrase || b.passphrase.length < 6) throw new Error('Choose a passphrase of at least 6 characters. It protects your sign-in details on this computer.');
    return { url: startAuth(b.provider, b.provider === 'microsoft' ? `http://localhost:${PORT}/` : `http://localhost:${PORT}/oauth/callback`, { name: String(b.name).slice(0, 40), passphrase: b.passphrase }) };
  },
  'POST /api/open': async (c, b) => { await openProfile(c, b.id, b.passphrase); return { ok: true }; },
  'GET /api/settings': async () => { need(); return S.settings; },
  'PUT /api/settings': async (c, b) => { need(); S.settings = { ...DEFAULT_SETTINGS, ...b }; configureAi({ rotate: S.settings.rotateKeys !== false }); await S.st.write('settings.json', JSON.stringify(S.settings, null, 1)); return S.settings; },
  'GET /api/text': async (c, b, q) => { need(); const n = { facts: 'facts.md', 'base-cv': 'base-cv.md' }[q.get('name')]; if (!n) throw new Error('Unknown file'); return { text: await S.st.read(n, '') }; },
  'PUT /api/text': async (c, b, q) => { need(); const n = { facts: 'facts.md', 'base-cv': 'base-cv.md' }[q.get('name')]; if (!n) throw new Error('Unknown file'); await S.st.write(n, String(b.text || '')); return { ok: true }; },
  'GET /api/keys': async () => { need(); return S.keys.map((k, i) => ({ i, provider: k.provider, model: k.model || PROVIDERS[k.provider]?.model, masked: mask(k.key), tier: k.tier, checked: k.checked })); },
  'POST /api/keys': async (c, b) => {
    need(); if (!PROVIDERS[b.provider]) throw new Error('Unknown provider');
    const list = [...new Set(String(b.key || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
    if (!list.length && !PROVIDERS[b.provider].noKey) throw new Error('Paste the key.');
    if (!list.length) list.push('');
    const results = await Promise.all(list.map(async (key) => { // check all keys at the same time
      if (key && S.keys.some((k) => k.key === key && k.provider === b.provider)) return { ok: false, error: 'Already added.' };
      try { const k = await setupKey({ provider: b.provider, key, model: b.model || '', account: b.account || '', url: b.url || '' }); S.keys.push(k); return { ok: true, model: k.model, tier: k.tier }; }
      catch (e) { return { ok: false, error: String(e.message).replace(key || '\0', '[key]') }; }
    }));
    await keysSave();
    const first = results.find((r) => r.ok);
    if (list.length === 1 && !first) throw new Error(results[0].error);
    return { ok: !!first, added: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results, model: first?.model, tier: first?.tier };
  },
  'POST /api/clear-search': async (c, b) => {
    need(); return withJobs(S.st, async () => {
    const jobs = await loadJobs(S.st);
    const keepIf = b.scope === 'all-untouched' ? (j) => j.status !== 'New' && j.status !== 'In review' : (j) => j.status !== 'New'; // default: only roles you never touched
    const kept = jobs.filter(keepIf); await saveJobs(S.st, kept); await logEvent(S.st, { type: 'clear-search', removed: jobs.length - kept.length, scope: b.scope || 'new' });
    return { removed: jobs.length - kept.length, kept: kept.length };
    });
  },
  'DELETE /api/profile': async (c, b, q) => {
    const id = q.get('id'); if (!c.profiles.some((p) => p.id === id)) throw new Error('Connection not found');
    c.profiles = c.profiles.filter((p) => p.id !== id); await saveConf(c);
    if (S.profile?.id === id) Object.assign(S, { profile: null, st: null, pass: null, keys: [] });
    return { ok: true, note: 'The connection was removed from this computer. The files in that storage were not touched.' };
  },
  'POST /api/merge': async (c, b) => {
    const open = async (id, pass) => { const p = c.profiles.find((x) => x.id === id); if (!p) throw new Error('Connection not found'); let cfg = p.storage; if (p.storage.enc) { try { cfg = { type: p.storage.type, ...decrypt(p.storage.enc, pass) }; } catch { throw new Error(`Wrong passphrase for "${p.name}".`); } } return { p, st: makeStorage(cfg, async (rt) => { const cc = await conf(); const pp = cc.profiles.find((x) => x.id === id); if (pp) { pp.storage.enc = encrypt({ refreshToken: rt }, pass); await saveConf(cc); } }) }; };
    if (!b.from || !b.to || b.from === b.to) throw new Error('Choose two different connections.');
    const A = await open(b.from, b.fromPass), B = await open(b.to, b.toPass);
    const rank = { New: 0, 'In review': 1, Skip: 2, Applied: 3, Ghosted: 3, Rejected: 4, 'In progress': 5, Interview: 5, 'Received offer': 6 };
    const key = (j) => (j.company + '|' + j.title).toLowerCase().replace(/[^a-z0-9|]/g, '');
    const ja = await loadJobs(A.st), jb = await loadJobs(B.st), map = new Map(jb.map((j) => [key(j), j]));
    let added = 0, merged = 0, files = 0;
    for (const j of ja) {
      const t = map.get(key(j));
      if (!t) { jb.push(j); map.set(key(j), j); added++; }
      else { const win = (rank[j.status] ?? 0) > (rank[t.status] ?? 0) || ((rank[j.status] ?? 0) === (rank[t.status] ?? 0) && String(j.changed || '') > String(t.changed || '')); if (win) { for (const f of ['status', 'changed', 'note']) if (j[f]) t[f] = j[f]; } for (const f of Object.keys(j)) if (t[f] == null || t[f] === '') t[f] = j[f]; merged++; }
      const tj = map.get(key(j)); const dir = j.pack;
      if (dir) for (const n of await A.st.list(dir)) { const x = await A.st.read(`${dir}/${n}`, null, true); if (x != null && (await B.st.read(`${dir}/${n}`)) == null) { await B.st.write(`${dir}/${n}`, x); files++; } if (tj && !tj.pack) tj.pack = dir; }
    }
    await saveJobs(B.st, jb); await logEvent(B.st, { type: 'merge', from: A.p.name, added, merged, files });
    for (const n of ['facts.md', 'base-cv.md']) { const x = await A.st.read(n), y = await B.st.read(n); if (x && !y) await B.st.write(n, x); }
    if (b.removeSource) { c.profiles = c.profiles.filter((p) => p.id !== b.from); await saveConf(c); }
    return { added, merged, files, total: jb.length, removedSource: !!b.removeSource, note: 'Your AI keys are not merged. Add them again in the target connection if needed.' };
  },
  'GET /api/ollama': async () => ollamaStatus(),
  'POST /api/ollama/pull': async (c, b) => { need(); await bg('model download', async (p) => { await ollamaPull(b.model || 'llama3.2', p); return 'Model ready. Now add Ollama under AI keys.'; }); return { started: true }; },
  'DELETE /api/keys': async (c, b, q) => { need(); S.keys.splice(Number(q.get('i')), 1); await keysSave(); return { ok: true }; },
  'POST /api/keys/up': async (c, b) => { need(); const i = Number(b.i); if (i > 0) { [S.keys[i - 1], S.keys[i]] = [S.keys[i], S.keys[i - 1]]; await keysSave(); } return { ok: true }; },
  'GET /api/jobs': async () => { need(); return { jobs: await loadJobs(S.st), removed: (await loadRemoved(S.st)).length }; },
  'POST /api/remove': async (c, b) => { need(); if (!Array.isArray(b.ids)) throw new Error('No roles given'); return removeJobs(S.st, b.ids); },
  'POST /api/undo-remove': async () => { need(); return undoRemove(S.st); },
  'GET /api/removed': async () => { need(); return { jobs: (await loadRemoved(S.st)).map(({ id, company, title, location, score, url }) => ({ id, company, title, location, score, url })) }; },
  'POST /api/restore': async (c, b) => { need(); if (!Array.isArray(b.ids)) throw new Error('No roles given'); return restoreJobs(S.st, b.ids); },
  'POST /api/search': async () => { need(); await search(); return { started: true }; },
  'POST /api/score': async (c, b) => {
    need();
    if (b.ids) { const r = await scoreJobs(S.st, S.keys, S.settings, b.ids); if (!r.scored) throw new Error(r.error || 'Role not found'); return r; } // one role, also while a longer task runs
    await bg('score', async (p) => { const r = await scoreJobs(S.st, S.keys, S.settings, null, p, !!b.old); return `Scored ${r.scored} roles.${r.left ? ` ${r.left} could not be scored, press the same button to try them again. ${r.error}` : ''}`; }); return { started: true };
  },
  'POST /api/read-advert': async (c, b) => { need(); if (!S.keys.length) throw new Error('Add an AI key first, or fill in the boxes yourself.'); return readAdvert(S.keys, String(b.text || '')); },
  'POST /api/add-job': async (c, b) => { need(); return addOwn(S.st, b); },
  'POST /api/generate': async (c, b) => { need(); const r = await generatePack(S.st, S.keys, S.settings, b.id); return r; },
  'POST /api/status': async (c, b) => { need(); return await setStatus(S.st, b.id, b.status, b.note); },
  'GET /api/career-links': async () => ({ links: CAREER_LINKS }),
  'GET /api/progress': async () => S.progress,
  'GET /api/file': async (c, b, q) => { need(); const rel = q.get('path') || ''; if (!/^applications\//.test(rel)) throw new Error('Not allowed'); return { text: await S.st.read(rel, '') }; },
};

const server = http.createServer(async (req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  if (!['localhost', '127.0.0.1'].includes(host)) { res.writeHead(403).end('Local only'); return; } // blocks DNS-rebinding
  const u = new URL(req.url, 'http://x'); const c = await conf();
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (u.pathname === '/ping') { // the only open route: name and version, so the landing page can tell the helper is running
    const o = req.headers.origin, ok = o && (c.allowedOrigins || []).concat(['https://jobs.suprasuta.in']).includes(o);
    const h = { 'content-type': 'application/json', 'cache-control': 'no-store', ...(ok ? { 'access-control-allow-origin': o, 'access-control-allow-private-network': 'true', vary: 'Origin' } : {}) };
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...h, 'access-control-allow-methods': 'GET' }); res.end(); return; }
    res.writeHead(200, h); res.end(JSON.stringify({ app: 'suprasuta-job-helper', version: '0.1.0', port: PORT })); return;
  }
  try {
    if (u.pathname.startsWith('/api/')) {
      const origin = req.headers.origin;
      if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) { send(403, { error: 'Origin not allowed' }); return; }
      if (req.headers['x-suprasuta-token'] !== c.token) { send(401, { error: 'Missing token. Reload the page.' }); return; }
      const h = routes[`${req.method} ${u.pathname}`]; if (!h) { send(404, { error: 'Not found' }); return; }
      send(200, await h(c, ['GET', 'DELETE'].includes(req.method) ? {} : await body(req), u.searchParams)); return;
    }
    if (u.pathname === '/oauth/callback' || (u.pathname === '/' && u.searchParams.get('state') && (u.searchParams.get('code') || u.searchParams.get('error')))) { // the cloud sign-in page sends the browser back here
      const page = (t, ok) => { res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' }); res.end(ok ? '<body style="font-family:sans-serif;max-width:34rem;margin:3rem auto"><h2>Connected</h2><p>You can close this window and go back to the app.</p><script>if(window.opener){window.close()}else if(!DESKTOP){location.replace("/")}</script>'.replace('DESKTOP',process.env.SUPRASUTA_DESKTOP?'true':'false') : `<body style="font-family:sans-serif;max-width:34rem;margin:3rem auto"><h2>Could not connect</h2><p>${t.replace(/[<>&]/g, '')}</p><p><a href="/">Back to the app</a></p>`); };
      try {
        if (u.searchParams.get('error')) throw new Error(u.searchParams.get('error_description') || 'Sign-in was cancelled.');
        const a = await finishAuth(u.searchParams.get('state'), u.searchParams.get('code'));
        const type = a.provider === 'google' ? 'gdrive' : 'onedrive';
        const probe = makeStorage({ type, refreshToken: a.refreshToken }); // the test itself may swap the token for a newer one, so save the newest
        await testStorage(probe);
        const p = { id: crypto.randomBytes(5).toString('hex'), name: a.name, storage: { type, enc: encrypt({ refreshToken: probe.ts.rt }, a.passphrase) } };
        c.profiles.push(p); await saveConf(c); await openProfile(c, p.id, a.passphrase); page('', true);
      } catch (e) { page(e.message, false); }
      return;
    }
    if (u.pathname === '/theme.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(await fs.readFile(THEME)); return; }
    const rel = u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^([/\\])+/, '');
    const f = path.resolve(WEB, rel); if (!f.startsWith(WEB)) { res.writeHead(403).end(); return; }
    let data = await fs.readFile(f);
    if (rel === 'index.html') { await saveConf(c); data = Buffer.from(String(data).replace('__TOKEN__', c.token)); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'content-security-policy': "frame-ancestors 'self' https://jobs.suprasuta.in" }); res.end(data); // only this site may show the app inside a page
  } catch (e) { send(e.code === 401 ? 401 : 400, { error: e.message }); }
});
import { spawn } from 'node:child_process';
function openBrowser(url) {
  if (process.env.SUPRASUTA_NO_OPEN) return;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch {}
}
server.on('error', async (e) => { // already running: just bring the page up instead of failing
  if (e.code === 'EADDRINUSE') { const ok = await fetch(`http://127.0.0.1:${PORT}/ping`).then((r) => r.json()).then((j) => j.app === 'suprasuta-job-helper').catch(() => false); if (ok) { openBrowser(`http://localhost:${PORT}`); process.exit(0); } }
  console.error(e.message); process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => { console.log(`Suprasuta Job Search & Tracker running at http://localhost:${PORT}`); openBrowser(`http://localhost:${PORT}`); });
