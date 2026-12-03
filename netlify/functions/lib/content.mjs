// Website content (events, staff, hours, gallery) for Wax, Packs, & Throwbacks.
// Stored in Netlify Blobs on this site. The public can only read it; changes come
// only from the Shoreworks Portal (signed requests, see _portal.mjs).
import { getStore } from '@netlify/blobs';
import { randomBytes } from 'node:crypto';
import seed from './seed.mjs';

export const store = () => getStore({ name: 'wpt-site', consistency: 'strong' });
const KEY = 'content';

export async function load() {
  const saved = await store().get(KEY, { type: 'json' }).catch(() => null);
  return saved || structuredClone({ ...seed, seeded: true });
}
export async function save(c) {
  const out = { events: c.events, staff: c.staff, hours: c.hours, gallery: c.gallery, updated: new Date().toISOString() };
  await store().setJSON(KEY, out);
  return out;
}

export const newId = (p) => p + Date.now().toString(36) + randomBytes(3).toString('hex');

/* ---------- validation ---------- */
export class Bad extends Error {}
const str = (v, max, name, required = false) => {
  const s = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (required && !s) throw new Bad(`${name} is required.`);
  if (s.length > max) throw new Bad(`${name} must be ${max} characters or fewer.`);
  return s;
};
// A photo is either one of the site's own files ("/Jon.jpg") or an uploaded image ("/api/img/<id>").
const photo = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\/api\/img\/[a-z0-9]{6,40}$/.test(s) || /^\/[\w.-]{1,80}\.(jpe?g|png|webp)$/i.test(s)) return s;
  if (/^https:\/\/epurodwmtnwasgjwsdwy\.supabase\.co\/storage\/v1\/object\/public\/wpt-images\/[\w./-]+$/.test(s)) return s; // pre-import only
  throw new Bad('Photo must be an uploaded image.');
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function cleanEvent(e) {
  const iso = String(e.iso || '').trim();
  if (iso && !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Bad('Pick a valid date.');
  let date = str(e.date, 12, 'Date');
  if (iso) { const [, m, d] = iso.split('-').map(Number); date = `${MONTHS[m - 1]} ${d}`; }
  if (!date) throw new Bad('Date is required.');
  const color = String(e.badge_color || '').trim();
  return {
    title: str(e.title, 90, 'Title', true),
    date, iso,
    time: str(e.time, 40, 'Time'),
    description: str(e.description, 500, 'Description'),
    badge: str(e.badge, 40, 'Tag'),
    badge_color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#E8500A',
    active: e.active !== false,
  };
}
export const cleanStaff = (s) => ({ name: str(s.name, 40, 'Name', true), role: str(s.role, 40, 'Role'), photo: photo(s.photo) });
export const cleanCaption = (v) => str(v, 300, 'Caption');
export function cleanHours(list) {
  if (!Array.isArray(list) || list.length !== 7) throw new Bad('Send all seven days.');
  return list.map((r) => ({ day: str(r.day, 12, 'Day', true), hours: str(r.hours, 40, 'Hours', true) }));
}

/* ---------- images ---------- */
export const MAX_IMAGE = 5 * 1024 * 1024;
export function sniff(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
export async function putImage(buf) {
  const type = sniff(buf);
  if (!type) throw new Bad('Use a JPG, PNG or WebP image.');
  if (buf.byteLength > MAX_IMAGE) throw new Bad('Images must be under 5 MB.');
  const id = newId('i');
  await store().set('img/' + id, buf, { metadata: { type } });
  return '/api/img/' + id;
}
export async function dropImage(url) {
  const m = /^\/api\/img\/([a-z0-9]+)$/.exec(url || '');
  if (m) await store().delete('img/' + m[1]).catch(() => {});
}

/* ---------- public view ---------- */
export function publicView(c) {
  // Hide events whose picked date has passed (New York time). Events typed without a date stay until removed.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return {
    events: c.events.filter((e) => e.active && (!e.iso || e.iso >= today))
      .map(({ title, date, time, description, badge, badge_color }) => ({ title, date, time, description, badge, badge_color })),
    staff: c.staff.map(({ name, role, photo }) => ({ name, role, photo })),
    hours: c.hours,
    gallery: c.gallery.slice(0, 12).map(({ caption, photo }) => ({ caption, photo })),
  };
}
