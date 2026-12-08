/**
 * Host half of the video book reader bundle.
 *
 * The reading surface lives in the Client half. The one thing the Client cannot
 * do by itself is show the course screenshots: they live on an external https
 * origin that the browser sandbox does not let the page load directly. This half
 * proxies exactly those images through the Harness web server, so the page asks
 * its own origin (`/videobook-assets?u=…`) and the Host fetches the bytes once,
 * keeps them in a byte-bounded memory cache, and answers from there.
 *
 * Only URLs under the course site are accepted, so the route cannot be turned
 * into a general-purpose fetch proxy.
 */

const ASSET_PREFIX = '/videobook-assets';
const ALLOWED = /^https:\/\/linbol\.top\/videobook\//;
const MAX_BYTES = 96 * 1024 * 1024;
const MAX_ENTRIES = 900;

/** url -> { type, bytes } in least-recently-used order. */
const cache = new Map();
let cachedBytes = 0;

function remember(url, entry) {
  if (cache.has(url)) {
    cachedBytes -= cache.get(url).bytes.byteLength;
    cache.delete(url);
  }
  cache.set(url, entry);
  cachedBytes += entry.bytes.byteLength;
  while (cachedBytes > MAX_BYTES || cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    const dropped = cache.get(oldest.value);
    cachedBytes -= dropped.bytes.byteLength;
    cache.delete(oldest.value);
  }
}

async function loadImage(url) {
  const hit = cache.get(url);
  if (hit) {
    // refresh LRU position
    cache.delete(url);
    cache.set(url, hit);
    return hit;
  }
  const response = await fetch(url, {
    headers: {
      'user-agent': 'dsh-videobook-reader/1.1',
      accept: 'image/*',
    },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error('upstream HTTP ' + response.status);
  const type = response.headers.get('content-type') || 'image/png';
  if (type.indexOf('image/') !== 0) throw new Error('upstream is not an image');
  const bytes = Buffer.from(await response.arrayBuffer());
  const entry = { type: type, bytes: bytes };
  remember(url, entry);
  return entry;
}

export function apply(ctx) {
  const web = ctx.get('webServer');
  if (!web || typeof web.register !== 'function') {
    console.error('[videobook-reader] webServer is unavailable; screenshots stay unproxied');
    return;
  }

  ctx.effect(() => {
    let dispose = null;
    try {
      dispose = web.register({
        kind: 'prefix',
        path: ASSET_PREFIX,
        resource: async request => {
          const requestUrl = new URL(request.url);
          if (requestUrl.pathname !== ASSET_PREFIX) {
            return new Response('not found', { status: 404 });
          }
          const target = requestUrl.searchParams.get('u') || '';
          if (!ALLOWED.test(target)) {
            return new Response('forbidden', { status: 403 });
          }
          try {
            const entry = await loadImage(target);
            return new Response(entry.bytes, {
              status: 200,
              headers: {
                'content-type': entry.type,
                'cache-control': 'public, max-age=86400',
                'access-control-allow-origin': '*',
              },
            });
          } catch (error) {
            return new Response('upstream failed: ' + String((error && error.message) || error), {
              status: 502,
              headers: { 'content-type': 'text/plain; charset=utf-8' },
            });
          }
        },
      });
      console.log('[videobook-reader] screenshot proxy registered at ' + ASSET_PREFIX);
    } catch (error) {
      // The reader works without the proxy: the Client falls back to the
      // original image URLs.
      console.error('[videobook-reader] screenshot proxy registration failed', error);
    }
    return () => { if (typeof dispose === 'function') dispose(); };
  });
}
