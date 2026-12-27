// Cloud object storage connectors. Same four calls as the local folder: read, write, append, list (plus remove for the connection test).
// Azure uses a container SAS URL. AWS S3 and Google Cloud Storage (its S3-compatible interface with HMAC keys) use Signature V4, written here with no libraries.
import crypto from 'node:crypto';
const h = (k, d, enc) => crypto.createHmac('sha256', k).update(d).digest(enc);
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p) => p.split('/').map(enc).join('/');
const tag = (xml, name) => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));

export const typeOf = (rel) => ({ docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf' }[rel.split('.').pop()] || 'text/plain; charset=utf-8');
export const bodyOf = async (r, raw) => (raw ? Buffer.from(await r.arrayBuffer()) : r.text());
export function signV4({ method, host, path, query = {}, headers = {}, body = '', region, accessKey, secretKey, service = 's3', date = new Date() }) {
  const amz = date.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = amz.slice(0, 8), payload = sha(body);
  const hd = { host, 'x-amz-content-sha256': payload, 'x-amz-date': amz, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])) };
  const names = Object.keys(hd).sort();
  const cq = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const canon = [method, path, cq, names.map((n) => `${n}:${hd[n]}\n`).join(''), names.join(';'), payload].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', amz, scope, sha(canon)].join('\n');
  const key = h(h(h(h('AWS4' + secretKey, day), region), service), 'aws4_request');
  const signature = h(key, sts, 'hex');
  hd.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  return { headers: hd, signature, canonical: canon };
}

async function must(r, what) {
  if (r.ok) return r;
  const t = (await r.text().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ');
  const hint = r.status === 403 ? ' Access was refused: check the key or token, its permissions and its expiry.' : r.status === 404 ? ' Not found: check the container or bucket name.' : '';
  throw new Error(`${what} failed (${r.status}).${hint} ${t}`.trim());
}

export class AzureBlobStorage {
  constructor({ sasUrl }) {
    const u = new URL(sasUrl);
    if (!u.search.includes('sig=')) throw new Error('That is not a SAS URL. It must contain "sig=". See the Azure guide.');
    this.base = u.origin + u.pathname.replace(/\/$/, ''); this.sas = u.search.slice(1);
    if (!u.pathname.split('/').filter(Boolean).length) throw new Error('Use a container SAS URL: it must end with the container name before the question mark.');
  }
  url(rel, extra = '') { return `${this.base}/${encPath(rel)}?${this.sas}${extra}`; }
  async read(rel, def = null, raw = false) { const r = await fetch(this.url(rel), { signal: AbortSignal.timeout(30000) }); if (r.status === 404) return def; await must(r, 'Reading'); return await bodyOf(r, raw); }
  async write(rel, data) { await must(await fetch(this.url(rel), { method: 'PUT', headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-version': '2021-08-06', 'content-type': typeOf(rel) }, body: data, signal: AbortSignal.timeout(30000) }), 'Writing'); }
  async append(rel, line) { await this.write(rel, (await this.read(rel, '')) + line); }
  async remove(rel) { await fetch(this.url(rel), { method: 'DELETE', headers: { 'x-ms-version': '2021-08-06' } }); }
  async list(rel = '') {
    const prefix = rel && !rel.endsWith('/') ? rel + '/' : rel;
    const r = await must(await fetch(`${this.base}?restype=container&comp=list&delimiter=%2F&prefix=${enc(prefix)}&${this.sas}`, { headers: { 'x-ms-version': '2021-08-06' }, signal: AbortSignal.timeout(30000) }), 'Listing');
    const x = await r.text(); return [...new Set([...tag(x, 'Name').map((n) => n.slice(prefix.length).replace(/\/$/, ''))])].filter(Boolean);
  }
  describe() { return { type: 'azure', where: this.base }; }
}

export class S3Storage { // AWS S3, or any S3-compatible store (Google Cloud Storage with HMAC keys)
  constructor({ bucket, region, accessKey, secretKey, endpoint, prefix = '', kind = 's3' }) {
    if (!bucket || !accessKey || !secretKey) throw new Error('Bucket, access key and secret are all needed.');
    this.bucket = bucket; this.region = region || (kind === 'gcs' ? 'auto' : 'us-east-1'); this.ak = accessKey; this.sk = secretKey; this.kind = kind;
    this.prefix = prefix ? prefix.replace(/^\/+|\/+$/g, '') + '/' : '';
    if (endpoint) { const u = new URL(endpoint); this.host = u.host; this.pathStyle = true; this.scheme = u.protocol; }
    else if (kind === 'gcs') { this.host = 'storage.googleapis.com'; this.pathStyle = true; this.scheme = 'https:'; }
    else { this.host = `${bucket}.s3.${this.region}.amazonaws.com`; this.pathStyle = false; this.scheme = 'https:'; }
  }
  async call(method, key, query = {}, body = '', extra = {}) {
    const path = this.pathStyle ? `/${enc(this.bucket)}${key ? '/' + encPath(key) : ''}` : `/${key ? encPath(key) : ''}`;
    const s = signV4({ method, host: this.host, path, query, headers: extra, body, region: this.region, accessKey: this.ak, secretKey: this.sk });
    const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
    return fetch(`${this.scheme}//${this.host}${path}${qs ? '?' + qs : ''}`, { method, headers: s.headers, body: body || undefined, signal: AbortSignal.timeout(30000) });
  }
  async read(rel, def = null, raw = false) { const r = await this.call('GET', this.prefix + rel); if (r.status === 404) return def; await must(r, 'Reading'); return await bodyOf(r, raw); }
  async write(rel, data) { await must(await this.call('PUT', this.prefix + rel, {}, data, { 'content-type': typeOf(rel) }), 'Writing'); }
  async append(rel, line) { await this.write(rel, (await this.read(rel, '')) + line); }
  async remove(rel) { await this.call('DELETE', this.prefix + rel); }
  async list(rel = '') {
    const p = this.prefix + (rel && !rel.endsWith('/') ? rel + '/' : rel);
    const r = await must(await this.call('GET', '', { 'list-type': '2', delimiter: '/', prefix: p }), 'Listing'); const x = await r.text();
    const keys = tag(x, 'Key').map((k) => k.slice(p.length)), dirs = tag(x, 'Prefix').filter((d) => d !== p).map((d) => d.slice(p.length).replace(/\/$/, ''));
    return [...new Set([...keys, ...dirs])].filter(Boolean);
  }
  describe() { return { type: this.kind, where: `${this.bucket}${this.prefix ? '/' + this.prefix : ''}` }; }
}

// Proves the connection works before the profile is saved: write, read back, list, delete.
export async function testStorage(st) {
  const probe = `.connection-test-${Date.now()}.txt`;
  await st.write(probe, 'ok');
  const back = await st.read(probe);
  if (back !== 'ok') throw new Error('Wrote a test file but could not read it back.');
  await st.list('');
  await st.remove?.(probe);
}
