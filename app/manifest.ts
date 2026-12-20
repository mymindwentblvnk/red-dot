import type { MetadataRoute } from 'next';

/** Web app manifest: lets Android add the game to the home screen as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Red Dot',
    short_name: 'Red Dot',
    description: 'Halte den Punkt. So lange du kannst.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0b0b0c',
    theme_color: '#0b0b0c',
    lang: 'de',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
