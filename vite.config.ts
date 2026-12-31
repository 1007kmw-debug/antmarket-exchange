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
        ws: true,
        configure(proxy) {
          const rewriteOrigin = (outgoing: { setHeader: (k: string, v: string) => void }, incoming: { headers: { origin?: string; host?: string } }) => {
            // Forward same-origin Vite requests as same-origin Worker requests.
            const { origin, host } = incoming.headers
            if (host && origin === 'http://' + host) outgoing.setHeader('origin', workerOrigin)
          }
          proxy.on('proxyReq', rewriteOrigin)
          proxy.on('proxyReqWs', rewriteOrigin)
        }
      }
    }
  }
})
