import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const alias = {
  '@shared': resolve(import.meta.dirname, 'shared'),
  '@services': resolve(import.meta.dirname, 'electron/services')
}

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'electron/main/index.ts'),
          pdfWorker: resolve(import.meta.dirname, 'electron/main/workers/pdfWorker.ts')
        }
      }
    }
  },
  preload: {
    resolve: { alias },
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        input: { index: resolve(import.meta.dirname, 'electron/preload/index.ts') }
      }
    }
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src'),
    resolve: {
      alias: { ...alias, '@': resolve(import.meta.dirname, 'src') }
    },
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve(import.meta.dirname, 'out/renderer'),
      minify: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/index.html'),
          splash: resolve(import.meta.dirname, 'src/splash.html')
        }
      }
    }
  }
})
