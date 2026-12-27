// Searches run only on the user's computer. Each role keeps the direct apply link on the company's own page when one exists.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
const WATCH = JSON.parse(readFileSync(new URL('./watchlist.json', import.meta.url), 'utf8'));
export const CAREER_LINKS = JSON.parse(readFileSync(new URL('./career-links.json', import.meta.url), 'utf8')); // companies whose sites cannot be searched automatically
const strip = (t) => String(t || '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
const pull = async (as, u, init) => { for (let i = 0; i < 2; i++) { try { const r = await fetch(u, { ...init, headers: { 'user-agent': 'Mozilla/5.0', ...(init?.headers || {}) }, signal: AbortSignal.timeout(25000) }); if (r.ok) return await r[as](); } catch {} await new Promise((s) => setTimeout(s, 1500)); } return null; };
const jget = (u, init) => pull('json', u, init), tget = (u) => pull('text', u), jpost = (u, b) => jget(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const must = (d) => { if (!d) throw new Error('no answer'); return d; }; // a company that does not answer is reported, never shown as "no roles"
const BAD_LOC = /\b(us|usa|united states|canada|uk|united kingdom|europe|emea|latam|germany|france|australia|brazil|ireland|netherlands|spain|poland|japan|korea|singapore|ksa|saudi|uae|dubai|israel|china|mexico|italy|sweden|denmark|norway|finland|switzerland|austria|belgium|portugal|new zealand|argentina|colombia|chile|turkey|nigeria|kenya|south africa|philippines|vietnam|indonesia|malaysia|thailand|taiwan|hong kong|apac|asia|north america|americas|dach|nordics|benelux|anz)\b/i;
const IN_CITIES = ['Bengaluru', 'Bangalore', 'Hyderabad', 'Chennai', 'Mumbai', 'Pune', 'Gurugram', 'Gurgaon', 'Noida', 'New Delhi', 'Kolkata', 'Ahmedabad', 'Coimbatore', 'Kochi', 'Jaipur', 'Trivandrum']; // many Indian adverts name only the city
export const jobId = (c, t, u) => crypto.createHash('sha1').update(`${c}|${t}|${u}`.toLowerCase()).digest('hex').slice(0, 12);
export function makeFilter(s) {
  const any = (arr) => arr.length ? new RegExp(arr.map((x) => x.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null;
  const titles = any(s.titles || []), excl = any(s.exclude || []), here = any((s.locations || []).flatMap((l) => (/^\s*india\s*$/i.test(l) ? [l, ...IN_CITIES] : [l])));
  return {
    title: (t) => (!titles || titles.test(t)) && !(excl && excl.test(t)),
    loc: (l) => { l = l || ''; if (here && here.test(l)) return true; return !!s.allowRemote && /remote|anywhere|worldwide|global/i.test(l) && !/[a-z]/i.test(l.replace(/remote|anywhere|worldwide|global(ly)?|hybrid|home[ -]?based|fully|first|work from|\b(in the|the|world|or|and|any|location|office|only|job)\b/gi, '')); }, // "Remote" next to a named place means remote inside that place
  };
}
const J = (company, title, location, url, source, pay, desc, posted) => ({ id: jobId(company, title, url), company, title: String(title).trim(), location, url, source, pay: pay || 'not stated', desc: strip(desc).slice(0, 20000), posted: posted || '' });
export async function board(w, f, terms, places, settings) {
  const out = [];
  if (w.kind === 'greenhouse') {
    const d = await jget(`https://boards-api.greenhouse.io/v1/boards/${w.slug}/jobs?content=true`);
    for (const p of must(d).jobs || []) { const loc = p.location?.name || ''; if (f.title(p.title) && f.loc(loc)) out.push(J(w.company, p.title, loc, p.absolute_url, 'company site', '', strip(p.content), p.updated_at)); }
  } else if (w.kind === 'lever') {
    const d = await jget(`https://api.lever.co/v0/postings/${w.slug}?mode=json`);
    for (const p of must(d)) { const loc = `${p.categories?.location || ''} ${p.workplaceType || ''}`; if (f.title(p.text) && f.loc(loc)) { const sr = p.salaryRange; out.push(J(w.company, p.text, loc.trim(), p.hostedUrl, 'company site', sr ? `${sr.min}-${sr.max} ${sr.currency}` : '', p.descriptionPlain, p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : '')); } }
  } else if (w.kind === 'ashby') {
    const d = await jget(`https://api.ashbyhq.com/posting-api/job-board/${w.slug}?includeCompensation=true`);
    for (const p of must(d).jobs || []) { const loc = [p.location, ...(p.secondaryLocations || []).map((x) => x.location)].filter(Boolean).join('; ') + (p.isRemote ? ' Remote' : ''); if (f.title(p.title) && f.loc(loc)) out.push(J(w.company, p.title, loc, p.jobUrl, 'company site', p.compensation?.compensationTierSummary, p.descriptionPlain, p.publishedAt?.slice(0, 10))); }
  } else if (w.kind === 'workable') {
    const d = await jget(`https://apply.workable.com/api/v1/widget/accounts/${w.slug}?details=true`);
    for (const p of must(d).jobs || []) { const loc = [p.city, p.state, p.country].filter(Boolean).join(', ') + (p.telecommuting ? ' Remote' : ''); if (f.title(p.title) && f.loc(loc)) out.push(J(w.company, p.title, loc, p.url, 'company site', '', p.description, p.published_on)); }
  } else if (w.kind === 'sitemap') { // the site's own published list of advert addresses, then each advert whose address fits the job titles
    const want = (settings.titles || []).map((t) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)), urls = await sitemapJobs(w.slug);
    const fits = urls.filter((u) => { const x = words(u); return want.some((t) => t.every((k) => x.includes(k))) && !/\/(fr|de|es|it|pt|ja|jp|zh|cn|ko|kr|pl|nl)\//i.test(new URL(u).pathname) && (!w.city || f.loc(decodeURIComponent(u).replace(/[-_/]+/g, ' '))); });
    // shortcut: opens at most 80 adverts per company in one search, Indian cities first; remember opened adverts if a company regularly has more.
    const inIndia = (u) => (f.loc(words(u)) ? 0 : 1);
    for (const u of [...new Set(fits)].sort((a, b) => inIndia(a) - inIndia(b)).slice(0, 80)) { const p = await advert(u); if (p && f.title(p.title) && f.loc(p.loc)) out.push(J(w.company, p.title, p.loc, u, 'company site', '', p.desc, p.posted)); }
  } else if (QUERY[w.kind]) { // these job systems are too big to download whole, so ask once per job title and place
    const seen = new Set(); let answered = false;
    for (const place of places) for (const term of terms) {
      const found = await QUERY[w.kind](w.slug, term, place); if (found) answered = true;
      for (const p of found || []) {
        if (seen.has(p.url) || !f.title(p.title) || (p.check && !f.loc(p.loc))) continue; seen.add(p.url);
        out.push(J(w.company, p.title, p.loc || place, p.url, 'company site', '', await p.desc(), p.posted));
      }
    }
    if (terms.length && !answered) throw new Error('no answer');
  }
  return out;
}
const day = (d) => { const t = new Date(d); return isNaN(t) ? '' : t.toISOString().slice(0, 10); };
const q = encodeURIComponent;
const words = (u) => { try { u = decodeURIComponent(u); } catch {} return u.toLowerCase().replace(/^https?:\/\/[^/]+/, '').replace(/[^a-z0-9]+/g, ' '); };
async function sitemapJobs(list) { // list: one or more sitemap addresses separated by spaces
  const todo = list.split(' '), seen = new Set(), urls = []; let ok = false;
  while (todo.length && seen.size < 20) { const u = todo.shift(); if (seen.has(u)) continue; seen.add(u); const t = await tget(u); if (!t) continue; ok = true;
    const locs = [...t.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
    if (/<sitemapindex/i.test(t.slice(0, 3000))) todo.push(...locs); else urls.push(...locs); }
  if (!ok) throw new Error('no answer');
  return urls;
}
const COUNTRY = { IN: 'India', IND: 'India' };
// Reads the job details that sites publish inside the advert page for search engines (schema.org JobPosting).
export function readPosting(html) {
  for (const [, raw] of String(html || '').matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(raw.replace(/[\u0000-\u001f]/g, ' ')); } catch { continue; }
    const p = [d, ...(Array.isArray(d) ? d : []), ...(d?.['@graph'] || [])].find((x) => [].concat(x?.['@type'] || []).includes('JobPosting')); if (!p) continue;
    const loc = [].concat(p.jobLocation || []).map((l) => { const a = l?.address || {}; if (typeof a === 'string') return a; const c = a.addressCountry?.name || a.addressCountry || ''; return [a.addressLocality, a.addressRegion, COUNTRY[String(c).toUpperCase()] || c].filter((x) => x && typeof x === 'string').join(', '); }).filter(Boolean).slice(0, 12).join('; ');
    return { title: strip(p.title || p.name), loc: loc || (p.jobLocationType === 'TELECOMMUTE' ? 'Remote' : ''), desc: strip(strip(p.description)), posted: day(p.datePosted) };
  }
  return null;
}
const advert = async (u) => readPosting(await tget(u));
const jobPage = async (u) => { const t = (await tget(u)) || '', i = t.search(/itemprop="description"|class="jobdescription"/); return i < 0 ? '' : t.slice(t.indexOf('>', i) + 1, i + 30000).replace(/<(script|style)[\s\S]*?<\/\1>/g, ''); };
// Each takes (slug, job title word, place) and gives back the matching adverts, or null when the site did not answer.
// shortcut: reads at most the first 50 to 100 adverts per title word, add paging if a company regularly has more matches.
const QUERY = {
  smartrecruiters: async (slug, term) => (await jget(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100&q=${q(term)}`))?.content?.map((p) => ({ title: p.name, check: true, loc: (p.location?.fullLocation || '') + (p.location?.remote ? ' Remote' : ''), url: `https://jobs.smartrecruiters.com/${p.company.identifier}/${p.id}`, posted: day(p.releasedDate),
    desc: async () => Object.values((await jget(p.ref))?.jobAd?.sections || {}).map((x) => x.text).filter(Boolean).join('\n') })),
  eightfold: async (slug, term, place) => { // slug: host/domain
    const [host, domain] = slug.split('/'), out = [];
    for (let start = 0; start < 50; start += 10) { const d = await jget(`https://${host}/api/pcsx/search?domain=${domain}&location=${q(place)}&start=${start}&query=${q(term)}`); if (!d) return start ? out : null; const list = d.data?.positions || []; out.push(...list); if (list.length < 10) break; }
    return out.map((p) => ({ title: p.name, loc: (p.standardizedLocations || p.locations || []).join(', '), url: `https://${host}${p.positionUrl}`, desc: async () => (await jget(`https://${host}/api/pcsx/position_details?domain=${domain}&position_id=${p.id}`))?.data?.jobDescription }));
  },
  oracle: async (slug, term, place) => { // slug: host/site
    const [host, site] = slug.split('/'), api = `https://${host}/hcmRestApi/resources/latest/`;
    return (await jget(`${api}recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},limit=50,keyword=${q(term)},location=${q(place)},sortBy=POSTING_DATES_DESC`))?.items?.[0]?.requisitionList?.map((p) => ({ title: p.Title, loc: p.PrimaryLocation, url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${p.Id}`, posted: p.PostedDate,
      desc: async () => { const d = (await jget(`${api}recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${p.Id}%22,siteNumber=${site}`))?.items?.[0] || {}; return [d.ExternalDescriptionStr || p.ShortDescriptionStr, d.ExternalResponsibilitiesStr, d.ExternalQualificationsStr].filter(Boolean).join('\n'); } }));
  },
  successfactors: async (slug, term, place) => { // slug: host or host/path, the older site design with a plain results table
    const t = await tget(`https://${slug}/search/?q=${q(term)}&locationsearch=${q(place)}&sortColumn=referencedate&sortDirection=desc`), cell = (r, re) => strip(r.match(re)?.[1]).replace(/\s+/g, ' ');
    return t && [...t.matchAll(/<tr class="data-row">[\s\S]*?<\/tr>/g)].map(([r]) => { const url = new URL(r.match(/href="([^"]+)"/)?.[1] || '/', `https://${slug}`).href; return { title: cell(r, /jobTitle-link"[^>]*>([^<]*)/), loc: cell(r, /class="jobLocation">([^<]*)/), url, desc: () => jobPage(url) }; });
  },
  successfactorsNew: async (slug, term, place) => { // slug: host/locale
    const [host, locale] = slug.split('/'), out = [];
    for (let pageNumber = 0; pageNumber < 5; pageNumber++) { const d = await jpost(`https://${host}/services/recruiting/v1/jobs`, { locale, pageNumber, sortBy: '', keywords: term, location: place, facetFilters: {}, brand: '', skills: [], categoryId: 0, alertId: '', rcmCandidateId: '' }); if (!d) return pageNumber ? out : null; const list = (d.jobSearchResult || []).map((x) => x.response); out.push(...list); if (list.length < 10) break; }
    return out.map((p) => { const url = new URL(`https://${host}/job/${strip(p.unifiedUrlTitle || p.urlTitle || 'job')}/${p.id}-${locale}/`).href; return { title: p.unifiedStandardTitle, loc: strip((p.jobLocationShort || []).join('; ')), url, posted: day(p.unifiedStandardStart), desc: () => jobPage(url) }; });
  },
  phenom: async (slug, term, place) => { // slug: host/country/language as in the site's own addresses
    const [host, country, lang] = slug.split('/'), out = [];
    for (let from = 0; from < 100; from += 50) { const d = (await jpost(`https://${host}/widgets`, { lang: `${lang}_${country}`, deviceType: 'desktop', country, pageName: 'search-results', ddoKey: 'refineSearch', sortBy: '', subsearch: '', from, jobs: true, counts: true, all_fields: ['country'], size: 50, clearAll: false, jdsource: 'facets', isSliderEnable: false, siteType: 'external', keywords: term, global: true, selected_fields: /^india$/i.test(place.trim()) ? { country: ['India'] } : {} }))?.refineSearch; if (!d?.data) return from ? out : null; const list = d.data.jobs || []; out.push(...list); if (list.length < 50) break; }
    return out.map((p) => { const url = `https://${host}/${country}/${lang}/job/${p.jobSeqNo}/${q(p.title.replace(/[^\p{L}\p{N}]+/gu, '-'))}`; return { title: p.title, check: true, loc: [...new Set([p.cityStateCountry || p.location, ...(p.multi_location || []).map((x) => x?.location || x)])].filter((x) => typeof x === 'string').join('; '), url, posted: day(p.postedDate), desc: async () => (await advert(url))?.desc || p.descriptionTeaser }; });
  },
  amazon: async (slug, term, place) => (await jget(`https://www.amazon.jobs/en/search.json?base_query=${q(term)}&loc_query=${q(place)}&result_limit=100&offset=0`))?.jobs?.map((p) => ({ title: p.title, loc: p.normalized_location, url: `https://www.amazon.jobs${p.job_path}`, posted: day(p.posted_date), check: true, desc: async () => [p.description, p.basic_qualifications, p.preferred_qualifications].join('\n') })),
  ibm: async (slug, term, place) => (await jpost('https://www-api.ibm.com/search/api/v2', { appId: 'careers', scopes: ['careers2'], query: { bool: { must: [{ simple_query_string: { query: term, fields: ['title'] } }] } }, post_filter: { term: { field_keyword_05: place } }, size: 50, _source: ['title', 'url', 'description', 'field_keyword_19'] }))?.hits?.hits?.map(({ _source: p }) => ({ title: p.title, loc: `${p.field_keyword_19}, ${place}`, url: p.url, desc: async () => `${p.description}\n(IBM gives only this summary. Open the advert for the full text.)` })),
};
async function remoteBoards(f) {
  const out = [];
  const ro = await jget('https://remoteok.com/api');
  for (const p of Array.isArray(ro) ? ro.slice(1) : []) if (p.position && f.title(p.position) && !BAD_LOC.test(p.location || '')) out.push(J(p.company, p.position, p.location || 'Remote', p.url || p.apply_url, 'RemoteOK', p.salary_min ? `${p.salary_min}-${p.salary_max} USD` : '', p.description, p.date?.slice(0, 10)));
  const rm = await jget('https://remotive.com/api/remote-jobs?limit=200');
  for (const p of rm?.jobs || []) if (f.title(p.title) && !BAD_LOC.test(p.candidate_required_location || '')) out.push(J(p.company_name, p.title, p.candidate_required_location || 'Remote', p.url, 'Remotive', p.salary, p.description, p.publication_date?.slice(0, 10)));
  return out;
}
// onProgress({done,total,note}) keeps the screen live. Returns { jobs, failed }: the caller skips roles it already has, failed names the companies that did not answer.
export async function runSearch(settings, onProgress = () => {}) {
  const f = makeFilter(settings);
  const terms = (settings.titles || []).slice(0, 6);
  const places = (settings.locations || []).slice(0, 3);
  const jobs = [], failed = []; let done = 0;
  const lists = WATCH.filter((w) => !(settings.skipCompanies || []).includes(w.company));
  const total = lists.length + 1;
  const tick = (note) => onProgress({ done: ++done, total, note });
  let next = 0; // 8 at a time, so one slow company does not hold up the rest
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < lists.length) { const w = lists[next++]; try { jobs.push(...await board(w, f, terms, places, settings)); } catch { failed.push(w.company); } tick(w.company); } }));
  try { jobs.push(...await remoteBoards(f)); } catch {} tick('Remote boards');
  const uniq = new Map(); for (const j of jobs) uniq.set(j.id, j);
  return { jobs: [...uniq.values()].filter((j) => j.desc.length > 150), failed };
}
