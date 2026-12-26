import { youtubeEmbed } from '../editor/model.mjs';

interface Player {
  getAvailablePlaybackRates(): number[];
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
}
interface YouTubeAPI {
  Player: new (iframe: HTMLIFrameElement, config: { events: Record<string, (event: { data: number }) => void> }) => Player;
}
const host = window as typeof window & { YT?: YouTubeAPI; onYouTubeIframeAPIReady?: () => void };
let apiPromise: Promise<YouTubeAPI> | undefined;
function loadAPI(): Promise<YouTubeAPI> {
  if (host.YT?.Player) return Promise.resolve(host.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YouTubeAPI>((resolve, reject) => {
    const previous = host.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => reject(new Error('YouTube API timed out')), 15000);
    host.onYouTubeIframeAPIReady = () => {
      try { previous?.(); } finally {
        clearTimeout(timeout);
        if (host.YT?.Player) resolve(host.YT); else reject(new Error('YouTube API unavailable'));
      }
    };
    let script = document.querySelector<HTMLScriptElement>('script[src="https://www.youtube.com/iframe_api"]');
    if (!script) { script = document.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.async = true; document.head.append(script); }
    script.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('YouTube API unavailable')); }, { once: true });
  }).catch(error => { apiPromise = undefined; throw error; });
  return apiPromise;
}
interface State { frame: HTMLIFrameElement; rate: number; player?: Player; ready: boolean; disposed: boolean; }
const players = new Map<HTMLIFrameElement, State>();
function applyRate(state: State) {
  if (!state.ready || !state.player || state.disposed) return;
  try {
    const available = state.player.getAvailablePlaybackRates();
    const rate = available.includes(state.rate) ? state.rate : 1;
    if (state.player.getPlaybackRate() !== rate) state.player.setPlaybackRate(rate);
  } catch { /* Keep the standard player usable if speed control is unavailable. */ }
}
function dispose(state: State) {
  state.disposed = true;
  try { state.player?.destroy(); } catch { /* The iframe may already have been removed by the editor. */ }
  players.delete(state.frame);
}
export function setupProjectYouTube() {
  for (const state of players.values()) if (!state.frame.isConnected) dispose(state);
  document.querySelectorAll<HTMLIFrameElement>('iframe[data-project-youtube]').forEach(frame => {
    const url = youtubeEmbed(frame.dataset.projectYoutube);
    if (!url) return;
    const requested = Number(frame.dataset.youtubePlaybackRate ?? 1);
    const rate = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].includes(requested) ? requested : 1;
    const existing = players.get(frame);
    if (existing) { existing.rate = rate; applyRate(existing); return; }
    // Default-speed embeds retain their ordinary lazy iframe and need no API.
    if (rate === 1) return;
    const state: State = { frame, rate, ready: false, disposed: false };
    players.set(frame, state);
    void loadAPI().then(api => {
      if (state.disposed || !frame.isConnected) return;
      const src = new URL(url);
      src.searchParams.set('enablejsapi', '1'); src.searchParams.set('origin', location.origin);
      frame.src = src.href;
      state.player = new api.Player(frame, { events: {
        onReady: () => { state.ready = true; applyRate(state); },
        onStateChange: event => { if (event.data === 1 || event.data === 5) applyRate(state); },
      } });
    }).catch(() => { players.delete(frame); });
  });
}
document.addEventListener('astro:page-load', setupProjectYouTube);
document.addEventListener('jaja:project-media', setupProjectYouTube);
document.addEventListener('astro:before-swap', () => { for (const state of players.values()) dispose(state); });
setupProjectYouTube();
