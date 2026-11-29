import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import { rm } from 'node:fs/promises';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
};

export async function buildMain() {
  await esbuild({
    ...common,
    entryPoints: ['electron/main.ts'],
    outfile: 'dist/main/main.cjs',
  });
  await esbuild({
    ...common,
    entryPoints: ['electron/preload.ts'],
    outfile: 'dist/main/preload.cjs',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await rm('dist', { recursive: true, force: true });
  await buildMain();
  await viteBuild();
  console.log('\nBuild complete → dist/');
}
