// Keys are encrypted with AES-256-GCM. The encryption key comes from the user's passphrase (scrypt). Nothing leaves this computer.
import crypto from 'node:crypto';
const b = (x) => Buffer.from(x, 'base64');
export function encrypt(obj, pass) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pass, salt, 32);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
export function decrypt(text, pass) {
  const o = JSON.parse(text);
  const key = crypto.scryptSync(pass, b(o.salt), 32);
  const d = crypto.createDecipheriv('aes-256-gcm', key, b(o.iv));
  d.setAuthTag(b(o.tag));
  return JSON.parse(Buffer.concat([d.update(b(o.data)), d.final()]).toString('utf8'));
}
