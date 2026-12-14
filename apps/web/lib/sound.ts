/**
 * Synthesized Web Audio notification chimes (no external audio files).
 * Works while the room tab is open (both foreground and background) after the first user gesture.
 */

export type SoundKind = 'message' | 'direct' | 'warn';

const STORAGE_KEY = 'dr:sound';
const MIN_GAP_MS = 350;

let ctx: AudioContext | null = null;
let unlockBound = false;
let lastPlayedAt = 0;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  return ctx;
}

/** Attach one-time listeners to unlock Web Audio on the first user interaction. */
export function unlockSound() {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const resume = () => {
    const c = getContext();
    if (!c) return;
    if (c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    if (c.state === 'running') {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      window.removeEventListener('touchstart', resume);
    }
  };
  window.addEventListener('pointerdown', resume, { passive: true });
  window.addEventListener('keydown', resume, { passive: true });
  window.addEventListener('touchstart', resume, { passive: true });
}

export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function scheduleTone(c: AudioContext, freq: number, start: number, duration: number, gainPeak: number, type: OscillatorType = 'sine') {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function renderSound(c: AudioContext, kind: SoundKind) {
  const now = c.currentTime + 0.01;
  if (kind === 'message') {
    // Crisp two-note chime (A5 -> D6)
    scheduleTone(c, 880, now, 0.16, 0.16, 'sine');
    scheduleTone(c, 1174.66, now + 0.085, 0.24, 0.18, 'sine');
  } else if (kind === 'direct') {
    // Three-note rising chime (G5 -> B5 -> D6) for incoming direct file transfer
    scheduleTone(c, 783.99, now, 0.14, 0.16, 'triangle');
    scheduleTone(c, 987.77, now + 0.09, 0.14, 0.16, 'triangle');
    scheduleTone(c, 1174.66, now + 0.18, 0.26, 0.18, 'sine');
  } else {
    // Gentle descending alert (A5 -> F5) for room expiring warning
    scheduleTone(c, 880, now, 0.18, 0.15, 'sine');
    scheduleTone(c, 698.46, now + 0.12, 0.26, 0.15, 'sine');
  }
}

export function playNotificationSound(kind: SoundKind = 'message', force = false) {
  if (!force && !isSoundEnabled()) return;
  const now = Date.now();
  if (!force && now - lastPlayedAt < MIN_GAP_MS) return;
  lastPlayedAt = now;

  try {
    const c = getContext();
    if (!c) return;
    if (c.state === 'suspended') {
      void c.resume().then(() => renderSound(c, kind)).catch(() => {});
    } else {
      renderSound(c, kind);
    }
  } catch {
    // ignore Web Audio errors
  }
}
