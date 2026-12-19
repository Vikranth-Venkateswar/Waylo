import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const appName = (env.VITE_APP_NAME ?? '').trim() || 'Waylo';
  const escaped = appName.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    // Served by the API at https://<api host>/partners/ (same origin as /api/v1).
    base: '/partners/',
    plugins: [react(), tailwindcss(), { name: 'app-name', transformIndexHtml: (html: string) => html.replace(/__APP_NAME__/g, escaped) }],
    build: { outDir: '../api/public/partners', emptyOutDir: true },
    server: { port: 5174, strictPort: true, proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: true } } },
  };
});
