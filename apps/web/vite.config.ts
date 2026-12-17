import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // The page reads the committed scan files in ../../snapshots.
  server: { fs: { allow: [path.resolve(import.meta.dirname, '../..')] } },
});
