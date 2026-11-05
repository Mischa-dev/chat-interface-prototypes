import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// allowedHosts: reachable from phones over LAN / Tailscale (MagicDNS names included)
export default defineConfig({
  plugins: [sveltekit()],
  server: { port: 5180, host: true, allowedHosts: true },
  preview: { port: 4180, host: true, allowedHosts: true }
});
