'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Group, Icon, Row, Sheet, Spinner, useConfirm, useToast } from '@/components/ui';
import { errorText, ApiError } from '@/lib/api';
import { isEmojiOnly, QUICK_REACTIONS } from '@/lib/emoji';
import { langLabel } from '@/lib/languages';
import { linkify } from '@/lib/linkify';
import { getFileUrl } from '@/lib/upload';
import type { Message } from '@/lib/types';
import { copyImage, copyText, cx, formatBytes, formatTime, triggerDownload, tryFormatJson } from '@/lib/util';
import { extractYouTube, isYouTubeOnly, type YouTubeMatch } from '@/lib/youtube';

interface Props {
  msg: Message;
  mine: boolean;
  meId: string;
  canDelete: boolean;
  token: () => string;
  onReveal: (id: string) => Promise<string | null>;
  onReact: (id: string, emoji: string) => void;
  onDelete: (id: string) => void;
  onQr: (text: string) => void;
  onPreview: (p: { url: string; type: string; name: string }) => void;
}

function fileIcon(type: string) {
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/') || type.startsWith('audio/')) return 'play';
  if (/zip|rar|7z|tar|gzip/.test(type)) return 'zip';
  return 'doc';
}

const isPreviewable = (t: string) => /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/|audio\/|application\/pdf$)/.test(t);

function fmtAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const YT_VOL_KEY = 'dr:yt-vol';
const DEFAULT_YT_VOL = 50;

function getSavedYtVol(): number {
  if (typeof window === 'undefined') return DEFAULT_YT_VOL;
  try {
    const raw = localStorage.getItem(YT_VOL_KEY);
    if (raw == null) return DEFAULT_YT_VOL;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : DEFAULT_YT_VOL;
  } catch {
    return DEFAULT_YT_VOL;
  }
}

function YouTubeEmbed({ yt, mine, standalone }: { yt: YouTubeMatch; mine: boolean; standalone?: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [vol, setVol] = useState<number>(() => getSavedYtVol());
  const [muted, setMuted] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const volRef = useRef(vol);
  volRef.current = vol;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const appliedInitRef = useRef(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const src = `https://www.youtube-nocookie.com/embed/${yt.id}?autoplay=1&rel=0&playsinline=1&enablejsapi=1${origin ? `&origin=${encodeURIComponent(origin)}` : ''}${yt.start ? `&start=${yt.start}` : ''}`;

  const postCmd = (func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  };

  useEffect(() => {
    if (!playing) {
      appliedInitRef.current = false;
      return;
    }
    const onMsg = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (typeof e.data !== 'string') return;
      try {
        const d = JSON.parse(e.data) as { event?: string };
        if ((d.event === 'onReady' || d.event === 'infoDelivery') && !appliedInitRef.current) {
          appliedInitRef.current = true;
          postCmd('setVolume', [volRef.current]);
          if (mutedRef.current || volRef.current === 0) postCmd('mute');
        }
      } catch {
        // ignore non-JSON messages
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [playing]);

  function onIframeLoad() {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening', id: yt.id, channel: 'widget' }), '*');
    postCmd('setVolume', [volRef.current]);
    if (mutedRef.current || volRef.current === 0) postCmd('mute');
  }

  function changeVolume(next: number) {
    const v = Math.max(0, Math.min(100, Math.round(next)));
    setVol(v);
    try {
      localStorage.setItem(YT_VOL_KEY, String(v));
    } catch {
      // ignore
    }
    if (v === 0) {
      setMuted(true);
      postCmd('mute');
    } else {
      if (muted) {
        setMuted(false);
        postCmd('unMute');
      }
      postCmd('setVolume', [v]);
    }
  }

  function toggleMute() {
    if (muted || vol === 0) {
      const target = vol > 0 ? vol : DEFAULT_YT_VOL;
      setMuted(false);
      setVol(target);
      postCmd('unMute');
      postCmd('setVolume', [target]);
    } else {
      setMuted(true);
      postCmd('mute');
    }
  }

  return (
    <div className={cx('w-full', !standalone && 'mt-2')}>
      <div className="aspect-video w-full overflow-hidden rounded-[14px] border border-white/15 bg-black shadow-md">
        {playing ? (
          <iframe
            ref={iframeRef}
            src={src}
            title="YouTube player"
            onLoad={onIframeLoad}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="size-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label="เล่นวิดีโอ YouTube"
            className="group relative block size-full cursor-pointer overflow-hidden text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`}
              alt="YouTube thumbnail"
              loading="lazy"
              className="size-full object-cover transition duration-300 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-black/25" />
            <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
              <span className="size-1.5 rounded-full bg-[#ff0033]" />
              {yt.isMusic ? 'YouTube Music' : yt.isShorts ? 'YouTube Shorts' : 'YouTube'}
            </span>
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid size-14 place-items-center rounded-full bg-[#ff0033] text-white shadow-[0_8px_24px_rgba(255,0,51,0.55)] transition duration-200 group-hover:scale-110 group-active:scale-95">
                <Icon name="play" className="ml-0.5 size-6 fill-current" strokeWidth={1.8} />
              </span>
            </span>
          </button>
        )}
      </div>
      {playing && (
        <div className={cx('mt-2 flex items-center gap-2 rounded-full px-2.5 py-1', mine ? 'bg-white/15' : 'bg-fill')}>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted || vol === 0 ? 'เปิดเสียง' : 'ปิดเสียง'}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-90"
          >
            <Icon name={muted || vol === 0 ? 'volumeMute' : 'volume'} className="size-4" />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={muted ? 0 : vol}
            onChange={(e) => changeVolume(Number(e.target.value))}
            aria-label="ระดับเสียง YouTube"
            className={cx('h-1.5 flex-1 cursor-pointer appearance-none rounded-full', mine ? 'bg-white/30 accent-white' : 'bg-black/15 accent-ios-blue dark:bg-white/20')}
          />
          <span className={cx('w-8 text-right font-mono text-[11px] tabular-nums', mine ? 'text-white/85' : 'text-muted')}>
            {muted ? 0 : vol}%
          </span>
        </div>
      )}
    </div>
  );
}

function InlineAudioPlayer({ msg, mine, token }: { msg: Message; mine: boolean; token: () => string }) {
  const toast = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState<string | null>(msg.local?.url ?? null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const isVoiceClip = Boolean(msg.file?.name.startsWith('voice-'));

  async function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    if (!src && msg.file) {
      setLoading(true);
      try {
        const url = await getFileUrl(token(), msg.file.id, true);
        setSrc(url);
        el.src = url;
        await el.play();
      } catch (e) {
        toast(errorText(e instanceof ApiError ? e.code : 'network'), 'error');
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      await el.play();
    } catch {
      toast('ไม่สามารถเล่นไฟล์เสียงนี้ได้', 'error');
    }
  }

  function seek(e: React.ChangeEvent<HTMLInputElement>) {
    const el = audioRef.current;
    if (!el) return;
    const t = Number(e.target.value);
    el.currentTime = t;
    setCurrent(t);
  }

  const hasDuration = Number.isFinite(duration) && duration > 0;
  const pct = hasDuration ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div className="min-w-[230px] max-w-[300px]">
      <audio
        ref={audioRef}
        src={src ?? undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={loading}
          aria-label={playing ? 'หยุดชั่วคราว' : 'เล่นคลิปเสียง'}
          className={cx(
            'grid size-11 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-90',
            mine ? 'bg-white text-ios-blue shadow-sm' : 'bg-ios-blue text-white shadow-sm',
          )}
        >
          {loading ? (
            <Spinner className="size-4" />
          ) : (
            <Icon name={playing ? 'pause' : 'play'} className={cx('size-5', !playing && 'ml-0.5 fill-current')} strokeWidth={2.2} />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {isVoiceClip && <Icon name="mic" className={cx('size-3.5 shrink-0', mine ? 'text-white/80' : 'text-ios-blue')} />}
            <p className="truncate text-[13.5px] font-semibold">
              {isVoiceClip ? 'คลิปเสียง' : msg.file?.name}
            </p>
          </div>
          <div className="relative mt-1.5 flex items-center">
            <div className={cx('h-1.5 w-full overflow-hidden rounded-full', mine ? 'bg-white/25' : 'bg-fill')}>
              <div
                className={cx('h-full rounded-full transition-[width] duration-100', mine ? 'bg-white' : 'bg-ios-blue')}
                style={{ width: `${pct}%` }}
              />
            </div>
            {hasDuration && (
              <input
                type="range"
                min={0}
                max={duration}
                step={0.1}
                value={current}
                onChange={seek}
                aria-label="เลื่อนตำแหน่งเสียง"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
            )}
          </div>
          <div className={cx('mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums', mine ? 'text-white/75' : 'text-muted')}>
            <span>
              {fmtAudioTime(current)}
              {hasDuration ? ` / ${fmtAudioTime(duration)}` : ''}
            </span>
            <span>{msg.file ? formatBytes(msg.file.size) : ''}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  // highlight.js is loaded on demand, the first time a code block appears.
  const [hl, setHl] = useState<{ html: string; lang: string } | null>(null);
  useEffect(() => {
    let live = true;
    import('@/lib/highlight').then((m) => live && setHl(m.highlight(code, lang)));
    return () => {
      live = false;
    };
  }, [code, lang]);
  const used = hl?.lang ?? lang ?? '';
  return (
    <div className="overflow-hidden rounded-[14px] border border-black/10 bg-[#f6f8fa] text-[#1f2328] shadow-inner dark:border-white/12 dark:bg-[#0d1117]/95 dark:text-[#e6edf3]">
      <div className="flex items-center gap-2 border-b border-black/8 bg-black/[0.03] px-3 py-1.5 text-[12px] font-medium text-[#57606a] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#9ba3b0]">
        <Icon name="code" className="size-3.5" />
        {langLabel(used) || used || 'โค้ด'}
      </div>
      <pre className="max-h-[420px] overflow-auto px-3.5 py-2.5 font-mono text-[13px] leading-[1.6]">
        {hl ? <code className="hljs" dangerouslySetInnerHTML={{ __html: hl.html }} /> : <code>{code}</code>}
      </pre>
    </div>
  );
}

function MessageItemImpl({ msg, mine, meId, canDelete, token, onReveal, onReact, onDelete, onQr, onPreview }: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formatted, setFormatted] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [fullSrc, setFullSrc] = useState<string | null>(null);
  const reactWrapRef = useRef<HTMLDivElement>(null);
  const lpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lpFired = useRef(false);
  const lpStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!reactOpen) return;
    const onDown = (e: MouseEvent) => {
      if (reactWrapRef.current && !reactWrapRef.current.contains(e.target as Node)) setReactOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReactOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [reactOpen]);

  const body = msg.body ?? revealed ?? undefined;
  const burned = msg.burn && msg.burn.left <= 0 && revealed == null;
  const fileBurned = msg.file?.status === 'burned';
  const isCleanImage =
    msg.kind === 'file' &&
    !!msg.file &&
    msg.file.type.startsWith('image/') &&
    !msg.burn &&
    !fileBurned &&
    Boolean(msg.file.thumb || msg.local?.url);
  const canCopyImg = !msg.burn && !!msg.file && /^image\/(png|jpeg|webp)$/.test(msg.file.type) && typeof ClipboardItem !== 'undefined';

  const clearLp = () => {
    if (lpTimer.current) {
      clearTimeout(lpTimer.current);
      lpTimer.current = null;
    }
  };
  useEffect(() => clearLp, []);

  // Progressively load crisp full-resolution image for chat preview (non-burn cloud images).
  useEffect(() => {
    if (!isCleanImage || !msg.file || msg.local || fullSrc) return;
    let alive = true;
    const fileId = msg.file.id;
    getFileUrl(token(), fileId, true)
      .then((url) => {
        if (!alive) return;
        const img = new Image();
        img.onload = () => alive && setFullSrc(url);
        img.src = url;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isCleanImage, msg.file, msg.local, fullSrc, token]);

  const imageTouchHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      lpFired.current = false;
      const t = e.touches[0];
      lpStart.current = { x: t.clientX, y: t.clientY };
      clearLp();
      lpTimer.current = setTimeout(() => {
        lpFired.current = true;
        if ('vibrate' in navigator) navigator.vibrate?.(15);
        setMenuOpen(true);
      }, 420);
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (!lpStart.current) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - lpStart.current.x, t.clientY - lpStart.current.y) > 10) clearLp();
    },
    onTouchEnd: clearLp,
    onTouchCancel: clearLp,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      setMenuOpen(true);
    },
  };

  async function copy(text: string) {
    if (await copyText(text)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } else toast('คัดลอกไม่สำเร็จ', 'error');
  }

  async function withUrl(inline: boolean, fn: (url: string) => void | Promise<void>) {
    if (msg.local) return fn(msg.local.url);
    setBusy(true);
    try {
      await fn(await getFileUrl(token(), msg.file!.id, inline));
    } catch (e) {
      toast(errorText(e instanceof ApiError ? e.code : 'network'), 'error');
    } finally {
      setBusy(false);
    }
  }

  const download = async () => {
    if (msg.burn) {
      const ok = await confirm({
        title: 'ไฟล์เผาหลังดาวน์โหลด',
        message: `ไฟล์นี้จะถูกทำลายหลังดาวน์โหลดครบ ${msg.burn.max} ครั้ง (เหลือ ${msg.burn.left} ครั้ง) ต้องการดาวน์โหลดเลยไหม?`,
        confirmLabel: 'ดาวน์โหลด',
        tone: 'orange',
        icon: 'flame',
      });
      if (!ok) return;
    }
    await withUrl(false, (url) => {
      triggerDownload(url, msg.local ? msg.file!.name : undefined);
    });
  };

  const preview = () => withUrl(true, (url) => onPreview({ url, type: msg.file!.type, name: msg.file!.name }));

  const copyImg = () =>
    withUrl(true, async (url) => {
      const blob = await fetch(url).then((r) => r.blob());
      const ok = await copyImage(blob);
      toast(ok ? 'คัดลอกรูปแล้ว' : 'เบราว์เซอร์นี้ไม่รองรับการคัดลอกรูป', ok ? 'success' : 'error');
    });

  async function doReveal() {
    setBusy(true);
    const b = await onReveal(msg.id);
    setBusy(false);
    if (b != null) setRevealed(b);
  }

  const bubble = mine
    ? 'bg-gradient-to-b from-[#2b95ff] to-ios-blue text-white rounded-[22px] rounded-br-[7px] shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_20px_-6px_rgba(10,132,255,0.5)]'
    : 'bg-[var(--bubble)] backdrop-blur-xl border border-[var(--glass-border)] rounded-[22px] rounded-bl-[7px] shadow-[inset_0_1px_0_var(--glass-specular),0_4px_16px_-6px_rgba(0,0,0,0.2)]';
  const linkClass = mine ? 'underline decoration-white/60 underline-offset-2 break-all' : 'text-ios-blue underline underline-offset-2 break-all';
  const actionBtn = cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium transition active:scale-95', mine ? 'bg-white/20 hover:bg-white/30' : 'bg-fill hover:brightness-110');
  const json = body && msg.kind !== 'file' ? tryFormatJson(body) : null;
  const bigEmoji = msg.kind === 'text' && body != null && !formatted && !msg.burn && isEmojiOnly(body);
  const yt = msg.kind === 'text' && body != null && !formatted ? extractYouTube(body) : null;
  const ytOnly = Boolean(yt && body && isYouTubeOnly(body));
  const isInlineAudio = msg.kind === 'file' && !!msg.file && msg.file.type.startsWith('audio/') && !msg.burn && !fileBurned;
  const reactionEntries = msg.reactions ? Object.entries(msg.reactions).filter(([, ids]) => ids.length > 0) : [];

  const reactionsRow = reactionEntries.length > 0 && !msg.local && (
    <div className={cx('mt-1 flex flex-wrap gap-1', mine ? 'justify-end mr-1' : 'justify-start ml-2')}>
      {reactionEntries.map(([emoji, ids]) => {
        const active = ids.includes(meId);
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onReact(msg.id, emoji)}
            className={cx(
              'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[12.5px] transition active:scale-90',
              active
                ? 'border-ios-blue/50 bg-ios-blue/15 font-semibold text-ios-blue dark:text-white'
                : 'border-hairline bg-[var(--surface)] text-[var(--fg)] hover:brightness-110',
            )}
          >
            <span>{emoji}</span>
            <span className="text-[11px] tabular-nums">{ids.length}</span>
          </button>
        );
      })}
    </div>
  );

  if (isCleanImage && msg.file) {
    const imgSrc = msg.local?.url ?? fullSrc ?? msg.file.thumb!;
    return (
      <div className={cx('flex animate-pop flex-col [contain-intrinsic-size:auto_220px] [content-visibility:auto]', mine ? 'items-end' : 'items-start')}>
        {!mine && <span className="mb-1 ml-3 text-[11.5px] font-medium text-muted">{msg.fromName}</span>}
        <button
          type="button"
          {...imageTouchHandlers}
          onClick={() => {
            if (lpFired.current) {
              lpFired.current = false;
              return;
            }
            void preview();
          }}
          disabled={busy}
          aria-label={`ดูรูป ${msg.file.name} (กดค้างเพื่อดูตัวเลือก)`}
          className={cx(
            'group relative max-w-[min(82%,360px)] cursor-pointer select-none overflow-hidden rounded-[22px] border border-[var(--glass-border)] bg-black/15 shadow-[0_10px_28px_-10px_rgba(0,0,0,0.45)] transition active:scale-[0.98] [-webkit-touch-callout:none]',
            mine ? 'rounded-br-[7px]' : 'rounded-bl-[7px]',
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imgSrc} alt={msg.file.name} draggable={false} className="block max-h-[420px] w-full object-contain" />
          {busy && (
            <span className="absolute inset-0 grid place-items-center bg-black/35 backdrop-blur-xs">
              <Spinner className="size-7 text-white" />
            </span>
          )}
        </button>
        {reactionsRow}
        <span className={cx('mt-1 text-[10.5px] text-muted', mine ? 'mr-2' : 'ml-3')}>{formatTime(msg.at)}</span>

        <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={msg.file.name}>
          {!msg.local && (
            <div className="mb-3 flex items-center justify-center gap-2">
              {QUICK_REACTIONS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onReact(msg.id, em);
                    setMenuOpen(false);
                  }}
                  className={cx(
                    'grid size-11 cursor-pointer place-items-center rounded-full text-[22px] transition active:scale-90',
                    msg.reactions?.[em]?.includes(meId) ? 'bg-ios-blue/20 ring-2 ring-ios-blue' : 'bg-fill hover:brightness-110',
                  )}
                >
                  {em}
                </button>
              ))}
            </div>
          )}
          <Group>
            <Row
              icon="eye"
              iconBg="bg-ios-blue"
              title="ดูภาพเต็ม"
              onClick={() => {
                setMenuOpen(false);
                void preview();
              }}
            />
            <Row
              icon="download"
              iconBg="bg-ios-green"
              title="ดาวน์โหลด"
              subtitle={formatBytes(msg.file.size)}
              onClick={() => {
                setMenuOpen(false);
                void download();
              }}
            />
            {canCopyImg && (
              <Row
                icon="copy"
                iconBg="bg-ios-indigo"
                title="คัดลอกรูป"
                onClick={() => {
                  setMenuOpen(false);
                  void copyImg();
                }}
              />
            )}
            {canDelete && (
              <Row
                icon="trash"
                iconBg="bg-ios-red"
                danger
                title="ลบรูปนี้"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(msg.id);
                }}
              />
            )}
          </Group>
        </Sheet>
      </div>
    );
  }

  return (
    <div className={cx('flex animate-pop flex-col [contain-intrinsic-size:auto_96px] [content-visibility:auto]', mine ? 'items-end' : 'items-start')}>
      {!mine && <span className="mb-1 ml-3 text-[11.5px] font-medium text-muted">{msg.fromName}</span>}
      <div className={cx('max-w-[min(88%,640px)] px-3.5 py-2.5 shadow-sm', bubble, msg.kind === 'code' && body && 'w-[min(88%,640px)]', yt && 'w-[min(88%,500px)]')}>
        {/* Burn-after-reading badge */}
        {msg.burn && (
          <div className={cx('mb-1.5 flex items-center gap-1 text-[11.5px] font-semibold', mine ? 'text-white/85' : 'text-ios-orange')}>
            <Icon name="flame" className="size-3.5" />
            เผาหลังอ่าน · เหลือ {msg.burn.left}/{msg.burn.max} ครั้ง
          </div>
        )}

        {/* Hidden burn text */}
        {msg.kind !== 'file' && body == null && (
          burned ? (
            <p className="text-[14px] italic opacity-70">ข้อความนี้ถูกทำลายแล้ว</p>
          ) : (
            <button onClick={doReveal} disabled={busy} className={cx(actionBtn, 'px-3.5 py-2 text-[13.5px]')}>
              {busy ? <Spinner className="size-4" /> : <Icon name="eye" className="size-4" />} แตะเพื่อเปิดอ่าน
            </button>
          )
        )}

        {msg.kind === 'text' && body != null && !formatted && (
          <>
            {!ytOnly && (
              <p className={cx('whitespace-pre-wrap break-words', bigEmoji ? 'text-[38px] leading-[1.2] tracking-wide' : 'text-[15.5px] leading-[1.45]')}>
                {bigEmoji ? body.trim() : linkify(body, linkClass)}
              </p>
            )}
            {yt && <YouTubeEmbed yt={yt} mine={mine} standalone={ytOnly} />}
          </>
        )}
        {(msg.kind === 'code' || formatted) && body != null && <CodeBlock code={formatted ?? body} lang={formatted ? 'json' : msg.lang} />}

        {msg.kind === 'file' && msg.file && (
          isInlineAudio ? (
            <InlineAudioPlayer msg={msg} mine={mine} token={token} />
          ) : (
            <div className="min-w-[220px]">
              {msg.file.thumb && !fileBurned && (
                <button onClick={preview} className="mb-2 block overflow-hidden rounded-[14px]" aria-label={`ดูตัวอย่าง ${msg.file.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={msg.file.thumb} alt="" className="max-h-64 w-full object-cover" />
                </button>
              )}
              {msg.local && msg.file.type.startsWith('image/') && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={msg.local.url} alt="" className="mb-2 max-h-64 w-full rounded-[14px] object-cover" />
              )}
              <div className="flex items-center gap-3">
                <span className={cx('grid size-11 shrink-0 place-items-center rounded-[12px]', mine ? 'bg-white/20' : 'bg-fill')}>
                  <Icon name={fileIcon(msg.file.type)} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cx('truncate text-[14.5px] font-medium', fileBurned && 'line-through opacity-60')}>{msg.file.name}</p>
                  <p className={cx('text-[12px]', mine ? 'text-white/75' : 'text-muted')}>
                    {formatBytes(msg.file.size)}
                    {msg.local && ` · ส่งตรง (P2P) ${msg.local.direction === 'in' ? 'จาก' : 'ถึง'} ${msg.local.peerName}`}
                    {fileBurned && ' · ถูกทำลายแล้ว'}
                  </p>
                </div>
              </div>
            </div>
          )
        )}

        {/* actions */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {msg.kind !== 'file' && body != null && (
            <>
              <button className={actionBtn} onClick={() => copy(formatted ?? body)}>
                <Icon name={copied ? 'check' : 'copy'} className="size-3.5" /> {copied ? 'คัดลอกแล้ว' : msg.kind === 'code' ? 'Copy Code' : 'คัดลอก'}
              </button>
              {body.length <= 1500 && (
                <button className={actionBtn} onClick={() => onQr(body)}>
                  <Icon name="qr" className="size-3.5" /> QR
                </button>
              )}
              {json && (
                <button className={actionBtn} onClick={() => setFormatted(formatted ? null : json)}>
                  <Icon name="wand" className="size-3.5" /> {formatted ? 'ต้นฉบับ' : 'จัดรูปแบบ JSON'}
                </button>
              )}
            </>
          )}
          {msg.kind === 'file' && msg.file && !fileBurned && (
            <>
              <button className={actionBtn} onClick={download} disabled={busy}>
                {busy ? <Spinner className="size-3.5" /> : <Icon name="download" className="size-3.5" />} ดาวน์โหลด
              </button>
              {!msg.burn && !isInlineAudio && isPreviewable(msg.file.type) && (
                <button className={actionBtn} onClick={preview} disabled={busy}>
                  <Icon name={msg.file.type.startsWith('video/') || msg.file.type.startsWith('audio/') ? 'play' : 'eye'} className="size-3.5" /> ดู
                </button>
              )}
              {!msg.burn && /^image\/(png|jpeg|webp)$/.test(msg.file.type) && typeof ClipboardItem !== 'undefined' && (
                <button className={actionBtn} onClick={copyImg} disabled={busy}>
                  <Icon name="copy" className="size-3.5" /> คัดลอกรูป
                </button>
              )}
            </>
          )}
          {!msg.local && (
            <div ref={reactWrapRef} className="relative">
              <button type="button" className={actionBtn} onClick={() => setReactOpen((o) => !o)} aria-label="แสดงความรู้สึก">
                <Icon name="smile" className="size-3.5" />
              </button>
              {reactOpen && (
                <div className={cx('elevated absolute bottom-full z-20 mb-1.5 flex animate-pop items-center gap-0.5 rounded-full p-1', mine ? 'right-0' : 'left-0')}>
                  {QUICK_REACTIONS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        onReact(msg.id, em);
                        setReactOpen(false);
                      }}
                      className={cx(
                        'grid size-8 cursor-pointer place-items-center rounded-full text-[18px] transition hover:bg-fill active:scale-90',
                        msg.reactions?.[em]?.includes(meId) && 'bg-ios-blue/20',
                      )}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {canDelete && (
            <button className={cx(actionBtn, 'ml-auto')} onClick={() => onDelete(msg.id)} aria-label="ลบข้อความ">
              <Icon name="trash" className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      {reactionsRow}
      <span className={cx('mt-1 text-[10.5px] text-muted', mine ? 'mr-2' : 'ml-3')}>{formatTime(msg.at)}</span>
    </div>
  );
}

export const MessageItem = memo(MessageItemImpl);
