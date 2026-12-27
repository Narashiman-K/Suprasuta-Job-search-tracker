// Deterministic clean-up applied to every CV and cover letter after the AI writes it. The AI is also told these rules in its prompt.
const BANNED = ['spearheaded', 'orchestrated', 'delved', 'delve', 'navigated', 'seamless', 'seamlessly', 'dynamic', 'leveraged', 'leverage', 'unleashed', 'unlock', 'tapestry', 'testament', 'robust', 'cutting-edge', 'synergy', 'passionate about', 'game-changer', 'in today\'s fast-paced'];
const SWAP = { spearheaded: 'led', orchestrated: 'coordinated', navigated: 'handled', leveraged: 'used', leverage: 'use', seamless: 'smooth', seamlessly: 'smoothly', unleashed: 'released', robust: 'solid', dynamic: 'changing' };
const BRIT = [[/\borganiz/gi, 'organis'], [/\bprioritiz/gi, 'prioritis'], [/\bautomatiz/gi, 'automatis'], [/\bcustomiz/gi, 'customis'], [/\bmodeliz/gi, 'modelis'], [/\boptimiz/gi, 'optimis'], [/\bstandardiz/gi, 'standardis'], [/\bsummariz/gi, 'summaris'], [/\brealiz/gi, 'realis'], [/\brecogniz/gi, 'recognis'], [/\bcenter\b/gi, 'centre'], [/\bprogram\b(?! manager| management)/gi, 'programme']];
export function humanize(text, { british = true } = {}) {
  let t = String(text);
  t = t.replace(/[\u2010\u2011\u2012]/g, '-').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/(\d) %/g, '$1%');
  t = t.replace(/(\d)\s*[\u2014\u2013]\s*(?=\d|present|now|current|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d)/gi, '$1 - '); // date ranges keep a hyphen
  t = t.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/ ,/g, ',');
  for (const [w, r] of Object.entries(SWAP)) t = t.replace(new RegExp(`\\b${w}\\b`, 'gi'), (m) => (m[0] === m[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r));
  if (british) for (const [re, r] of BRIT) t = t.replace(re, (m) => (m[0] === m[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r));
  const left = BANNED.filter((w) => new RegExp(`\\b${w.replace(/[-']/g, '.')}\\b`, 'i').test(t));
  return { text: t.replace(/\n{3,}/g, '\n\n').trim() + '\n', leftover: left };
}
export const WRITING_RULES = 'Write like a plain-spoken professional. British English. No em dashes or en dashes. Short, factual sentences. Never use: spearheaded, orchestrated, delved, navigated, seamless, dynamic, leveraged, unleashed, robust, passionate. Never invent employers, dates, numbers, skills or tools. Use only the facts supplied. State each point directly: no "not only X but Y", no closing line that repeats the point, no build-up before it, no groups of three for effect, no trailing "-ing" phrase that claims importance. Use simple verbs such as built, designed, managed. Vary sentence length. Never point out a gap, a weakness or a missing skill.';
