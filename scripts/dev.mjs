import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron';
import { buildMain } from './build.mjs';

const server = await createServer({ server: { port: 5273, strictPort: true } });
await server.listen();
const url = server.resolvedUrls.local[0];
console.log('renderer →', url);

await buildMain();

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, ELECTRON_ENABLE_LOGGING: '1' },
});

child.on('close', async () => {
  await server.close();
  process.exit(0);
});
