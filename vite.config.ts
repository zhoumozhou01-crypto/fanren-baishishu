import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const isCapacitorBuild = process.env.BUILD_TARGET === 'capacitor';
const bundleVersion = process.env.VITE_APP_BUNDLE_VERSION || 'local-dev';

export default defineConfig({
  base: isCapacitorBuild ? './' : '/fanren-baishishu/',
  define: {
    'import.meta.env.VITE_APP_BUNDLE_VERSION': JSON.stringify(bundleVersion),
  },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
