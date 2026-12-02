import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [{
    name: 'widget-translations',
    enforce: 'pre',
    transform(source, id) {
      if (!/\/src\/locales\/(es|en)\/translation\.json$/.test(id)) return;
      const { ui, asesor, ocr } = JSON.parse(source);
      return JSON.stringify({ ui: { PublicAIChatbot: ui.PublicAIChatbot }, asesor, ocr });
    },
  }, react()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  publicDir: false,
  build: {
    lib: { entry: 'src/embed/chatbot.tsx', name: 'AllAtYouWidget', formats: ['iife'], fileName: () => 'chatbot.js' },
    outDir: 'dist/embed',
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
