import { MP4, WEBM } from './nosleep-media';

/**
 * Fallback for browsers that refuse the Screen Wake Lock API (iOS does so at times): a silent,
 * looping video that is never shown. While a video plays, the display stays on.
 * Same trick as NoSleep.js.
 */
let video: HTMLVideoElement | null = null;

function make(): HTMLVideoElement {
  const v = document.createElement('video');
  v.setAttribute('title', 'Red Dot');
  v.setAttribute('playsinline', '');
  v.muted = true;
  for (const [type, src] of [['webm', WEBM], ['mp4', MP4]] as const) {
    const s = document.createElement('source');
    s.src = src;
    s.type = `video/${type}`;
    v.appendChild(s);
  }
  v.addEventListener('loadedmetadata', () => {
    if (v.duration <= 1) v.setAttribute('loop', '');
    else v.addEventListener('timeupdate', () => { if (v.currentTime > 0.5) v.currentTime = Math.random(); });
  });
  return v;
}

export async function startVideoWake(): Promise<void> {
  video ??= make();
  await video.play();
}

export function stopVideoWake(): void {
  video?.pause();
}
