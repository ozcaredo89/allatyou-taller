import { defineConfig } from 'vite'

// La landing estática se sirve en otro dominio, sin acceso a /assets del SPA.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/landing/eurofrenos',
    emptyOutDir: false,
    rollupOptions: {
      input: 'src/eurofrenos/BrandSelector.tsx',
      output: { entryFileNames: 'brands.js', inlineDynamicImports: true },
    },
  },
})
