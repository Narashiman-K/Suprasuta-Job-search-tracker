// One call, many providers. The user's keys are tried in the order they set; if one fails or is rate limited, the next is used.
export const PROVIDERS = {
  openai:     { label: 'ChatGPT (OpenAI)', kind: 'oai', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  gemini:     { label: 'Google Gemini', kind: 'oai', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.0-flash' },
  claude:     { label: 'Claude (Anthropic)', kind: 'anthropic', url: 'https://api.anthropic.com/v1/messages', model: 'claude-sonnet-5-5' },
  grok:       { label: 'Grok (xAI)', kind: 'oai', url: 'https://api.x.ai/v1/chat/completions', model: 'grok-3-mini' },
  deepseek:   { label: 'DeepSeek', kind: 'oai', url: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat' },
  openrouter: { label: 'OpenRouter', kind: 'oai', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/auto' },
  cloudflare: { label: 'Cloudflare Workers AI', kind: 'oai', url: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions', model: '@cf/meta/llama-3.1-8b-instruct', needsAccount: true },
  ollama:     { label: 'Ollama (this computer)', kind: 'oai', url: 'http://localhost:11434/v1/chat/completions', model: 'llama3.2', noKey: true },
  custom:     { label: 'Other (OpenAI-compatible URL)', kind: 'oai', url: '', model: '', needsUrl: true },
};
const LIMITS = { strong: 1, medium: 0.7, small: 0.45 }; // share of the normal context each model class gets
function fit(messages, tier) {
  const r = LIMITS[tier] ?? 0.7; if (r === 1) return messages;
  return messages.map((m) => (m.role === 'user' && m.content.length > 3000 ? { ...m, content: m.content.slice(0, Math.floor(m.content.length * r)) } : m));
}
async function callOne(k, messages, { json = false, maxTokens = 2500 } = {}) {
  const p = PROVIDERS[k.provider];
  messages = fit(messages, k.tier);
  if (!p) throw new Error('Unknown provider ' + k.provider);
  const model = k.model || p.model;
  let url = k.url || p.url;
  if (p.needsAccount) url = url.replace('{account}', encodeURIComponent(k.account || ''));
  const ctl = AbortSignal.timeout(90000);
  if (p.kind === 'anthropic') {
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const r = await fetch(url, { method: 'POST', signal: ctl, headers: { 'content-type': 'application/json', 'x-api-key': k.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system: sys, messages: messages.filter((m) => m.role !== 'system') }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${j.error?.message || ''}`.trim());
    return j.content?.map((c) => c.text).join('') || '';
  }
  const headers = { 'content-type': 'application/json' };
  if (k.key) headers.authorization = 'Bearer ' + k.key;
  const body = { model, messages, max_tokens: maxTokens };
  if (json && k.provider === 'openai') body.response_format = { type: 'json_object' };
  const r = await fetch(url, { method: 'POST', signal: ctl, headers, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(j.error?.message || j[0]?.error?.message || '').toString().slice(0, 200)}`.trim());
  return j.choices?.[0]?.message?.content || '';
}
// keys: [{provider, key, model?, account?, url?}] in priority order. Returns {text, used}.
export async function complete(keys, messages, opts) {
  if (!keys?.length) throw new Error('No AI key added yet. Add one in Settings.');
  const errors = [];
  for (const k of keys) {
    try { return { text: await callOne(k, messages, opts), used: k.provider }; }
    catch (e) { errors.push(`${k.provider}: ${String(e.message).replace(k.key || '\0', '[key]')}`); }
  }
  throw new Error('Every AI key failed. ' + errors.join(' | '));
}
export function extractJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('No JSON in reply');
  return JSON.parse(m[0]);
}

// ---- Automatic set-up for a newly added key: check it works, pick a sensible model, and note how strong it is. ----
const PREFER = {
  openai: [/^gpt-5(?!.*(nano|mini))/, /^gpt-4\.1(?!.*(nano|mini))/, /^gpt-4o$/, /^gpt-4o-mini/],
  gemini: [/gemini-2\.5-pro/, /gemini-2\.5-flash(?!.*lite)/, /gemini-2\.0-flash(?!.*lite)/, /gemini.*flash/],
  claude: [/sonnet-5/, /opus-5/, /sonnet-4/, /haiku/],
  grok: [/grok-4/, /grok-3(?!.*mini)/, /grok-3-mini/],
  deepseek: [/deepseek-chat/, /deepseek-reasoner/],
  openrouter: [/^openrouter\/auto$/],
  ollama: [/qwen2\.5:(14|7)b/, /llama3\.[123]/, /mistral/, /gemma/, /./],
};
export const tierOf = (provider, model = '') => {
  if (/mini|nano|lite|flash|haiku|[0-9]b\b|:[0-9]b|llama3\.2|gemma/i.test(model) || provider === 'ollama') return /(14|32|70)b/i.test(model) ? 'medium' : 'small';
  if (/pro|sonnet|opus|gpt-5|gpt-4\.1|gpt-4o$|grok-4|reasoner/i.test(model)) return 'strong';
  return 'medium';
};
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
  const j = await r.json(); return (j.data || j.models || []).map((m) => String(m.id || m.name).replace(/^models\//, ''));
}
// Returns the key entry ready to save: { ...k, model, tier, checked }
export async function setupKey(k) {
  const p = PROVIDERS[k.provider]; if (!p) throw new Error('Unknown provider');
  let models = [];
  try { models = await listModels(k); } catch (e) { if (e.ollamaMissing) throw e; throw new Error(e.message); }
  let model = k.model || '';
  if (!model) { for (const re of PREFER[k.provider] || []) { model = models.find((m) => re.test(m)) || ''; if (model) break; } model = model || p.model || models[0] || ''; }
  if (!model) throw new Error('No usable model found for this key.');
  const test = { ...k, model, tier: tierOf(k.provider, model) };
  try { await callOne(test, [{ role: 'user', content: 'Reply with the single word OK.' }], { maxTokens: 20 }); }
  catch (e) { throw new Error(`The key is valid but a test message failed (${String(e.message).replace(k.key || '\0', '[key]')}). Often this means no credit or a free-tier limit.`); }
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
