import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, relative, sep } from 'node:path'

// base: './' — сборка работает и в корне домена, и в подпапке /repo/ на GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'familyquest-offline',
      apply: 'build',
      writeBundle(options) {
        const dir = resolve(options.dir ?? 'dist')
        const files = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile() && f.name !== 'sw.js')
          .map((f) => relative(dir, resolve(f.parentPath, f.name)).split(sep).join('/'))
          .sort()
        const hash = createHash('sha256')
        const source = readFileSync('public/sw.js', 'utf8')
        hash.update(source)
        for (const path of files) hash.update(path).update(readFileSync(resolve(dir, path)))
        writeFileSync(
          resolve(dir, 'sw.js'),
          source
            .replace('__VERSION__', hash.digest('hex').slice(0, 16))
            .replace('/*FILES*/', JSON.stringify(files).slice(1, -1)),
        )
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          'three-core': [fileURLToPath(new URL('./node_modules/three/build/three.core.js', import.meta.url))],
          query: ['@tanstack/react-query'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})
