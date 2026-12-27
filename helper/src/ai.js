// One call, many providers. The user's keys are tried in the order they set; if one fails or is rate limited, the next is used.
export const PROVIDERS = {
  openai:     { label: 'ChatGPT (OpenAI)', kind: 'oai', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  gemini:     { label: 'Google Gemini', kind: 'oai', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-flash-latest' },
  claude:     { label: 'Claude (Anthropic)', kind: 'anthropic', url: 'https://api.anthropic.com/v1/messages', model: 'claude-sonnet-5-5' },
  grok:       { label: 'Grok (xAI)', kind: 'oai', url: 'https://api.x.ai/v1/chat/completions', model: 'grok-3-mini' },
  deepseek:   { label: 'DeepSeek', kind: 'oai', url: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat' },
  openrouter: { label: 'OpenRouter', kind: 'oai', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/auto' },
  cloudflare: { label: 'Cloudflare Workers AI', kind: 'oai', url: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions', model: '@cf/meta/llama-3.1-8b-instruct', needsAccount: true },
  ollama:     { label: 'Ollama (this computer)', kind: 'oai', url: 'http://localhost:11434/v1/chat/completions', model: 'llama3.2', noKey: true },
  custom:     { label: 'Other (OpenAI-compatible URL)', kind: 'oai', url: '', model: '', needsUrl: true },
};
const LIMITS = { strong: Infinity, medium: 25000, small: 14000 }; // characters of text each model class gets. shortcut: small local models with a 4k window may still drop the start, raise their context if so
const fit = (messages, tier) => messages.map((m) => (m.role === 'user' ? { ...m, content: m.content.slice(0, LIMITS[tier] ?? 25000) } : m));
async function callOne(k, messages, { json = false, maxTokens = 2500, timeout = 90000, whole = false } = {}) {
  const p = PROVIDERS[k.provider];
  if (k.provider === 'gemini') maxTokens += 8000; // Gemini counts its hidden thinking as output, so a tight limit cuts the answer off
  else messages = fit(messages, k.tier); // Gemini has room for the full text
  if (!p) throw new Error('Unknown provider ' + k.provider);
  const model = k.model || p.model;
  let url = k.url || p.url;
  if (p.needsAccount) url = url.replace('{account}', encodeURIComponent(k.account || ''));
  const ctl = AbortSignal.timeout(timeout);
  if (p.kind === 'anthropic') {
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const r = await fetch(url, { method: 'POST', signal: ctl, headers: { 'content-type': 'application/json', 'x-api-key': k.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system: sys, messages: messages.filter((m) => m.role !== 'system') }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message || ''}`.trim());
    if (whole && j.stop_reason === 'max_tokens') throw new Error('the reply was cut off');
    return j.content?.map((c) => c.text).join('') || '';
  }
  const headers = { 'content-type': 'application/json' };
  if (k.key) headers.authorization = 'Bearer ' + k.key;
  const body = { model, messages, max_tokens: maxTokens };
  if (json && k.provider === 'openai') body.response_format = { type: 'json_object' };
  const r = await fetch(url, { method: 'POST', signal: ctl, headers, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(j.error?.message || j[0]?.error?.message || '').toString().slice(0, 200)}`.trim());
  if (whole && j.choices?.[0]?.finish_reason === 'length') throw new Error('the reply was cut off');
  return j.choices?.[0]?.message?.content || '';
}
// keys: [{provider, key, model?, account?, url?}] in priority order. Returns {text, used}.
let ROTATE = true, TURN = 0;
export const configureAi = (o = {}) => { if ('rotate' in o) ROTATE = !!o.rotate; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function complete(keys, messages, opts) {
  if (!keys?.length) throw new Error('No AI key added yet. Add one in Settings.');
  if (opts?.steady) { const size = messages.filter((m) => m.role === 'user').reduce((n, m) => n + m.content.length, 0), room = (k) => k.provider === 'gemini' || (LIMITS[k.tier] ?? 25000) >= size; keys = keys.map((k) => ({ ...k, cut: !room(k) })).sort((a, b) => a.cut - b.cut); } // the same key each time, and first one that can read the whole text
  const errors = []; let waited = false;
  for (let pass = 0; pass < 2; pass++) {
    let limited = 0, wait = 0;
    const start = ROTATE && !opts?.steady && keys.length > 1 ? (TURN++) % keys.length : 0; // spread the load so every key's free allowance gets used
    for (const k of [...keys.slice(start), ...keys.slice(0, start)]) {
      for (const model of [k.model, ...(k.alts || [])]) {
        try { return { text: await callOne({ ...k, model: model || k.model }, messages, opts), used: k.provider, cut: !!k.cut }; }
        catch (e) {
          const msg = String(e.message).replace(k.key || '\0', '[key]');
          if (/^429|rate limit|quota/i.test(msg)) { limited++; const m = msg.match(/try again in (?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i); wait = Math.max(wait, m ? (Number(m[1] || 0) * 60 + Number(m[2] || 0)) * 1000 : 8000); if (pass) errors.push(`${k.provider} ${model}: ${msg}`); continue; }
          errors.push(`${k.provider} ${model}: ${msg}`); break; // other errors (bad key, no credit) will not be fixed by another model
        }
      }
    }
    if (!limited || waited || wait > 25000) break;
    waited = true; await sleep(wait + 500); // everyone is rate-limited: wait a moment, then go round once more
  }
  throw new Error('Every AI key failed. ' + errors.slice(-4).join(' | '));
}
export function extractJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('No JSON in reply');
  return JSON.parse(m[0]);
}

// ---- Automatic set-up for a newly added key: check it works, pick a sensible model, and note how strong it is. ----
const PREFER = {
  openai: [/^gpt-5(?!.*(nano|mini))/, /^gpt-4\.1(?!.*(nano|mini))/, /^gpt-4o$/, /^gpt-4o-mini/],
  gemini: [/^gemini-flash-latest$/, /^gemini-3(\.\d+)?-flash(?!.*(lite|preview))/, /^gemini-3(\.\d+)?-flash/, /^gemini-flash-lite-latest$/, /gemini-2\.5-flash(?!.*lite)/, /gemini-3.*flash-lite/],
  claude: [/sonnet-5/, /opus-5/, /sonnet-4/, /haiku/],
  grok: [/grok-4/, /grok-3(?!.*mini)/, /grok-3-mini/],
  deepseek: [/deepseek-chat/, /deepseek-reasoner/],
  openrouter: [/^openrouter\/auto$/],
  custom: [/llama-?3\.3-70b/, /gpt-oss-120b/, /qwen3?.*(235|72|32)b/, /llama-?3\.1-70b/, /mistral-(large|medium)/, /deepseek-(v3|chat)/, /llama-?3\.1-8b|llama3\.1-8b/, /gpt-oss-20b/, /gemma.*(27|12)b/],
  ollama: [/qwen2\.5:(14|7)b/, /llama3\.[123]/, /mistral/, /gemma/, /./],
};
export const tierOf = (provider, model = '') => {
  if (provider === 'gemini' && /flash/i.test(model) && !/lite/i.test(model)) return 'medium';
  if (/mini|nano|lite|flash|haiku|[0-9]b\b|:[0-9]b|llama3\.2|gemma/i.test(model) || provider === 'ollama') return /(14|32|70|72|120|235|405)b/i.test(model) ? 'medium' : 'small';
  if (/pro|sonnet|opus|gpt-5|gpt-4\.1|gpt-4o$|grok-4|reasoner/i.test(model)) return 'strong';
  return 'medium';
};
const NOT_CHAT = /lyria|banana|antigravity|deep-research|omni|argon|carbon|hydrogen|neon|whisper|tts|guard|safeguard|embed|orpheus|allam|moderation|rerank|transcri|image|vision-only|dall|sora|realtime|audio|parse|clip|ocr/i;
async function listModels(k) {
  const p = PROVIDERS[k.provider]; let url = (k.url || p.url).replace('{account}', encodeURIComponent(k.account || ''));
  if (p.kind === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': k.key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(r.status === 401 ? 'The key was rejected (401).' : 'Provider answered ' + r.status);
    return (await r.json()).data.map((m) => m.id);
  }
  if (k.provider === 'ollama') {
    const r = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!r?.ok) throw Object.assign(new Error('Ollama is not running on this computer. Install it from ollama.com, open it, then try again.'), { ollamaMissing: true });
    return (await r.json()).models.map((m) => m.name);
  }
  if (k.provider === 'cloudflare') return [];
  const r = await fetch(url.replace(/\/chat\/completions$/, '/models'), { headers: k.key ? { authorization: 'Bearer ' + k.key } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'The key was rejected (' + r.status + '). Check you copied the whole key.' : 'Provider answered ' + r.status);
  const j = await r.json(); return (j.data || j.models || []).map((m) => String(m.id || m.name).replace(/^models\//, '')).filter((m) => !NOT_CHAT.test(m));
}
// Returns the key entry ready to save: { ...k, model, tier, checked }
export async function setupKey(k) {
  const p = PROVIDERS[k.provider]; if (!p) throw new Error('Unknown provider');
  let models = [];
  try { models = await listModels(k); } catch (e) { if (e.ollamaMissing) throw e; throw new Error(e.message); }
  let model = k.model || '';
  if (!model) { for (const re of PREFER[k.provider] || []) { model = models.find((m) => re.test(m)) || ''; if (model) break; } model = model || p.model || models[0] || ''; }
  if (!model) throw new Error('No usable model found for this key.');
  const alts = [];
  for (const re of [...(PREFER[k.provider] || []), ...(k.provider === 'custom' ? [] : PREFER.custom)]) { const m = models.find((x) => re.test(x) && x !== model && !alts.includes(x)); if (m && alts.length < 3) alts.push(m); }
  let test = null, lastErr = '';
  for (const m of [model, ...alts]) { // if the first choice is busy or limited, try the next one before giving up
    const cand = { ...k, model: m, alts: [model, ...alts].filter((x) => x !== m), tier: tierOf(k.provider, m) };
    try { await callOne(cand, [{ role: 'user', content: 'Reply with the single word OK.' }], { maxTokens: 20, timeout: 15000 }); test = cand; break; }
    catch (e) { lastErr = String(e.message).replace(k.key || '\0', '[key]'); if (/^(401|403)/.test(lastErr)) break; }
  }
  if (!test) throw new Error(`The key is valid but a test message failed (${lastErr}). Often this means no credit or a free-tier limit.`);
  return { ...test, checked: new Date().toISOString().slice(0, 10) };
}
// Local models: if Ollama is installed but has no model yet, fetch a small one in the background.
export async function ollamaStatus() {
  const r = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!r?.ok) return { running: false, models: [] };
  return { running: true, models: (await r.json()).models.map((m) => m.name) };
}
export async function ollamaPull(model = 'llama3.2', onProgress = () => {}) {
  const r = await fetch('http://localhost:11434/api/pull', { method: 'POST', body: JSON.stringify({ name: model, stream: true }) });
  if (!r.ok) throw new Error('Ollama could not fetch ' + model);
  const rd = r.body.getReader(), dec = new TextDecoder();
  for (;;) { const { done, value } = await rd.read(); if (done) break; for (const l of dec.decode(value).split('\n').filter(Boolean)) { try { const o = JSON.parse(l); if (o.total) onProgress({ done: o.completed || 0, total: o.total, note: o.status }); } catch {} } }
}
