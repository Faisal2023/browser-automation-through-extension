import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'UNRLD AURA',
    description: 'Tell AURA what you need and it operates your browser.',
    permissions: ['sidePanel', 'storage', 'tabs', 'scripting'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'Open UNRLD AURA' },
    minimum_chrome_version: '116',
  },
});
