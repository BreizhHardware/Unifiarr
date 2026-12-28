import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'Unifiarr',
  description: 'One web interface for Sonarr, Radarr and Prowlarr',
  base: '/Unifiarr/',
  themeConfig: {
    nav: [{ text: 'GitHub', link: 'https://github.com/BreizhHardware/Unifiarr' }],
    sidebar: [
      { text: 'Installation', link: '/installation' },
      { text: 'Configuration', link: '/configuration' },
      { text: 'Supported versions', link: '/compatibility' },
      { text: 'User guide', link: '/guide/' },
      { text: 'Settings and System', link: '/guide/settings' },
      { text: 'TRaSH Guides profiles', link: '/guide/trash' },
      { text: 'Subtitles', link: '/guide/subtitles' },
      { text: 'Media cleanup', link: '/guide/cleanup' },
      { text: 'Upgrade and backup', link: '/upgrade-and-backup' },
      { text: 'Troubleshooting', link: '/troubleshooting' },
      { text: 'Architecture', link: '/architecture' },
      { text: 'BFF API', link: '/api' },
      { text: 'Development', link: '/development' },
      { text: 'GitHub settings', link: '/github-settings' },
    ],
    search: { provider: 'local' },
  },
});
