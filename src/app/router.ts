import type { ModeId } from '../modes/mode';

export interface Route {
  mode: ModeId | null;
  scene: string | null;
  /** Encoded shared scene state, if any. */
  state: string | null;
}

const MODE_IDS: ModeId[] = ['vectors', 'matrices', 'tensors', 'relativity', 'quantum', 'strings'];

/** Hash routes: `#/` home, `#/vectors/sandbox`, `#/vectors/sandbox?s=<state>`. */
export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const [path = '', query = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const mode = MODE_IDS.includes(parts[0] as ModeId) ? (parts[0] as ModeId) : null;
  const params = new URLSearchParams(query);
  return { mode, scene: mode ? (parts[1] ?? null) : null, state: params.get('s') };
}

export function routeHash(r: Route): string {
  if (!r.mode) return '#/';
  let h = `#/${r.mode}`;
  if (r.scene) h += `/${r.scene}`;
  if (r.state) h += `?s=${r.state}`;
  return h;
}

/** JSON → deflate-raw → base64url, for share links. */
export async function encodeState(state: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(state));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function decodeState(s: string): Promise<unknown> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}
