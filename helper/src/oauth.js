// Sign-in for Google Drive and OneDrive using the authorisation-code flow with PKCE, received on this computer's own localhost.
// Only a refresh token is kept, encrypted with the user's passphrase. The app can reach only its own app folder.
import crypto from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENDPOINTS = {
  google: { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/drive/v3', upload: 'https://www.googleapis.com/upload/drive/v3', scope: 'https://www.googleapis.com/auth/drive.file' },
  microsoft: { auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', api: 'https://graph.microsoft.com/v1.0', scope: 'offline_access Files.ReadWrite.AppFolder User.Read' },
};
if (process.env.SUPRASUTA_OAUTH_MOCK) { // test hook: point both providers at a local stand-in server
  const m = process.env.SUPRASUTA_OAUTH_MOCK;
  Object.assign(ENDPOINTS.google, { auth: m + '/g/auth', token: m + '/g/token', api: m + '/g/drive/v3', upload: m + '/g/upload/drive/v3' });
  Object.assign(ENDPOINTS.microsoft, { auth: m + '/m/auth', token: m + '/m/token', api: m + '/m/v1.0' });
}
// Client IDs come from the environment, a git-ignored local file, or a file written by the release build from GitHub secrets.
export function oauthConfig() {
  let f = {};
  for (const n of ['oauth.local.json', 'oauth.build.json']) { const p = path.join(HERE, n); if (existsSync(p)) { try { f = { ...f, ...JSON.parse(readFileSync(p, 'utf8')) }; } catch {} } }
  return { google: { clientId: process.env.GOOGLE_CLIENT_ID || f.google?.clientId, clientSecret: process.env.GOOGLE_CLIENT_SECRET || f.google?.clientSecret }, microsoft: { clientId: process.env.MS_CLIENT_ID || f.microsoft?.clientId } };
}
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pending = new Map(); // state -> {provider, verifier, redirect, made}
export function startAuth(provider, redirect, extra = {}) {
  const cfg = oauthConfig()[provider]; if (!cfg?.clientId) throw new Error(`${provider === 'google' ? 'Google Drive' : 'OneDrive'} sign-in is not set up in this build yet.`);
  for (const [k, v] of pending) if (Date.now() - v.made > 600000) pending.delete(k);
  const verifier = b64u(crypto.randomBytes(48)), state = b64u(crypto.randomBytes(18)), e = ENDPOINTS[provider];
  pending.set(state, { provider, verifier, redirect, made: Date.now(), ...extra });
  const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: redirect, scope: e.scope, state, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' });
  if (provider === 'google') { q.set('access_type', 'offline'); q.set('prompt', 'consent'); } else q.set('prompt', 'select_account');
  return `${e.auth}?${q}`;
}
async function tokenCall(provider, params) {
  const cfg = oauthConfig()[provider], e = ENDPOINTS[provider];
  const body = new URLSearchParams({ client_id: cfg.clientId, ...params });
  if (provider === 'google' && cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
  if (provider === 'microsoft') body.set('scope', e.scope);
  const r = await fetch(e.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || `Sign-in failed (${r.status})`), { code: j.error });
  return j;
}
export async function finishAuth(state, code) {
  const p = pending.get(state); if (!p) throw new Error('This sign-in link has expired. Start again from the app.');
  pending.delete(state);
  const t = await tokenCall(p.provider, { grant_type: 'authorization_code', code, redirect_uri: p.redirect, code_verifier: p.verifier });
  if (!t.refresh_token) throw new Error('No refresh token was returned. Remove the app at your account permissions page and connect again.');
  return { ...p, refreshToken: t.refresh_token };
}
// Shared by both storages: gives a fresh access token, and reports a rotated refresh token so it can be saved.
export class TokenSource {
  constructor(provider, refreshToken, onRotate) { this.provider = provider; this.rt = refreshToken; this.onRotate = onRotate; this.at = ''; this.exp = 0; }
  async get() {
    if (this.at && Date.now() < this.exp - 60000) return this.at;
    let t; try { t = await tokenCall(this.provider, { grant_type: 'refresh_token', refresh_token: this.rt }); }
    catch (e) { throw new Error(e.code === 'invalid_grant' ? 'Access was withdrawn or has expired. Reconnect this storage from the profile screen.' : e.message); }
    this.at = t.access_token; this.exp = Date.now() + (t.expires_in || 3000) * 1000;
    if (t.refresh_token && t.refresh_token !== this.rt) { this.rt = t.refresh_token; await this.onRotate?.(this.rt); }
    return this.at;
  }
}
