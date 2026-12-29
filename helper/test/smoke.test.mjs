// End-to-end check of the helper's own API against a throw-away folder. Run: npm test
import test from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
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
test('CV pack: Word files, recruiter message, keyword check, and a cut-off reply is refused', async () => {
  let cut = false; const seen = [], sys = [];
  const ai = http.createServer((q, r) => { let d = ''; q.on('data', (c) => { d += c; }).on('end', () => {
    if (q.method === 'GET') return r.end(JSON.stringify({ data: [{ id: 'gpt-oss-120b' }] }));
    const m = JSON.parse(d).messages, sys_ = m[0].content; sys.push(sys_); seen.push(m.at(-1).content);
    const text = /applicant tracking system does/.test(sys_) ? '{"keywords":[{"word":"Azure","proof":"ran the azure hosting for two years"},{"word":"Go","proof":""},{"word":"Kafka","proof":"built many Kafka event pipelines"},{"word":"Not in advert","proof":""}]}'
      : /tailor a CV/.test(sys_) ? '```markdown\n# Ann Lee\n\n## Experience\n### Lead, Acme & Co\nJan 2020 – Present\n- Built **Azure** hosting with Google teams\n```'
      : /LinkedIn/.test(sys_) ? 'Hi [Name], short note.\n---\nHi [Name], the longer message.' : 'I built things — on time.';
    r.end(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: cut && /tailor a CV/.test(sys_) ? 'length' : 'stop' }] })); }); });
  await new Promise((ok) => ai.listen(0, '127.0.0.1', ok));
  try {
    const k = await call('POST', '/api/keys', { provider: 'custom', key: 'k', url: `http://127.0.0.1:${ai.address().port}/chat/completions` }); assert.equal(k.status, 200, k.json.error);
    const f = path.join(A, 'data/jobs.json'), jobs = JSON.parse(await fs.readFile(f, 'utf8')); jobs.find((j) => j.id === 'id2').desc = 'We need Azure, Go and Kafka. ' + 'x'.repeat(7000) + ' ADVERT END'; await fs.writeFile(f, JSON.stringify(jobs));
    await call('PUT', '/api/text?name=facts', { text: 'Ran the **Azure** hosting for two years.' });
    const r = await call('POST', '/api/generate', { id: 'id2' }); assert.equal(r.status, 200, r.json.error);
    assert.deepEqual(r.json.keywords, { used: ['Azure'], missing: ['Go', 'Kafka'] }); assert.deepEqual(r.json.warnings, []);
    assert.ok(seen.at(-1).includes('ADVERT END'), 'the whole advert reaches the AI');
    assert.ok(sys.some((x) => /tailor a CV/.test(x) && /do not use or hint at them: Go; Kafka\./.test(x)), 'a made-up proof does not count');
    const dir = path.join(A, r.json.dir), docx = await fs.readFile(path.join(dir, 'Ann Lee CV.docx'));
    assert.equal(docx.readUInt32LE(0), 0x04034b50); assert.match(docx.toString(), /Lead, Acme &amp; Co/); assert.match(docx.toString(), /Jan 2020 - Present/); assert.doesNotMatch(docx.toString(), /```|\*\*/);
    await fs.access(path.join(dir, 'Ann Lee Cover Letter.docx'));
    assert.match(await fs.readFile(path.join(dir, 'message.md'), 'utf8'), /^CONNECTION NOTE \(22 characters\)\n\nHi \[Name\], short note\.\n\n\nMESSAGE\n\nHi \[Name\], the longer message\.\n$/);
    assert.equal((await call('GET', '/api/jobs')).json.jobs.find((j) => j.id === 'id2').status, 'Applied');
    cut = true; const c = await call('POST', '/api/generate', { id: 'id2' }); assert.equal(c.status, 400); assert.match(c.json.error, /cut off/);
    const b = (await call('POST', '/api/profile', { name: 'C', type: 'local', folder: B + '2' })).json.id, a = (await call('GET', '/api/state')).json.open.id;
    await call('POST', '/api/merge', { from: a, to: b });
    assert.deepEqual(await fs.readFile(path.join(B + '2', r.json.dir, 'Ann Lee CV.docx')), docx); // copied byte for byte
  } finally { ai.close(); }
});
test('removed roles stay away in the next search and can be brought back', async () => {
  const { addNew } = await import('../src/core.js'), { makeStorage } = await import('../src/storage.js');
  const ids = async () => (await call('GET', '/api/jobs')).json.jobs.map((j) => j.id).sort(), before = await ids(), two = before.slice(0, 2);
  assert.equal((await call('POST', '/api/remove', {})).status, 400);
  assert.equal((await call('POST', '/api/remove', { ids: two })).json.removed, 2); assert.equal((await call('POST', '/api/remove', { ids: [before[2]] })).json.removed, 1);
  assert.deepEqual(await ids(), before.slice(3));
  assert.equal(await addNew(makeStorage({ type: 'local', root: A }), two.map((id) => ({ id }))), 0);
  assert.equal((await call('POST', '/api/undo-remove', {})).json.restored, 1); assert.equal((await call('POST', '/api/undo-remove', {})).json.restored, 2);
  assert.deepEqual(await ids(), before); assert.equal((await call('GET', '/api/jobs')).json.removed, 0);
  assert.ok((await call('GET', '/api/jobs')).json.jobs.every((j) => !('removedAt' in j)));
});
test('new statuses, scoring without waste, and adding a LinkedIn job', async () => {
  const D = path.join(tmp, 'd'), f = path.join(D, 'data/jobs.json'), read = async () => JSON.parse(await fs.readFile(f, 'utf8')); let calls = 0, down = false, during = null, sent = '';
  const ai = http.createServer((q, r) => { let d = ''; q.on('data', (c) => { d += c; }).on('end', async () => {
    if (q.method === 'GET') return r.end(JSON.stringify({ data: [{ id: 'gpt-oss-120b' }] }));
    const m = JSON.parse(d).messages, scoring = /compare one job advert/.test(m[0].content); if (scoring) { calls++; sent = m[1].content; const x = during; during = null; await x?.(); }
    if (scoring && down) { r.statusCode = 500; return r.end('down'); }
    r.end(JSON.stringify({ choices: [{ message: { content: scoring ? JSON.stringify({ work: 'same', level: 'right', verdict: 'Good', needs: [{ need: 'Delivery', kind: 'must', match: 'met', evidence: 'Facts' }, { need: 'Cloud', kind: 'must', match: 'similar', evidence: 'last fact' }, { need: 'Dialer', kind: 'nice', match: 'met', evidence: 'ran dialer systems' }] }) : /read a job advert/.test(m[0].content) ? '{"title":"Delivery Lead","company":"Acme","location":"Pune, India","contact":"Zoe"}' : /LinkedIn/.test(m[0].content) ? 'Hi [Name], a.\n---\nHi [Name], b.' : /tracking system/.test(m[0].content) ? '{"keywords":[]}' : '# Ann Lee' }, finish_reason: 'stop' }] })); }); });
  await new Promise((ok) => ai.listen(0, '127.0.0.1', ok)); const back = (await call('GET', '/api/state')).json.open.id;
  try {
    await fs.mkdir(path.dirname(f), { recursive: true }); const old = JSON.stringify([{ ...job(1, 'To review'), note: 'n', changed: '2026-12-02' }, job(2, 'Apply'), job(3, 'Offer'), { ...job(4), score: 2 }, job(5), job(6, 'Applied')]); await fs.writeFile(f, old);
    const id = (await call('POST', '/api/profile', { name: 'D', type: 'local', folder: D })).json.id; await call('POST', '/api/open', { id, passphrase: 'secret1' });
    assert.deepEqual((await read()).map((j) => j.status), ['In review', 'In review', 'Received offer', 'New', 'New', 'Applied']); assert.equal((await read())[0].note + (await read())[0].changed, 'n2026-12-02');
    const baks = async () => (await fs.readdir(path.dirname(f))).filter((n) => n.includes('bak-before-new-statuses')); assert.equal(await fs.readFile(path.join(path.dirname(f), (await baks())[0]), 'utf8'), old);
    await call('POST', '/api/open', { id, passphrase: 'secret1' }); assert.equal((await baks()).length, 1);
    await call('PUT', '/api/text?name=facts', { text: 'Facts. ' + 'word '.repeat(3000) + 'last fact' }); const k = await call('POST', '/api/keys', { provider: 'custom', key: 'k', url: `http://127.0.0.1:${ai.address().port}/chat/completions` }); assert.equal(k.status, 200, k.json.error);
    const bulk = async (b = {}) => { calls = 0; await call('POST', '/api/score', b); for (;;) { const p = (await call('GET', '/api/progress')).json; if (!p.running) return p.result; await new Promise((r) => setTimeout(r, 30)); } };
    down = true; assert.match(await bulk(), /^Scored 0 roles\. 3 could not/); assert.equal((await read())[4].score ?? null, null); down = false;
    during = () => call('POST', '/api/status', { id: 'id5', status: 'Skip' }); // the user changes a role while the AI is reading it
    assert.equal(await bulk(), 'Scored 3 roles.'); assert.equal(calls, 3); assert.equal((await read())[4].status, 'Skip'); assert.equal((await read())[5].score ?? null, null);
    assert.equal(await bulk(), 'Scored 0 roles.'); assert.equal(calls, 0);
    assert.equal((await call('POST', '/api/score', { ids: ['id4'] })).json.scored, 1); assert.equal((await read())[3].status, 'In review');
    assert.ok(sent.endsWith('last fact'), 'the AI gets all the facts');
    const s4 = (await read())[3]; assert.equal(s4.score, 4.4); assert.equal(s4.needs[2].match, 'missing', 'proof that is not in the facts does not count'); assert.ok(s4.basis.short);
    const now = await read(); Object.assign(now[0], { score: 2, desc: 'x'.repeat(400) }); delete now[0].basis; await fs.writeFile(f, JSON.stringify(now)); // scored by an older version
    assert.equal(await bulk(), 'Scored 0 roles.'); assert.equal(await bulk({ old: true }), 'Scored 1 roles.'); assert.equal((await read())[0].score, 4.4); assert.equal((await read())[0].note, 'n');
    await call('POST', '/api/remove', { ids: ['id1', 'id2'] }); assert.equal((await call('GET', '/api/removed')).json.jobs.length, 2);
    assert.equal((await call('POST', '/api/restore', { ids: ['id2'] })).json.restored, 1); assert.ok((await read()).some((j) => j.id === 'id2')); assert.equal((await call('POST', '/api/undo-remove', {})).json.restored, 1);
    const text = 'Delivery Lead Acme Pune, Maharashtra, India. ' + 'About the job. '.repeat(20), got = (await call('POST', '/api/read-advert', { text })).json;
    assert.deepEqual(got, { title: 'Delivery Lead', company: 'Acme', location: 'Pune, India', contact: '' }); // Zoe is not in the text, so she is not made up
    const add = (x) => call('POST', '/api/add-job', { ...got, desc: text, contact: 'Ravi', url: 'https://www.linkedin.com/jobs/search/?currentJobId=42&x=1', ...x });
    assert.equal((await add({ url: 'javascript:alert(1)' })).status, 400); assert.equal((await add({ desc: 'short' })).status, 400); assert.equal((await add({ company: '' })).status, 400);
    const j = (await add({})).json; assert.equal(j.added, true); assert.deepEqual((await add({ url: 'https://in.linkedin.com/jobs/view/delivery-lead-at-acme-42?trk=x' })).json, { id: j.id, added: false });
    assert.equal((await read())[0].url, 'https://www.linkedin.com/jobs/view/42/'); assert.equal((await read())[0].source, 'LinkedIn');
    const g = await call('POST', '/api/generate', { id: j.id }); assert.equal(g.status, 200, g.json.error); assert.match(await fs.readFile(path.join(D, g.json.dir, 'message.md'), 'utf8'), /Hi Ravi, a\.[\s\S]*Hi Ravi, b\./);
    await call('POST', '/api/remove', { ids: [j.id] }); assert.equal((await add({})).json.added, true); assert.equal((await call('GET', '/api/jobs')).json.removed, 0);
  } finally { ai.close(); await call('POST', '/api/open', { id: back, passphrase: 'secret1' }); }
});
test('scoring sum: similar work counts, blockers and other professions stay low', async () => {
  const { rate } = await import('../src/core.js'); const facts = 'Led implementation projects and passed the Kofax certificate in 10 days';
  const n = (match, kind = 'must') => ({ need: 'x', kind, match, evidence: match === 'missing' ? '' : 'implementation projects' }), go = (needs, o = {}, s) => rate({ work: 'same', level: 'right', needs, ...o }, facts, s).score;
  assert.equal(go([n('met'), n('met'), n('met')]), 5); assert.equal(go([n('similar'), n('similar'), n('similar')]), 4.4); assert.equal(go([n('met'), n('met'), n('met'), n('met'), n('met'), n('met'), n('met'), n('missing')]), 3.9, 'no top score with a must-have missing');
  assert.ok(go([n('similar'), n('similar'), n('similar')], {}, { similar: false }) < 3.5);
  assert.ok(go([n('met'), n('met'), n('missing', 'nice')]) > go([n('met'), n('met'), n('missing')]), 'a missing nice-to-have costs less');
  assert.equal(go([n('met'), n('met'), n('met'), n('missing', 'blocker')]), 2.4); assert.equal(go([n('met'), n('met'), n('met')], { work: 'different' }), 2);
  assert.throws(() => rate({ score: 5 }, facts));
});
test('advert details are read from the page data that sites publish for search engines', async () => {
  const { readPosting, plainPosting, loosePosting } = await import('../src/search.js');
  const page = (x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`, p = { '@type': 'JobPosting', title: 'Delivery &amp; Ops Lead', datePosted: '2026-12-01', description: '&lt;p&gt;Run projects&lt;/p&gt;', jobLocation: [{ address: { addressLocality: 'Pune', addressCountry: 'IN' } }] };
  assert.deepEqual(readPosting(page({ '@graph': [{ '@type': 'WebPage' }, p] })), { company: '', title: 'Delivery & Ops Lead', loc: 'Pune, India', desc: 'Run projects', posted: '2026-12-01' });
  assert.equal(readPosting(page({ '@type': 'JobPosting', title: 'A', jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: [{ '@type': 'Country', name: 'USA' }] })).loc, 'Remote USA', 'a remote role names the countries it hires from');
  assert.equal(readPosting('<html></html>'), null);
  const plain = plainPosting('<span itemprop="title">Solution Architect II</span><span itemprop="description"><p>Design things</p></span>', 'https://jobs.x.com/job/Pune-Solution-Architect-II-MH-411001/123-en_US/');
  assert.deepEqual([plain.title, plain.loc, plain.desc], ['Solution Architect II', 'Pune Mh', 'Design things']);
  const ad = loosePosting('<nav>Menu</nav><main><h1>Support Engineer</h1><p>' + 'Help customers. '.repeat(40) + '</p></main>', 'https://x.com/a#' + encodeURIComponent('Support Engineer Pune, India'));
  assert.deepEqual([ad.title, ad.loc, ad.desc.includes('Menu')], ['Support Engineer', 'Pune, India', false]); assert.equal(loosePosting('<h1>Hi</h1>', 'https://x.com/a#Hi'), null);
});
test('one advert under two addresses is one role, and a removed one stays removed', async () => {
  const { addNew, loadJobs, removeJobs, searchMemory } = await import('../src/core.js'), files = {}, st = { read: async (p, d) => files[p] ?? d, write: async (p, x) => { files[p] = x; }, append: async () => {} };
  const j = (id, url, src) => ({ id, company: 'X', title: 'Delivery Lead', url, desc: 'd', src });
  await addNew(st, [j('a', 'https://jobs.x.com/job/Delivery-Lead/55-en_US/'), j('b', 'https://jobs.x.com/job/Other/56-en_US/')]); await removeJobs(st, ['a']);
  assert.equal(await addNew(st, [j('c', 'https://jobs.x.com/job/Pune-Delivery-Lead/55-en_US/', 'https://jobs.x.com/job/P/900/')]), 0); assert.deepEqual((await loadJobs(st)).map((x) => x.id), ['b']);
  const s = { titles: ['delivery'] }, m = await searchMemory(st, s); assert.ok(m.known.has('https://jobs.x.com/job/P/900/')); m.unfit.add('u'); await m.save();
  assert.ok((await searchMemory(st, s)).unfit.has('u')); assert.ok(!(await searchMemory(st, { titles: ['x'] })).unfit.has('u'));
});
test('remote job sites: only roles open to the user, and no repeats of roles from company sites', async () => {
  const { makeFilter, openTo, tiedElsewhere } = await import('../src/search.js'), { addNew } = await import('../src/core.js'), s = { titles: [], locations: ['India'], allowRemote: true }, f = makeFilter(s);
  for (const l of ['Anywhere in the World', 'Worldwide', 'Asia', 'Europe, LATAM, APAC, the U.S., Canada', 'Pune', '']) assert.ok(openTo(l, f, s), l);
  for (const l of ['USA', 'Latin America', 'Time zone: CET (+/- 3 hours)', 'Anywhere in PT, MT, CT, ET in the United States', 'Southeast Asia']) assert.ok(!openTo(l, f, s), l);
  const near = { ...s, allowRemote: false }; assert.ok(!openTo('Worldwide', makeFilter(near), near));
  for (const [t, d] of [['Success Manager, Singapore', ''], ['Engineer', 'This position is open to candidates residing in the US except Alaska'], ['Engineer', 'This role will be remote, and based in Australia'], ['Engineer', 'Headquarters: Remote - US']]) assert.ok(tiedElsewhere(t, d, f), t + d);
  for (const [t, d] of [['Engineer', 'You will help us grow. We are based in Germany.'], ['Engineer', 'Candidates must be based in India or Canada'], ['Engineer (India)', 'Remote, US']]) assert.ok(!tiedElsewhere(t, d, f), t + d);
  const files = {}, st = { read: async (p, d) => files[p] ?? d, write: async (p, x) => { files[p] = x; }, append: async () => {} }, j = (id, source, title = 'Delivery Lead') => ({ id, company: 'X', title, url: 'https://x/' + id, desc: 'd', source });
  assert.equal(await addNew(st, [j('1', 'company site'), j('2', 'company site'), j('3', 'Remotely', 'Delivery lead'), j('4', 'Remotely', 'Other')]), 3);
});
test('a damaged roles file is reported, never overwritten', async () => {
  await fs.writeFile(path.join(A, 'data/jobs.json'), '{ broken');
  const r = await call('POST', '/api/status', { id: 'id1', status: 'Applied' }); assert.equal(r.status, 400);
  assert.equal(await fs.readFile(path.join(A, 'data/jobs.json'), 'utf8'), '{ broken');
});
test('files outside applications/ cannot be read', async () => { assert.equal((await call('GET', '/api/file?path=../secret')).status, 400); });
test('search: place filter, company lists, and a silent site is reported', async () => {
  const { makeFilter, runSearch, CAREER_LINKS } = await import('../src/search.js');
  const f = makeFilter({ titles: ['delivery'], locations: ['India'], allowRemote: true });
  for (const l of ['Pune, India', 'Bengaluru', 'Remote', 'Home based - Worldwide', 'Remote/Hybrid']) assert.ok(f.loc(l), l);
  assert.ok(!f.loc('Indianapolis, Indiana'), 'India is a whole word');
  for (const l of ['London Remote', 'Remote - Texas', 'Hybrid', 'New York; Toronto Remote']) assert.ok(!f.loc(l), l);
  const list = JSON.parse(await fs.readFile(path.resolve(import.meta.dirname, '../src/watchlist.json'), 'utf8')), names = list.map((w) => w.kind + w.slug);
  assert.equal(new Set(names).size, names.length, 'no company twice'); assert.ok(CAREER_LINKS.every((l) => l.url.startsWith('https://') && !list.some((w) => w.company === l.company)));
  const real = globalThis.fetch, reply = (x) => new Response(typeof x === 'string' ? x : JSON.stringify(x));
  globalThis.fetch = async (u) => { // stand-in web: one Oracle site, one results-table site, everything else is down
    u = String(u);
    if (/ibqbjb.*Requisitions\?/.test(u)) return reply({ items: [{ requisitionList: [{ Id: '7', Title: 'Delivery Lead', PrimaryLocation: 'Pune, India' }, { Id: '8', Title: 'Welder', PrimaryLocation: 'Pune, India' }] }] });
    if (/ibqbjb.*Details/.test(u)) return reply({ items: [{ ExternalDescriptionStr: '<p>' + 'Run projects. '.repeat(20) + '</p>' }] });
    if (/birlasoft\.com\/search/.test(u)) return reply('<tr class="data-row"><a href="/job/x/1/" class="jobTitle-link">Delivery Manager</a><span class="jobLocation"> PUNE, IN </span></tr>');
    if (/birlasoft\.com\/job/.test(u)) return reply('<span itemprop="description"><p>' + 'Lead delivery. '.repeat(20) + '</p></span>');
    return new Response('', { status: 500 });
  };
  const wait = globalThis.setTimeout; globalThis.setTimeout = (fn, ms, ...a) => wait(fn, Math.min(ms, 1), ...a);
  try {
    const r = await runSearch({ titles: ['delivery'], locations: ['India'], allowRemote: true });
    assert.deepEqual(r.jobs.map((j) => [j.company, j.title, j.url]).sort(), [['Birlasoft', 'Delivery Manager', 'https://jobs.birlasoft.com/job/x/1/'], ['Honeywell', 'Delivery Lead', 'https://ibqbjb.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/Honeywell/job/7']]);
    assert.ok(r.failed.includes('GitLab') && !r.failed.includes('Honeywell'));
  } finally { globalThis.fetch = real; globalThis.setTimeout = wait; }
});
