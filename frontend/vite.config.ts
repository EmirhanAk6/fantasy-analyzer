import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Geliştirme: `npm run dev` (http://localhost:5173), /api istekleri FastAPI'ye (8000) yönlendirilir.
// Derleme çıktısı (dist/) FastAPI tarafından sunulur.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
