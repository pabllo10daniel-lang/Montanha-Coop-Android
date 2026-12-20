import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/Montanha-Coop-Android/' : '/',
  server: { host: '0.0.0.0', port: 5173 },
  build: { target: 'es2020', sourcemap: false }
});