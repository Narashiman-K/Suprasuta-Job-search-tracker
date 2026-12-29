// Searches run only on the user's computer. Each role keeps the direct apply link on the company's own page when one exists.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
const WATCH = JSON.parse(readFileSync(new URL('./watchlist.json', import.meta.url), 'utf8'));
export const CAREER_LINKS = JSON.parse(readFileSync(new URL('./career-links.json', import.meta.url), 'utf8')); // companies whose sites cannot be searched automatically
const strip = (t) => String(t || '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
const pull = async (as, u, init) => { for (let i = 0; i < 2; i++) { try { const r = await fetch(u, { ...init, headers: { 'user-agent': 'Mozilla/5.0', ...(init?.headers || {}) }, signal: AbortSignal.timeout(25000) }); if (r.ok) return as === 'page' ? { url: r.url, text: await r.text() } : await r[as](); } catch {} await new Promise((s) => setTimeout(s, 1500)); } return null; };
const jget = (u, init) => pull('json', u, init), tget = (u) => pull('text', u), jpost = (u, b) => jget(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const must = (d) => { if (!d) throw new Error('no answer'); return d; }; // a company that does not answer is reported, never shown as "no roles"
const BAD_LOC = /\b(us|usa|united states|canada|uk|united kingdom|europe|emea|latam|germany|france|australia|brazil|ireland|netherlands|spain|poland|japan|korea|singapore|ksa|saudi|uae|dubai|israel|china|mexico|italy|sweden|denmark|norway|finland|switzerland|austria|belgium|portugal|new zealand|argentina|colombia|chile|turkey|nigeria|kenya|south africa|philippines|vietnam|indonesia|malaysia|thailand|taiwan|hong kong|apac|asia|north america|americas|dach|nordics|benelux|anz)\b/i;
const IN_CITIES = ['Bengaluru', 'Bangalore', 'Hyderabad', 'Chennai', 'Mumbai', 'Pune', 'Gurugram', 'Gurgaon', 'Noida', 'New Delhi', 'Kolkata', 'Ahmedabad', 'Coimbatore', 'Kochi', 'Jaipur', 'Trivandrum']; // many Indian adverts name only the city
export const jobId = (c, t, u) => crypto.createHash('sha1').update(`${c}|${t}|${u}`.toLowerCase()).digest('hex').slice(0, 12);
export function makeFilter(s) {
  const any = (arr) => arr.length ? new RegExp(arr.map((x) => x.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i') : null;
  const titles = any(s.titles || []), excl = any(s.exclude || []), places = any((s.locations || []).flatMap((l) => (/^\s*india\s*$/i.test(l) ? [l, ...IN_CITIES] : [l]))), here = places && new RegExp(`(?<![a-z])(?:${places.source})(?![a-z])`, 'i'); // whole words, so India does not match Indiana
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
  } else if (LIST[w.kind]) { // one request gives every open job
    for (const p of must(await LIST[w.kind](w.slug, w.map))) if (p.title && f.title(p.title) && f.loc(p.loc)) out.push(J(w.company, p.title, p.loc, p.url, 'company site', '', p.desc ?? await p.more(), p.posted));
  } else if (w.kind === 'sitemap') { // the site's own published list of advert addresses, then each advert whose address fits the job titles
    const want = (settings.titles || []).map((t) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)), urls = await sitemapJobs(w.slug);
    const fits = urls.filter((u) => { const x = words(u); return want.some((t) => t.every((k) => x.includes(k))) && !/\/(fr|de|es|it|pt|ja|jp|zh|cn|ko|kr|pl|nl)\//i.test(new URL(u).pathname) && (!w.city || f.loc(decodeURIComponent(u).replace(/[-_/]+/g, ' '))) && !settings.known?.has(u) && !settings.unfit?.has(u); });
    // Opens at most 80 adverts per company in one search, the user's places first. Adverts seen before are left out above, so the next search goes on with the rest.
    const inIndia = (u) => (f.loc(words(u)) ? 0 : 1);
    for (const u of [...new Set(fits)].sort((a, b) => inIndia(a) - inIndia(b)).slice(0, 80)) { const p = await advert(u, w.loose); if (p && f.title(p.title) && f.loc(p.loc)) out.push({ ...J(w.company, p.title, p.loc, p.url, 'company site', '', p.desc, p.posted), src: u }); else if (p) settings.unfit?.add(u); }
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
async function sitemapJobs(list) { // list: one or more addresses separated by spaces, each a sitemap or an ordinary page that links to its adverts
  const todo = list.split(' '), seen = new Set(), urls = []; let ok = false;
  while (todo.length && seen.size < 20) { const u = todo.shift(); if (seen.has(u)) continue; seen.add(u); const t = await tget(u); if (!t) continue; ok = true;
    if (/<html/i.test(t.slice(0, 2000))) { urls.push(...[...t.matchAll(/<a\b[^>]*?href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/g)].flatMap((m) => { try { return [new URL(m[1].replace(/&amp;/g, '&'), u).href + '#' + q(strip(m[2]).replace(/\s+/g, ' ').slice(0, 120))]; } catch { return []; } })); continue; } // the link text goes after #, many addresses do not hold the job title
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
    const from = [].concat(p.applicantLocationRequirements || []).map((l) => l?.name?.name || l?.name || l?.address?.addressCountry).filter((x) => typeof x === 'string').map((x) => COUNTRY[x.toUpperCase()] || x).join(', '); // the countries a remote role hires from
    return { company: strip(p.hiringOrganization?.name), title: strip(p.title || p.name), loc: loc || (p.jobLocationType === 'TELECOMMUTE' ? `Remote ${from}`.trim() : ''), desc: strip(strip(p.description)), posted: day(p.datePosted) };
  }
  return null;
}
const advert = async (u, loose) => { const r = await pull('page', u), p = r && (readPosting(r.text) || plainPosting(r.text, r.url) || (loose ? loosePosting(r.text, u) : null)); return p && { ...p, url: r.url.split('#')[0] }; };
// Last choice, only for companies marked "loose" in watchlist.json: heading and main text of the advert page, and the place from the text of the link that led there.
export function loosePosting(t, u) {
  const title = strip(t.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]).replace(/\s+/g, ' '), link = decodeURIComponent(u.split('#')[1] || ''); if (!title || !link) return null;
  const clean = t.replace(/<(script|style|nav|header|footer|form|svg|noscript)\b[\s\S]*?<\/\1>/gi, ''), body = clean.match(/<(main|article)\b[\s\S]*<\/\1>/i)?.[0] || clean.slice(Math.max(0, clean.search(/<h1\b/i)));
  const desc = strip(body).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n'); return desc.length < 500 ? null : { title, loc: link.replace(title, '').replace(/^[\s|,·•-]+/, '').slice(0, 80) || link.slice(0, 80), desc, posted: '' };
}
// SuccessFactors pages mark the title and text in the page itself, and put the city before the title in the address.
export function plainPosting(t, u) {
  const title = strip(String(t || '').match(/(?:itemprop|data-careersite-propertyid)="title"[^>]*>([\s\S]*?)<\//)?.[1]), slug = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); if (!title) return null;
  const path = words(new URL(u).pathname.replace(/.*\/job\/([^/]+).*/, '/$1')).trim(), [city, area = ''] = path.split(slug(title)), loc = area || city !== path ? `${city} ${area}`.replace(/\bind\b/, 'India') : path;
  const after = city || area ? '' : strip(t.slice(t.search(/(?:itemprop|data-careersite-propertyid)="title"/)).replace(/^[\s\S]*?<\//, '</').slice(0, 6000)).split('\n').map((x) => x.trim()).filter(Boolean)[0] || ''; // some sites give the place only under the title
  return { title, loc: after.length < 60 && after ? after : loc.replace(/\d{4,}/g, '').replace(/\s+/g, ' ').trim().replace(/\b[a-z]/g, (c) => c.toUpperCase()), desc: strip(strip(jobText(t))), posted: '' };
}
const jobText = (t) => { const i = t.search(/(?:itemprop|data-careersite-propertyid)="description"|class="jobdescription"/); return i < 0 ? '' : t.slice(t.indexOf('>', i) + 1, i + 30000).replace(/<(script|style)[\s\S]*?<\/\1>/g, ''); };
const jobPage = async (u) => jobText((await tget(u)) || '');
const at = (...x) => x.filter((v) => v && typeof v === 'string').join(', ');
const pick = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
const LIST = {
  rss: async (slug) => rssItems(await tget(slug))?.map((v) => ({ title: v('title').replace(/\s*\([^()]*\)$/, ''), loc: v('g:location').replace(/\bIN\b(?=,|$)/, 'India'), url: v('link'), desc: v('description') })),
  feed: async (slug, m) => { const d = await jget(slug); return d && (m.list ? pick(d, m.list) : d)?.map((p) => ({ title: pick(p, m.title), loc: m.loc.split(',').map((k) => [].concat(pick(p, k) ?? k).join(', ')).join(', '), url: m.url.replace(/\{(.+?)\}/g, (_, k) => pick(p, k)), desc: strip(pick(p, m.desc)) })); }, // a company's own public job list, its field names are in watchlist.json
  keka: async (slug) => (await jget(`https://${slug}.keka.com/careers/api/jobs/default/active`))?.map((p) => ({ title: p.title, loc: (p.jobLocations || []).map((l) => at(l.city || l.name, l.countryName)).join('; '), url: `https://${slug}.keka.com/careers/jobdetails/${p.id}`, desc: strip(p.description), posted: day(p.publishedOn) })),
  zoho: async (slug) => { // slug: host/page. Reads the public /jobs pages, robots.txt disallows the list address behind them
    const [host, page] = slug.split('/'), base = `https://${host}/jobs/${page}`, t = await tget(base), raw = [...(t || '').matchAll(/<input type="hidden" value="(\[\{[^"]*?Posting_Title[^"]*)"/g)].map((m) => m[1])[0]; if (!t) return null;
    const text = (u) => String(u || '').replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\\/g, '\\').replace(/\\-/g, '-');
    return JSON.parse((raw || '[]').replace(/&#34;|&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).map((p) => ({ title: p.Posting_Title || p.Job_Opening_Name, loc: at(p.City, p.State, p.Country || p.Country1) + (p.Remote_Job ? ' Remote' : ''), url: `${base}/${p.id}`, posted: day(p.Date_Opened),
      more: async () => { const x = text((await tget(`${base}/${p.id}`))?.match(/Job_Description\\x22:\\x22([\s\S]*?[^\\])\\x22[,}]/)?.[1]); let d = x; try { d = JSON.parse(`"${x}"`); } catch {} return strip(strip(d)); } }));
  },
  bamboohr: async (slug) => (await jget(`https://${slug}.bamboohr.com/careers/list`))?.result?.map((p) => ({ title: p.jobOpeningName, loc: at(p.atsLocation?.city || p.location?.city, p.atsLocation?.state || p.atsLocation?.province || p.location?.state, p.atsLocation?.country) + (p.isRemote ? ' Remote' : ''), url: `https://${slug}.bamboohr.com/careers/${p.id}`, more: async () => strip((await jget(`https://${slug}.bamboohr.com/careers/${p.id}/detail`))?.result?.jobOpening?.description) })),
  recruitee: async (slug) => (await jget(`https://${slug}.recruitee.com/api/offers/`))?.offers?.map((p) => ({ title: p.title, loc: at(p.city, p.country) + (p.remote ? ' Remote' : ''), url: p.careers_url, desc: strip(`${p.description || ''}\n${p.requirements || ''}`), posted: day(p.published_at?.slice(0, 10)) })),
};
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
    return t && [...t.matchAll(/<tr class="data-row">[\s\S]*?<\/tr>/g)].map(([r]) => { const url = new URL(r.match(/href="([^"]+)"/)?.[1].replace(/&amp;/g, '&') || '/', `https://${slug}`).href; return { title: cell(r, /jobTitle-link"[^>]*>([^<]*)/), loc: cell(r, /class="jobLocation">([^<]*)/), url, desc: () => jobPage(url) }; });
  },
  phenom: async (slug, term, place) => { // slug: host/country/language as in the site's own addresses
    const [host, country, lang] = slug.split('/'), out = [];
    for (let from = 0; from < 100; from += 50) { const d = (await jpost(`https://${host}/widgets`, { lang: `${lang}_${country}`, deviceType: 'desktop', country, pageName: 'search-results', ddoKey: 'refineSearch', sortBy: '', subsearch: '', from, jobs: true, counts: true, all_fields: ['country'], size: 50, clearAll: false, jdsource: 'facets', isSliderEnable: false, siteType: 'external', keywords: term, global: true, selected_fields: /^india$/i.test(place.trim()) ? { country: ['India'] } : {} }))?.refineSearch; if (!d?.data) return from ? out : null; const list = d.data.jobs || []; out.push(...list); if (list.length < 50) break; }
    return out.map((p) => { const url = `https://${host}/${country}/${lang}/job/${p.jobSeqNo}/${q(p.title.replace(/[^\p{L}\p{N}]+/gu, '-'))}`; return { title: p.title, check: true, loc: [...new Set([p.cityStateCountry || p.location, ...(p.multi_location || []).map((x) => x?.location || x)])].filter((x) => typeof x === 'string').join('; '), url, posted: day(p.postedDate), desc: async () => (await advert(url))?.desc || p.descriptionTeaser }; });
  },
  google: async (slug, term, place) => { // robots.txt allows the first results page only, so ask once per title word and never for page 2
    const base = 'https://www.google.com/about/careers/applications/jobs/results/', t = await tget(`${base}?location=${q(place)}&q=${q(term)}`), raw = t?.match(/AF_initDataCallback\(\{key: 'ds:1', hash: '\d+', data:([\s\S]*?), sideChannel/)?.[1]; if (!raw) return null;
    return (JSON.parse(raw)[0] || []).map((p) => ({ title: p[1], check: true, loc: (p[9] || []).map((l) => l[0]).join('; '), url: `${base}${p[0]}`, desc: async () => strip([p[10]?.[1], p[3]?.[1], p[4]?.[1]].filter(Boolean).join('\n')) }));
  },
  amazon: async (slug, term, place) => (await jget(`https://www.amazon.jobs/en/search.json?base_query=${q(term)}&loc_query=${q(place)}&result_limit=100&offset=0`))?.jobs?.map((p) => ({ title: p.title, loc: p.normalized_location, url: `https://www.amazon.jobs${p.job_path}`, posted: day(p.posted_date), check: true, desc: async () => [p.description, p.basic_qualifications, p.preferred_qualifications].join('\n') })),
  ibm: async (slug, term, place) => (await jpost('https://www-api.ibm.com/search/api/v2', { appId: 'careers', scopes: ['careers2'], query: { bool: { must: [{ simple_query_string: { query: term, fields: ['title'] } }] } }, post_filter: { term: { field_keyword_05: place } }, size: 50, _source: ['title', 'url', 'description', 'field_keyword_19'] }))?.hits?.hits?.map(({ _source: p }) => ({ title: p.title, loc: `${p.field_keyword_19}, ${place}`, url: p.url, desc: async () => `${p.description}\n(IBM gives only this summary. Open the advert for the full text.)` })),
};
// Is a remote role open to the user? Boards name the places they hire from, and a list may hold a region instead of the country.
export function openTo(loc, f, settings) {
  if (f.loc(loc)) return true; if (!settings.allowRemote) return false;
  if (!loc) return true;
  const asia = (settings.locations || []).some((l) => /^\s*india\s*$/i.test(l)) && /\b(asia|apac)\b/i.test(loc) && !/\b(southeast|south-east|east) asia\b|exclud\w* india/i.test(loc);
  return asia || (/worldwide|anywhere|global/i.test(loc) && !BAD_LOC.test(loc));
}
// Boards often say "anywhere" for a role whose own text names one country. Case matters here: "US" is a place, "us" is not.
const ELSEWHERE = new RegExp(`\\b(US|USA|EST|CST|PST)\\b|\\bU\\.S\\.|\\b(${BAD_LOC.source.replace(/^\\b\(us\|usa\||\)\\b$/g, '').split('|').filter((x) => !/^(apac|asia)$/.test(x)).map((x) => (x.length < 5 ? x.toUpperCase() : x.replace(/(^| )[a-z]/g, (c) => c.toUpperCase()))).join('|')})\\b`);
export function tiedElsewhere(title, desc, f) {
  if (f.loc(title)) return false;
  if (ELSEWHERE.test(title) || /\b(MEA|(east|west) coast)\b/i.test(title)) return true;
  const text = strip(strip(desc)).replace(/\s+/g, ' '); if (f.loc(text.replace(/\b(remote|anywhere|worldwide|global)\b/gi, ''))) return false;
  return /\bRemote[ ,(-]+(US|USA|United States)\b/.test(text) || [...text.matchAll(/\bBased in [^.!?]{0,40}/g)].some((m) => ELSEWHERE.test(m[0])) || [...text.matchAll(/(candidates?|applicants?|you|must|need to|required to|(?:role|position)[^.!?]{0,40}) (?:[a-z]+ ){0,3}(based|located|resid(?:e|ing)|liv(?:e|ing)|authori[sz]ed to work|eligible to work|right to work)\b[^.!?]{0,70}/gi)].some((m) => ELSEWHERE.test(m[0]));
}
const rssItems = (t) => t?.split('<item>').slice(1).map((x) => (k) => strip(strip(x.match(new RegExp(`<${k}>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${k}>`))?.[1])));
const WWR = ['customer-support', 'sales-and-marketing', 'management-and-finance', 'product', 'full-stack-programming', 'back-end-programming', 'front-end-programming', 'programming', 'devops-sysadmin', 'design'].map((c) => `remote-${c}-jobs`).concat('all-other-remote-jobs');
// Public feeds these boards publish for reuse. Their terms ask for a link back and the name of the board, so both stay on the role.
export const BOARDS = {
  RemoteOK: async () => { const d = await jget('https://remoteok.com/api'); return Array.isArray(d) ? d.slice(1).filter((p) => p.position).map((p) => [p.company, p.position, p.location, p.url || p.apply_url, p.salary_min ? `${p.salary_min}-${p.salary_max} USD` : '', p.description, day(p.date)]) : null; },
  Remotive: async () => (await jget('https://remotive.com/api/remote-jobs'))?.jobs?.map((p) => [p.company_name, p.title, p.candidate_required_location, p.url, p.salary, p.description, day(p.publication_date)]),
  'Working Nomads': async () => (await jget('https://www.workingnomads.com/api/exposed_jobs/'))?.map((p) => [p.company_name, p.title, p.location, p.url, '', p.description, day(p.pub_date)]),
  'We Work Remotely': async () => {
    const out = []; let ok = false;
    for (const c of WWR) { const list = rssItems(await tget(`https://weworkremotely.com/categories/${c}.rss`)); if (list) ok = true; for (const v of list || []) { const [, company, title] = v('title').match(/^(.+?):\s+(.+)$/s) || ['', 'We Work Remotely', v('title')]; out.push([company, title, v('region').replace(/ Only$/, ''), v('guid'), '', v('description'), day(v('pubDate'))]); } }
    return ok ? out : null;
  },
  'Authentic Jobs': async (f) => { // about 80 roles, listed in its sitemap. Opens only those whose address fits the job titles
    const t = await tget('https://authenticjobs.com/job-sitemap.xml'), out = [];
    for (const [, u] of t?.matchAll(/<loc>([^<]*\/job\/[^<]*)/g) || []) if (f.title(words(u))) { const p = await advert(u); if (p) out.push([p.company, p.title, p.loc, u, '', p.desc, p.posted]); }
    return t && out;
  },
  // shortcut: the newest 6,000 of about 74,000 roles (four days or so), the site has no search by title. Raise it if daily searches start to miss roles.
  Remotely: async () => {
    const out = [];
    for (let at = 0; at < 6000; at += 100) { const d = await jget(`https://tryremotely.com/api/v1/job-listings?limit=100&offset=${at}`); if (!d?.jobs) { if (at) break; return null; } if (!d.jobs.length) break;
      for (const p of d.jobs) { const places = (p.locations || []).filter((l) => p.workModel === 'Remote' || !/worldwide/i.test(l)).join(', '); if (places || p.workModel === 'Remote') out.push([p.companyName, p.title, places, p.guid, p.minSalary ? `${p.minSalary}-${p.maxSalary} ${p.currency}` : '', p.description, day(p.pubDate * 1000)]); } }
    return out;
  },
};
export async function remoteBoards(f, settings) {
  const jobs = [], failed = [], own = new Set(WATCH.map((w) => w.company.toLowerCase())); // these companies are read on their own sites, which name the real place
  await Promise.all(Object.entries(BOARDS).map(async ([name, read]) => { try { for (const [company, title, loc, url, pay, desc, posted] of must(await read(f))) if (title && url && f.title(title) && !own.has(String(company).trim().toLowerCase()) && openTo(loc, f, settings) && (f.loc(String(loc).replace(/remote|anywhere|worldwide|global/gi, '')) || !tiedElsewhere(title, desc, f))) jobs.push(J(company, title, loc || 'Remote', url, name, pay, desc, posted)); } catch { failed.push(name); } }));
  return { jobs, failed };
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
  const remote = await remoteBoards(f, settings); jobs.push(...remote.jobs); failed.push(...remote.failed); tick('Remote job sites');
  const uniq = new Map(); for (const j of jobs) uniq.set(j.id, j);
  return { jobs: [...uniq.values()].filter((j) => j.desc.length > 150), failed };
}
