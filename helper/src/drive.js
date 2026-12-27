// Google Drive (app folder created by this app, drive.file scope) and OneDrive (app folder, Files.ReadWrite.AppFolder).
import { ENDPOINTS, TokenSource } from './oauth.js';
import { typeOf, bodyOf } from './cloud.js';
const FOLDER = 'Suprasuta Job Search';
const enc = (s) => encodeURIComponent(s);
const split = (rel) => { const i = rel.lastIndexOf('/'); return i < 0 ? ['', rel] : [rel.slice(0, i), rel.slice(i + 1)]; };
async function check(r, what) {
  if (r.ok) return r;
  const t = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
  throw new Error(`${what} failed (${r.status}).${r.status === 401 || r.status === 403 ? ' Access was refused or withdrawn. Reconnect this storage.' : ''} ${t}`.trim());
}
export class GoogleDriveStorage {
  constructor({ refreshToken }, onRotate) { this.ts = new TokenSource('google', refreshToken, onRotate); this.ids = new Map(); this.api = ENDPOINTS.google.api; this.up = ENDPOINTS.google.upload; }
  async f(url, init = {}, what = 'Drive') { const t = await this.ts.get(); return fetch(url, { ...init, headers: { authorization: 'Bearer ' + t, ...(init.headers || {}) }, signal: AbortSignal.timeout(30000) }); }
  async find(name, parent, folder) {
    const q = `name='${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and '${parent}' in parents and trashed=false${folder ? " and mimeType='application/vnd.google-apps.folder'" : ''}`;
    const r = await check(await this.f(`${this.api}/files?q=${enc(q)}&fields=files(id,name)&pageSize=10&spaces=drive`), 'Looking up a file');
    return (await r.json()).files?.[0]?.id || null;
  }
  async folder(dir, create) {
    let parent = 'root', so = '';
    for (const seg of [FOLDER, ...dir.split('/').filter(Boolean)]) {
      so += '/' + seg; if (this.ids.has(so)) { parent = this.ids.get(so); continue; }
      let id = await this.find(seg, parent, true);
      if (!id && create) { const r = await check(await this.f(`${this.api}/files?fields=id`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: seg, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }) }), 'Creating a folder'); id = (await r.json()).id; }
      if (!id) return null; this.ids.set(so, id); parent = id;
    }
    return parent;
  }
  async read(rel, def = null, raw = false) {
    const [d, n] = split(rel), fo = await this.folder(d, false); if (!fo) return def;
    const id = await this.find(n, fo, false); if (!id) return def;
    return await bodyOf(await check(await this.f(`${this.api}/files/${id}?alt=media`), 'Reading'), raw);
  }
  async write(rel, data) {
    const [d, n] = split(rel), fo = await this.folder(d, true), id = await this.find(n, fo, false);
    if (id) { await check(await this.f(`${this.up}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'content-type': typeOf(rel) }, body: data }), 'Writing'); return; }
    const b = 'sjt' + Math.random().toString(36).slice(2);
    const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: n, parents: [fo] })}\r\n--${b}\r\nContent-Type: ${typeOf(rel)}\r\n\r\n`), Buffer.from(data), Buffer.from(`\r\n--${b}--`)]);
    await check(await this.f(`${this.up}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` }, body }), 'Writing');
  }
  async append(rel, line) { await this.write(rel, (await this.read(rel, '')) + line); }
  async remove(rel) { const [d, n] = split(rel), fo = await this.folder(d, false); if (!fo) return; const id = await this.find(n, fo, false); if (id) await this.f(`${this.api}/files/${id}`, { method: 'DELETE' }); }
  async list(rel = '') {
    const fo = await this.folder(rel.replace(/\/$/, ''), false); if (!fo) return [];
    const r = await check(await this.f(`${this.api}/files?q=${enc(`'${fo}' in parents and trashed=false`)}&fields=files(name)&pageSize=1000`), 'Listing');
    return (await r.json()).files.map((x) => x.name);
  }
  describe() { return { type: 'gdrive', where: `Google Drive, folder "${FOLDER}"` }; }
}
export class OneDriveStorage {
  constructor({ refreshToken }, onRotate) { this.ts = new TokenSource('microsoft', refreshToken, onRotate); this.api = ENDPOINTS.microsoft.api; }
  url(rel, tail = '') { const p = rel.split('/').filter(Boolean).map(enc).join('/'); return `${this.api}/me/drive/special/approot${p ? ':/' + p + ':' : ''}${tail}`; }
  async f(url, init = {}) { const t = await this.ts.get(); return fetch(url, { ...init, headers: { authorization: 'Bearer ' + t, ...(init.headers || {}) }, signal: AbortSignal.timeout(30000) }); }
  async read(rel, def = null, raw = false) { const r = await this.f(this.url(rel, '/content')); if (r.status === 404) return def; return await bodyOf(await check(r, 'Reading'), raw); }
  async write(rel, data) {
    const put = () => this.f(this.url(rel, '/content'), { method: 'PUT', headers: { 'content-type': typeOf(rel) }, body: data });
    let r = await put();
    if (r.status === 404) { // the app folder does not exist until it is first asked for; asking creates it
      await check(await this.f(`${this.api}/me/drive/special/approot`), 'Creating the app folder');
      r = await put();
    }
    await check(r, 'Writing');
  }
  async append(rel, line) { await this.write(rel, (await this.read(rel, '')) + line); }
  async remove(rel) { await this.f(this.url(rel), { method: 'DELETE' }); }
  async list(rel = '') { const r = await this.f(this.url(rel.replace(/\/$/, ''), '/children?$select=name&$top=999')); if (r.status === 404) return []; return (await (await check(r, 'Listing')).json()).value.map((x) => x.name); }
  describe() { return { type: 'onedrive', where: 'OneDrive, folder Apps/Suprasuta Job Search' }; }
}
