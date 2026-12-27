// Storage adapters. Every user file goes through here, so a cloud connector only has to implement read, write and list.
import fs from 'node:fs/promises';
import path from 'node:path';
export class LocalStorage {
  constructor(root) { this.root = path.resolve(root); }
  p(rel) {
    const f = path.resolve(this.root, rel);
    if (f !== this.root && !f.startsWith(this.root + path.sep)) throw new Error('Path outside the storage folder');
    return f;
  }
  async read(rel, def = null, raw = false) { try { return await fs.readFile(this.p(rel), raw ? null : 'utf8'); } catch { return def; } }
  async write(rel, data) { const f = this.p(rel); await fs.mkdir(path.dirname(f), { recursive: true }); const tmp = f + '.tmp-' + process.pid; await fs.writeFile(tmp, data); await fs.rename(tmp, f); } // write then rename, so a crash never leaves half a file
  async append(rel, line) { const f = this.p(rel); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.appendFile(f, line); }
  async list(rel = '') { try { return await fs.readdir(this.p(rel)); } catch { return []; } }
  async remove(rel) { try { await fs.unlink(this.p(rel)); } catch {} }
  describe() { return { type: 'local', where: this.root }; }
}
import { AzureBlobStorage, S3Storage } from './cloud.js';
import { GoogleDriveStorage, OneDriveStorage } from './drive.js';
export function makeStorage(cfg, onRotate) {
  if (cfg.type === 'gdrive') return new GoogleDriveStorage(cfg, onRotate);
  if (cfg.type === 'onedrive') return new OneDriveStorage(cfg, onRotate);
  if (cfg.type === 'local') return new LocalStorage(cfg.root);
  if (cfg.type === 'azure') return new AzureBlobStorage(cfg);
  if (cfg.type === 's3' || cfg.type === 'gcs') return new S3Storage({ ...cfg, kind: cfg.type });
  throw new Error(`The ${cfg.type} connector is not available yet in this version.`);
}
