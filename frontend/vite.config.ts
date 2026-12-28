import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// El HTML en public no carga el preámbulo de React Refresh.
export default defineConfig({
  plugins: [react({ exclude: /src\/eurofrenos\// })],
  resolve: {
    alias: { '/landing/eurofrenos/brands.js': '/src/eurofrenos/BrandSelector.tsx' },
  },
})
