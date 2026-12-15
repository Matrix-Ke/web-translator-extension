import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-extension-hosts',
      apply: 'build',
      writeBundle({ dir }) {
        const local = resolve(root, 'manifest.local.json');
        if (!existsSync(local)) return;
        const extra = JSON.parse(readFileSync(local, 'utf8')).optional_host_permissions;
        if (!Array.isArray(extra) || extra.some(host => typeof host !== 'string' || !/^https?:\/\/[a-z0-9.-]+\/\*$/i.test(host))) {
          throw new Error('manifest.local.json must specify an array of exact HTTP(S) host patterns.');
        }
        const path = resolve(dir ?? 'dist', 'manifest.json');
        const manifest = JSON.parse(readFileSync(path, 'utf8'));
        manifest.optional_host_permissions = [...new Set([...manifest.optional_host_permissions, ...extra])];
        writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
      },
    },
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(root, 'src/popup/index.html'),
        options: resolve(root, 'src/options/index.html'),
        serviceWorker: resolve(root, 'src/background/service-worker.ts'),
        contentScript: resolve(root, 'src/content/content-script.ts'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
