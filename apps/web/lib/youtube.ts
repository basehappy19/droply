export interface YouTubeMatch {
  id: string;
  start?: number;
  isMusic: boolean;
  isShorts: boolean;
}

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const URL_RE = /https?:\/\/[^\s<>()]+/gi;

function parseStartSeconds(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s) || undefined;
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!m) return undefined;
  const total = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return total > 0 ? total : undefined;
}

/** Extract the first valid YouTube video/music/shorts link from a chat message. */
export function extractYouTube(text: string): YouTubeMatch | null {
  URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_RE.exec(text)) !== null) {
    const cleaned = match[0].replace(/[),.;!?]+$/, '');
    let url: URL;
    try {
      url = new URL(cleaned);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let id: string | null = null;
    let isShorts = false;
    const isMusic = host === 'music.youtube.com';

    if (host === 'youtu.be') {
      id = url.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const segs = url.pathname.split('/').filter(Boolean);
      if (segs[0] === 'watch') {
        id = url.searchParams.get('v');
      } else if (segs[0] === 'shorts' || segs[0] === 'embed' || segs[0] === 'live') {
        id = segs[1] ?? null;
        isShorts = segs[0] === 'shorts';
      }
    }

    if (id && ID_RE.test(id)) {
      const start = parseStartSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
      return { id, start, isMusic, isShorts };
    }
  }
  return null;
}

/** True when the entire message is just a single YouTube URL (no extra text). */
export function isYouTubeOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return extractYouTube(trimmed) !== null;
}
