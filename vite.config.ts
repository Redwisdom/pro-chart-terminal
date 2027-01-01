import worker from './cloudflare-worker/worker.js';

function mountMarketApi(server) {
  server.middlewares.use('/api', async (req, res) => {
    const response = await worker.fetch(new Request('http://localhost/api' + req.url));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
}
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), { name: 'market-api', configureServer: mountMarketApi, configurePreviewServer: mountMarketApi }],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
