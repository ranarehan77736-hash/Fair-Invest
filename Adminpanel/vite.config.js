import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const basePath = env.VITE_BASE_PATH || '/admin/'

  return {
    base: basePath,
    preview: {
      host: '0.0.0.0',
      allowedHosts: true,
    },
    plugins: [
      react(),
      {
        name: 'admin-redirect-middleware',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url === '/admin') {
              res.statusCode = 302
              res.setHeader('Location', '/admin/')
              res.end()
              return
            }
            next()
          })
        },
      },
    ],
  }
})

