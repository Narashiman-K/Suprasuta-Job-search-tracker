// Searches run only on the user's computer. Each role keeps the direct apply link on the company's own page when one exists.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
const WATCH = JSON.parse(readFileSync(new URL('./watchlist.json', import.meta.url), 'utf8'));
const strip = (t) => String(t || '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
const jget = async (u, init) => { for (let i = 0; i < 2; i++) { try { const r = await fetch(u, { ...init, headers: { 'user-agent': 'Mozilla/5.0', ...(init?.headers || {}) }, signal: AbortSignal.timeout(25000) }); if (r.ok) return await r.json(); } catch {} await new Promise((s) => setTimeout(s, 1500)); } return null; };
const BAD_LOC = /\b(us|usa|united states|canada|uk|united kingdom|europe|emea|latam|germany|france|australia|brazil|ireland|netherlands|spain|poland|japan|korea|singapore|ksa|saudi|uae|dubai|israel|china|mexico|italy|sweden|denmark|norway|finland|switzerland|austria|belgium|portugal|new zealand|argentina|colombia|chile|turkey|nigeria|kenya|south africa|philippines|vietnam|indonesia|malaysia|thailand|taiwan|hong kong|apac|asia|north america|americas|dach|nordics|benelux|anz)\b/i;
export const jobId = (c, t, u) => crypto.createHash('sha1').update(`${c}|${t}|${u}`.toLowerCase()).digest('hex').slice(0, 12);
export function makeFilter(s) {
  const any = (arr) => arr.length ? new RegExp(arr.map((x) => x.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null;
  const titles = any(s.titles || []), excl = any(s.exclude || []), here = any(s.locations || []);
  return {
    title: (t) => (!titles || titles.test(t)) && !(excl && excl.test(t)),
    loc: (l) => { l = l || ''; if (here && here.test(l)) return true; return !!s.allowRemote && /remote|anywhere|worldwide|global/i.test(l) && !BAD_LOC.test(l); },
  };
}
const J = (company, title, location, url, source, pay, desc, posted) => ({ id: jobId(company, title, url), company, title: String(title).trim(), location, url, source, pay: pay || 'not stated', desc: strip(desc).slice(0, 9000), posted: posted || '' });
async function board(w, f) {
  const out = [];
  if (w.kind === 'greenhouse') {
    const d = await jget(`https://boards-api.greenhouse.io/v1/boards/${w.slug}/jobs?content=true`);
    for (const p of d?.jobs || []) { const loc = p.location?.name || ''; if (f.title(p.title) && f.loc(loc)) out.push(J(w.company, p.title, loc, p.absolute_url, 'company site', '', strip(p.content), p.updated_at)); }
  } else if (w.kind === 'lever') {
    const d = await jget(`https://api.lever.co/v0/postings/${w.slug}?mode=json`);
    for (const p of d || []) { const loc = `${p.categories?.location || ''} ${p.workplaceType || ''}`; if (f.title(p.text) && f.loc(loc)) { const sr = p.salaryRange; out.push(J(w.company, p.text, loc.trim(), p.hostedUrl, 'company site', sr ? `${sr.min}-${sr.max} ${sr.currency}` : '', p.descriptionPlain, p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : '')); } }
  } else if (w.kind === 'ashby') {
    const d = await jget(`https://api.ashbyhq.com/posting-api/job-board/${w.slug}?includeCompensation=true`);
    for (const p of d?.jobs || []) { const loc = (p.location || '') + (p.isRemote ? ' Remote' : ''); if (f.title(p.title) && f.loc(loc)) out.push(J(w.company, p.title, loc, p.jobUrl, 'company site', p.compensation?.compensationTierSummary, p.descriptionPlain, p.publishedAt?.slice(0, 10))); }
  }
  return out;
}
async function microsoft(f, terms) {
  const out = [], seen = new Set();
  for (const t of terms) {
    const d = await jget(`https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&location=India&start=0&query=${encodeURIComponent(t)}`);
    for (const p of d?.data?.positions || []) {
      if (seen.has(p.id) || !f.title(p.name)) continue; seen.add(p.id);
      const det = await jget(`https://apply.careers.microsoft.com/api/pcsx/position_details?domain=microsoft.com&position_id=${p.id}`);
      out.push(J('Microsoft', p.name, (p.standardizedLocations || p.locations || []).join(', '), 'https://apply.careers.microsoft.com' + p.positionUrl, 'company site', '', det?.data?.jobDescription));
    }
  }
  return out;
}
async function remoteBoards(f) {
  const out = [];
  const ro = await jget('https://remoteok.com/api');
  for (const p of Array.isArray(ro) ? ro.slice(1) : []) if (p.position && f.title(p.position) && !BAD_LOC.test(p.location || '')) out.push(J(p.company, p.position, p.location || 'Remote', p.url || p.apply_url, 'RemoteOK', p.salary_min ? `${p.salary_min}-${p.salary_max} USD` : '', p.description, p.date?.slice(0, 10)));
  const rm = await jget('https://remotive.com/api/remote-jobs?limit=200');
  for (const p of rm?.jobs || []) if (f.title(p.title) && !BAD_LOC.test(p.candidate_required_location || '')) out.push(J(p.company_name, p.title, p.candidate_required_location || 'Remote', p.url, 'Remotive', p.salary, p.description, p.publication_date?.slice(0, 10)));
  return out;
}
// onProgress({done,total,note}) keeps the screen live. Returns new jobs only (existing ids are skipped by the caller).
export async function runSearch(settings, onProgress = () => {}) {
  const f = makeFilter(settings);
  const terms = (settings.titles || []).slice(0, 6);
  const jobs = []; let done = 0;
  const lists = WATCH.filter((w) => !(settings.skipCompanies || []).includes(w.company));
  const total = lists.length + 2;
  const tick = (note) => onProgress({ done: ++done, total, note });
  for (let i = 0; i < lists.length; i += 6) await Promise.all(lists.slice(i, i + 6).map(async (w) => { try { jobs.push(...await board(w, f)); } catch {} tick(w.company); }));
  try { jobs.push(...await microsoft(f, terms)); } catch {} tick('Microsoft');
  try { jobs.push(...await remoteBoards(f)); } catch {} tick('Remote boards');
  const uniq = new Map(); for (const j of jobs) uniq.set(j.id, j);
  return [...uniq.values()].filter((j) => j.desc.length > 150);
}
