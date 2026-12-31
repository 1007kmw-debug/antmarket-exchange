import { defineConfig } from 'vite'
import tailwind from '@tailwindcss/vite'

const workerOrigin = 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [tailwind()],
  server: {
    proxy: {
      '/api': {
        target: workerOrigin,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, incoming) => {
            // Forward same-origin Vite requests as same-origin Worker requests.
            const { origin, host } = incoming.headers
            if (host && origin === 'http://' + host) outgoing.setHeader('origin', workerOrigin)
          })
        }
      }
    }
  }
})
