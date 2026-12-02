import { build } from 'esbuild';

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  logLevel: 'info',
  sourcemap: true,
  minify: false
};

await build({
  ...shared,
  entryPoints: ['server/index.ts'],
  format: 'esm',
  outfile: 'dist/electron-backend/server.mjs',
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"
  }
});

await build({
  ...shared,
  entryPoints: ['electron/main.ts'],
  format: 'cjs',
  outfile: 'dist/electron/main.cjs',
  external: ['electron']
});
