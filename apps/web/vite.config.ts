import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// While Kuteos 2 is being built it is published as a preview at kuteos.com/next/.
// At switch-over, build with KUTEOS_WEB_BASE=/ to serve it from the site root.
export default defineConfig({
  base: process.env.KUTEOS_WEB_BASE || '/next/',
  plugins: [react()],
})
