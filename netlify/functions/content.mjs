// GET  /api/content            public, read-only website content
// POST /api/content            Shoreworks Portal only: JSON { action, ... }
// POST /api/content?upload=1   Shoreworks Portal only: multipart image upload (field "file", optional "caption", "to")
import { verifyPortal } from './lib/portal.mjs';
import {
  load, save, newId, Bad, cleanEvent, cleanStaff, cleanCaption, cleanHours, putImage, dropImage, publicView, MAX_IMAGE,
} from './lib/content.mjs';

export const config = { path: '/api/content' };

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
});

function findIdx(list, id) {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) throw new Bad('That item no longer exists. Refresh and try again.');
  return i;
}

async function act(c, b, who) {
  switch (b.action) {
    case 'get': return { content: c };

    case 'saveEvent': {
      const e = cleanEvent(b.event || {});
      if (b.event?.id) c.events[findIdx(c.events, b.event.id)] = { id: b.event.id, ...e };
      else c.events.push({ id: newId('e'), ...e });
      break;
    }
    case 'deleteEvent': c.events.splice(findIdx(c.events, b.id), 1); break;

    case 'saveStaff': {
      const s = cleanStaff(b.staff || {});
      if (b.staff?.id) {
        const i = findIdx(c.staff, b.staff.id);
        if (c.staff[i].photo !== s.photo) await dropImage(c.staff[i].photo);
        c.staff[i] = { id: b.staff.id, ...s };
      } else c.staff.push({ id: newId('s'), ...s });
      break;
    }
    case 'deleteStaff': {
      const i = findIdx(c.staff, b.id);
      await dropImage(c.staff[i].photo);
      c.staff.splice(i, 1);
      break;
    }

    case 'savePhoto': c.gallery[findIdx(c.gallery, b.id)].caption = cleanCaption(b.caption); break;
    case 'deletePhoto': {
      const i = findIdx(c.gallery, b.id);
      await dropImage(c.gallery[i].photo);
      c.gallery.splice(i, 1);
      break;
    }

    case 'reorder': {
      const list = { events: c.events, staff: c.staff, gallery: c.gallery }[b.list];
      if (!list || !Array.isArray(b.ids) || b.ids.length !== list.length) throw new Bad('Refresh and try again.');
      const byId = new Map(list.map((x) => [x.id, x]));
      const next = b.ids.map((id) => byId.get(id));
      if (next.some((x) => !x) || new Set(b.ids).size !== list.length) throw new Bad('Refresh and try again.');
      list.splice(0, list.length, ...next);
      break;
    }

    case 'saveHours': c.hours = cleanHours(b.hours); break;

    // One-time move of gallery photos off Supabase into this site's storage. Owners only.
    case 'importPhotos': {
      if (who.role !== 'owner') throw new Bad('Only a Shoreworks owner can run the import.');
      let moved = 0;
      for (const g of c.gallery) {
        if (!/^https:\/\//.test(g.photo)) continue;
        const r = await fetch(g.photo, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Bad(`Couldn’t copy a photo (${r.status}).`);
        g.photo = await putImage(await r.arrayBuffer());
        moved++;
      }
      const saved = await save(c);
      return { content: saved, moved };
    }

    default: throw new Bad('Unknown action.');
  }
  return { content: await save(c) };
}

export default async (req) => {
  try {
    if (req.method === 'GET') {
      return json(publicView(await load()), 200, { 'cache-control': 'public, max-age=30' });
    }
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

    const who = await verifyPortal(req);
    if (!who) return json({ error: 'Unauthorized' }, 401);

    const url = new URL(req.url);
    const c = await load();

    if (url.searchParams.get('upload')) {
      if (Number(req.headers.get('content-length') || 0) > MAX_IMAGE + 64 * 1024) throw new Bad('Images must be under 5 MB.');
      let form;
      try { form = await req.formData(); } catch { throw new Bad('Expected an image upload.'); }
      const file = form.get('file');
      if (!file || typeof file === 'string') throw new Bad('No image was sent.');
      const src = await putImage(await file.arrayBuffer());
      if (form.get('to') === 'gallery') {
        c.gallery.unshift({ id: newId('g'), caption: cleanCaption(form.get('caption')), photo: src, created: new Date().toISOString() });
        return json({ content: await save(c), photo: src });
      }
      return json({ photo: src }); // staff photo: attached on the next saveStaff
    }

    let body;
    try { body = JSON.parse(await req.text()); } catch { throw new Bad('Bad request.'); }
    if (!body || typeof body !== 'object') throw new Bad('Bad request.');
    return json(await act(c, body, who));
  } catch (err) {
    if (err instanceof Bad) return json({ error: err.message }, 400);
    console.error('content error', err?.stack || err);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
};
