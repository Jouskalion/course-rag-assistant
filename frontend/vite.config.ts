import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

function pdfCMaps(): Plugin {
  const directory = new URL('./node_modules/pdfjs-dist/cmaps/', import.meta.url);
  const assetPath = 'assets/pdf-cmaps/';
  const assets = new Map(
    readdirSync(directory)
      .filter(name => name.endsWith('.bcmap') || name === 'LICENSE')
      .map(name => [name, readFileSync(new URL(name, directory))]),
  );

  return {
    name: 'pdf-cmaps',
    configureServer(server) {
      const prefix = server.config.base + assetPath;
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?', 1)[0];
        if (!path?.startsWith(prefix) || (request.method !== 'GET' && request.method !== 'HEAD')) return next();
        const name = path.slice(prefix.length);
        const content = assets.get(name);
        if (!content) {
          response.statusCode = 404;
          return response.end();
        }
        response.setHeader('Content-Type', name === 'LICENSE' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
        response.setHeader('Content-Length', content.length);
        response.end(request.method === 'HEAD' ? undefined : content);
      });
    },
    generateBundle() {
      for (const [name, source] of assets) {
        this.emitFile({ type: 'asset', fileName: assetPath + name, source });
      }
    },
  };
}

export default defineConfig({
  plugins: [vue(), pdfCMaps()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8000' } },
  build: { outDir: 'dist' },
});
