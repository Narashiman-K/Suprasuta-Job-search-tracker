import { complete, extractJson } from './ai.js';
import { humanize, WRITING_RULES } from './humanize.js';
export const STATUSES = ['New', 'To review', 'Apply', 'Applied', 'Interview', 'Offer', 'Rejected', 'Ghosted', 'Skip'];
export const DEFAULT_SETTINGS = { titles: ['implementation', 'delivery', 'solution', 'customer success', 'technical consultant'], exclude: [], locations: ['India'], allowRemote: true, skipCompanies: [], ghostedAfterDays: 14, british: true, rotateKeys: true };
const slug = (s) => String(s).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
export async function loadJobs(st) { try { return JSON.parse(await st.read('data/jobs.json', '[]')); } catch { return []; } }
export const saveJobs = (st, jobs) => st.write('data/jobs.json', JSON.stringify(jobs, null, 1));
export const logEvent = (st, e) => st.append('data/history.jsonl', JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n');
export async function addNew(st, found) {
  const jobs = await loadJobs(st), have = new Set(jobs.map((j) => j.id));
  const fresh = found.filter((j) => !have.has(j.id)).map((j) => ({ ...j, status: 'New', score: null, found: new Date().toISOString().slice(0, 10) }));
  await saveJobs(st, [...fresh, ...jobs]);
  await logEvent(st, { type: 'search', added: fresh.length });
  return fresh.length;
}
export async function setStatus(st, id, status, note = '') {
  if (!STATUSES.includes(status)) throw new Error('Unknown status');
  const jobs = await loadJobs(st), j = jobs.find((x) => x.id === id);
  if (!j) throw new Error('Role not found');
  j.status = status; j.changed = new Date().toISOString().slice(0, 10); if (note) j.note = note;
  await saveJobs(st, jobs); await logEvent(st, { type: 'status', id, company: j.company, title: j.title, status, note });
  return j;
}
export async function markGhosted(st, days) {
  const jobs = await loadJobs(st), cut = Date.now() - days * 864e5; let n = 0;
  for (const j of jobs) if (j.status === 'Applied' && j.changed && new Date(j.changed).getTime() < cut) { j.status = 'Ghosted'; n++; }
  if (n) await saveJobs(st, jobs); return n;
}
function quick(job, settings) { // fallback score with no AI: how many of the user's target words appear
  const t = (job.title + ' ' + job.desc.slice(0, 1500)).toLowerCase();
  const hits = (settings.titles || []).filter((w) => t.includes(w.toLowerCase())).length;
  return { score: Math.min(5, 1.5 + hits * 0.8), verdict: 'Rough score from keywords only. Add an AI key for a proper fit reading.', fit: [], gaps: [] };
}
export async function scoreJobs(st, keys, settings, ids, onProgress = () => {}) {
  const facts = await st.read('facts.md', '') , jobs = await loadJobs(st);
  const todo = jobs.filter((j) => (ids ? ids.includes(j.id) : j.score == null));
  let done = 0;
  const one = async (j) => {
    let r;
    if (keys.length && facts) {
      try {
        const { text } = await complete(keys, [
          { role: 'system', content: 'You score job fit honestly for one candidate. Reply with JSON only: {"score": number 1 to 5 in steps of 0.1, "verdict": one plain sentence, "fit": [up to 3 short strings], "gaps": [up to 3 short strings]}. Judge only from the candidate facts. Do not be generous.' },
          { role: 'user', content: `CANDIDATE FACTS:\n${facts.slice(0, 6000)}\n\nROLE: ${j.title} at ${j.company} (${j.location})\n${j.desc.slice(0, 3500)}` }], { json: true, maxTokens: 500 });
        r = extractJson(text);
      } catch { r = quick(j, settings); r.verdict += ' (AI scoring failed for this role.)'; }
    } else r = quick(j, settings);
    j.score = Math.round(Number(r.score) * 10) / 10 || null; j.verdict = r.verdict; j.fit = r.fit || []; j.gaps = r.gaps || [];
    if (j.status === 'New' && j.score >= 3.5) j.status = 'To review';
    onProgress({ done: ++done, total: todo.length });
  };
  for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map(one));
  await saveJobs(st, jobs); await logEvent(st, { type: 'score', count: todo.length });
  return todo.length;
}
export async function generatePack(st, keys, settings, id) {
  const jobs = await loadJobs(st), j = jobs.find((x) => x.id === id);
  if (!j) throw new Error('Role not found');
  const facts = await st.read('facts.md', ''), base = await st.read('base-cv.md', '');
  if (!facts && !base) throw new Error('Add your facts.md or base CV first (Profile tab).');
  const ctx = `CANDIDATE FACTS:\n${facts.slice(0, 7000)}\n\nBASE CV:\n${base.slice(0, 7000)}\n\nROLE: ${j.title} at ${j.company} (${j.location})\n${j.desc.slice(0, 4500)}`;
  const GUARD = ` The role is exactly "${j.title}" at ${j.company}; use that title and name, nothing else. Use only the facts supplied: never invent or change years of experience, numbers, employers, tools or claims.`;
  const cvP = [{ role: 'system', content: `You tailor a CV to one role.${GUARD} Keep it to two pages of Markdown. Put the most relevant real experience first, mirror the role's key terms only where the candidate truly has them, and drop what does not help. ${WRITING_RULES}` }, { role: 'user', content: ctx + '\n\nWrite the tailored CV now.' }];
  const clP = [{ role: 'system', content: `You write a one-page cover letter${GUARD} in the candidate's voice for one role. Three short paragraphs: why this role, the two or three most relevant proofs from the facts, a plain close. No flattery of the company. ${WRITING_RULES}` }, { role: 'user', content: ctx + '\n\nWrite the cover letter now.' }];
  const [cv, cl] = await Promise.all([complete(keys, cvP, { maxTokens: 3000 }), complete(keys, clP, { maxTokens: 1500 })]);
  const a = humanize(cv.text, { british: settings.british }), b = humanize(cl.text, { british: settings.british });
  const dir = `applications/${new Date().toISOString().slice(0, 10)}/${slug(j.company + ' ' + j.title)}`;
  await st.write(`${dir}/cv.md`, a.text); await st.write(`${dir}/cover-letter.md`, b.text);
  await st.write(`${dir}/role.md`, `# ${j.title}, ${j.company}\n\nApply here: ${j.url}\nLocation: ${j.location}\nPay: ${j.pay}\n\n${j.desc}\n`);
  j.pack = dir; if (['New', 'To review'].includes(j.status)) j.status = 'Apply';
  await saveJobs(st, jobs); await logEvent(st, { type: 'pack', id, dir, ai: cv.used });
  const known = (facts + ' ' + base).toLowerCase(), odd = [];
  for (const m of new Set(`${a.text} ${b.text}`.toLowerCase().match(/\d+\+?\s*(?:years|yrs)/g) || [])) if (!known.includes(m.replace(/\s+/g, ' ')) && !known.includes(m.replace(/\s+/g, ''))) odd.push(`"${m}" is not in your facts, check it before sending`);
  return { dir, used: cv.used, warnings: [...new Set([...a.leftover, ...b.leftover, ...odd])] };
}
