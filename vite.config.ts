import { defineConfig, type Plugin } from 'vite';

/** What `noNumberedGetters` changes in the files of three.js: pattern, replacement, and how often the pattern is there. */
const THREE_CHANGES: Record<string, [RegExp, string, number][]> = {
  'three.tsl.js': [
    [/i < 32(?=; i \+\+ \) \{\s+proto\[ i \] = \{)/g, 'i < 0', 1], // the getters
    [/\b(\w+Matrix)\[ (\d) \]\[ (\d) \] = (\w+\.\w);/g, '$1.element( $2 ).element( $3 ).assign( $4 );', 12], // billboards
    [/\b(bm|\w+Matrix)\[ (\d) \]/g, '$1.element( $2 )', 11], // billboards, batched meshes
  ],
  'three.webgpu.js': [[/\b(\w+Matrix)\[ (\d) \]/g, '$1.element( $2 )', 9]], // sprites, physical materials
  // Another version may use the getters under names that these patterns do not know: look through its shader code for `node[ 0 ]`, then change the number.
  'three.core.js': [[/const REVISION = '187'/g, "const REVISION = '187'", 1]],
};

/**
 * three.js gives its shader nodes getters named 0 … 31, so that `matrix[0]` is a column. They sit on an object that all nodes inherit from, and with
 * such an object in a page WebKit (Safari) keeps every array on a slow path for good: `map` takes 7 times as long, `splice` at the front 36 times;
 * ten electrons with their trails took 15 ms per frame instead of 3 (2026-12-26, three 0.187; 0.188 has them too). So the getters are left out, and
 * where three.js uses one it calls `matrix.element(0)`, which makes the same node. Our shaders have to do that too.
 */
function noNumberedGetters(): Plugin {
  return {
    name: 'no-numbered-getters',
    transform(code, id) {
      const file = /three\/build\/([\w.]+)/.exec(id)?.[1] ?? '';
      if (!(file in THREE_CHANGES)) return null;
      for (const [what, to, times] of THREE_CHANGES[file]!) {
        const found = code.match(what)?.length ?? 0;
        if (found !== times) this.error(`${what} is in ${file} ${found} times, not ${times}: three.js has changed. See noNumberedGetters in vite.config.ts.`);
        code = code.replace(what, to);
      }
      return { code, map: null };
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [noNumberedGetters()],
  // the dev server bundles three.js on its own, before any other plugin sees it
  optimizeDeps: { rolldownOptions: { plugins: [noNumberedGetters()] } },
  build: {
    target: 'es2023',
    sourcemap: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
  },
});
