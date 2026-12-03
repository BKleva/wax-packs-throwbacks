// GET /api/img/<id> — serves an image uploaded through the Shoreworks Portal.
import { store } from './lib/content.mjs';

export const config = { path: '/api/img/:id' };

export default async (req, context) => {
  const id = String(context.params?.id || '');
  if (!/^[a-z0-9]{6,40}$/.test(id)) return new Response('Not found', { status: 404 });
  const r = await store().getWithMetadata('img/' + id, { type: 'arrayBuffer' }).catch(() => null);
  if (!r || !r.data) return new Response('Not found', { status: 404 });
  return new Response(r.data, {
    headers: {
      'content-type': r.metadata?.type || 'image/jpeg',
      'cache-control': 'public, max-age=31536000, immutable', // ids are never reused
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
};
