'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, Segmented, useToast } from '@/components/ui';
import { EMOJI_CATEGORIES, getRecentEmojis, pushRecentEmoji } from '@/lib/emoji';
import { LANGUAGES } from '@/lib/languages';
import { cx, formatBytes } from '@/lib/util';

const BURN_OPTIONS = [0, 1, 2, 3, 5, 10];
const MAX_VOICE_SEC = 60;

function pickVoiceFormat(): { mime: string; baseMime: string; ext: string } {
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    const candidates = [
      { mime: 'audio/webm;codecs=opus', baseMime: 'audio/webm', ext: 'webm' },
      { mime: 'audio/webm', baseMime: 'audio/webm', ext: 'webm' },
      { mime: 'audio/mp4', baseMime: 'audio/mp4', ext: 'm4a' },
      { mime: 'audio/ogg;codecs=opus', baseMime: 'audio/ogg', ext: 'ogg' },
    ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mime)) return c;
    }
  }
  return { mime: '', baseMime: 'audio/webm', ext: 'webm' };
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function LangSelect({ value, onChange, onOpen }: { value: string; onChange: (v: string) => void; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = LANGUAGES.find((l) => l.id === value) ?? LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1 sm:w-44 sm:flex-none">
      <button
        type="button"
        aria-label="ภาษาโปรแกรม"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => {
            if (!o) onOpen?.();
            return !o;
          });
        }}
        className="flex h-full w-full cursor-pointer items-center justify-between gap-2 rounded-[14px] border border-hairline bg-fill px-3.5 text-[13.5px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition hover:brightness-110 active:scale-[0.98]"
      >
        <span className="truncate">{current.label}</span>
        <Icon name="chevron" className={cx('size-4 shrink-0 text-muted transition-transform duration-200', open ? '-rotate-90' : 'rotate-90')} strokeWidth={2.2} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="เลือกภาษาโปรแกรม"
          className="sheet-surface absolute bottom-full left-0 z-30 mb-2 max-h-72 w-52 animate-pop overflow-y-auto rounded-[20px] p-1.5"
        >
          {LANGUAGES.map((l) => {
            const active = l.id === value;
            return (
              <button
                key={l.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(l.id);
                  setOpen(false);
                }}
                className={cx(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-left text-[13.5px] transition-colors',
                  active ? 'bg-ios-blue/20 font-semibold text-ios-blue dark:bg-white/15 dark:text-white' : 'text-[var(--fg)] hover:bg-fill',
                )}
              >
                <span className="truncate">{l.label}</span>
                {active && <Icon name="check" className="size-4 shrink-0" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface ComposerHandle {
  insert: (text: string) => void;
  stageFiles: (files: File[]) => void;
}

interface StagedFile {
  id: string;
  file: File;
  previewUrl?: string;
}

export function Composer({
  disabled,
  disabledReason,
  onSend,
  onFiles,
  maxBytes,
  insertRef,
}: {
  disabled?: boolean;
  disabledReason?: string;
  onSend: (kind: 'text' | 'code', body: string, lang: string | undefined, burn: number) => Promise<boolean>;
  onFiles: (files: File[], burn: number) => void;
  maxBytes: number;
  insertRef: React.RefObject<ComposerHandle | null>;
}) {
  const toast = useToast();
  const [kind, setKind] = useState<'text' | 'code'>('text');
  const [lang, setLang] = useState('');
  const [text, setText] = useState('');
  const [burn, setBurn] = useState(0);
  const [burnOpen, setBurnOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiCat, setEmojiCat] = useState(EMOJI_CATEGORIES[0].id);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [recLevel, setRecLevel] = useState(0);
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia('(pointer: coarse)').matches), []);
  useEffect(() => {
    setRecentEmojis(getRecentEmojis());
  }, []);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const stagedRef = useRef<StagedFile[]>([]);
  stagedRef.current = staged;
  const burnRef = useRef(burn);
  burnRef.current = burn;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recActionRef = useRef<'send' | 'cancel'>('cancel');
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recStartRef = useRef(0);
  const meterRef = useRef<{ ctx: AudioContext; raf: number } | null>(null);

  const cleanupRecorder = useCallback(() => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (meterRef.current) {
      cancelAnimationFrame(meterRef.current.raf);
      void meterRef.current.ctx.close().catch(() => {});
      meterRef.current = null;
    }
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    recorderRef.current = null;
    chunksRef.current = [];
    setRecording(false);
    setRecSec(0);
    setRecLevel(0);
  }, []);

  useEffect(() => cleanupRecorder, [cleanupRecorder]);

  const stopRecording = useCallback((action: 'send' | 'cancel') => {
    recActionRef.current = action;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      cleanupRecorder();
    }
  }, [cleanupRecorder]);

  const startRecording = useCallback(async () => {
    if (recording) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('เบราว์เซอร์นี้ไม่รองรับการอัดเสียง (ต้องใช้ HTTPS)', 'error');
      return;
    }
    setEmojiOpen(false);
    setBurnOpen(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const fmt = pickVoiceFormat();
      const rec = fmt.mime ? new MediaRecorder(stream, { mimeType: fmt.mime }) : new MediaRecorder(stream);
      recorderRef.current = rec;
      chunksRef.current = [];
      recActionRef.current = 'send';
      recStartRef.current = Date.now();

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const shouldSend = recActionRef.current === 'send';
        const elapsedMs = Date.now() - recStartRef.current;
        const rawType = (rec.mimeType || fmt.baseMime || 'audio/webm').split(';')[0].trim().toLowerCase();
        const ext = rawType.includes('mp4') ? 'm4a' : rawType.includes('ogg') ? 'ogg' : fmt.ext;
        const blob = new Blob(chunksRef.current, { type: rawType });
        cleanupRecorder();
        if (!shouldSend) return;
        if (elapsedMs < 400 || blob.size < 256) {
          toast('คลิปเสียงสั้นเกินไป ลองอัดใหม่อีกครั้ง', 'info');
          return;
        }
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const file = new File([blob], `voice-${stamp}.${ext}`, { type: rawType });
        onFiles([file], burnRef.current);
        setBurn(0);
      };

      // Live audio level meter (best-effort)
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            setRecLevel(Math.min(1, rms * 4.5));
            if (meterRef.current) meterRef.current.raf = requestAnimationFrame(tick);
          };
          meterRef.current = { ctx, raf: requestAnimationFrame(tick) };
        }
      } catch {
        // ignore visualizer failure
      }

      rec.start(200);
      setRecording(true);
      setRecSec(0);
      recTimerRef.current = setInterval(() => {
        const sec = (Date.now() - recStartRef.current) / 1000;
        setRecSec(sec);
        if (sec >= MAX_VOICE_SEC) stopRecording('send');
      }, 200);
    } catch {
      cleanupRecorder();
      toast('ไม่สามารถเข้าถึงไมโครโฟนได้ กรุณาอนุญาตสิทธิ์ไมโครโฟน', 'error');
    }
  }, [cleanupRecorder, onFiles, recording, stopRecording, toast]);

  useEffect(() => {
    if (!emojiOpen) return;
    const onDown = (e: MouseEvent) => {
      if (emojiWrapRef.current && !emojiWrapRef.current.contains(e.target as Node)) setEmojiOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEmojiOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [emojiOpen]);

  const insertEmoji = useCallback((emoji: string) => {
    setRecentEmojis(pushRecentEmoji(emoji));
    const el = ta.current;
    if (!el) {
      setText((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    setText((prev) => prev.slice(0, start) + emoji + prev.slice(end));
    requestAnimationFrame(() => {
      const pos = start + emoji.length;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }, []);

  useEffect(() => {
    return () => {
      for (const s of stagedRef.current) if (s.previewUrl) URL.revokeObjectURL(s.previewUrl);
    };
  }, []);

  const stageFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    const next: StagedFile[] = files.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    }));
    setStaged((prev) => [...prev, ...next]);
  }, []);

  const removeStaged = useCallback((id: string) => {
    setStaged((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((s) => s.id !== id);
    });
  }, []);

  insertRef.current = {
    insert: (t: string) => {
      setText((prev) => (prev ? `${prev}\n${t}` : t));
      ta.current?.focus();
    },
    stageFiles,
  };

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    if (!text) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, kind === 'code' ? 320 : 180)}px`;
  }, [text, kind]);

  const tooLong = new Blob([text]).size > maxBytes;
  const hasContent = Boolean(text.trim() || staged.length > 0);

  async function send() {
    if (!hasContent || sending || tooLong) return;
    setSending(true);
    const currentBurn = burn;
    let ok = true;

    if (staged.length > 0) {
      const filesToSend = staged.map((s) => s.file);
      for (const s of staged) if (s.previewUrl) URL.revokeObjectURL(s.previewUrl);
      setStaged([]);
      onFiles(filesToSend, currentBurn);
    }

    if (text.trim()) {
      ok = await onSend(kind, text, kind === 'code' ? lang || undefined : undefined, currentBurn);
      if (ok) {
        setText('');
        setEmojiOpen(false);
      }
    }

    if (ok) setBurn(0);
    setSending(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    // Text: Enter sends (Shift+Enter = new line). Code: Ctrl/Cmd+Enter sends.
    if ((kind === 'text' && !e.shiftKey && !coarse) || e.metaKey || e.ctrlKey) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <div className="frost rounded-[26px] p-2">
      {disabled ? (
        <p className="flex items-center justify-center gap-2 px-3 py-3 text-[14px] text-muted">
          <Icon name="broadcast" className="size-4" /> {disabledReason}
        </p>
      ) : (
        <>
          <div className="mb-2 flex items-stretch gap-2 px-1 pt-0.5">
            <Segmented
              value={kind}
              onChange={setKind}
              className="shrink-0"
              options={[
                { value: 'text', label: <><Icon name="text" className="hidden size-3.5 sm:block" />ข้อความ</> },
                { value: 'code', label: <><Icon name="code" className="hidden size-3.5 sm:block" />โค้ด</> },
              ]}
            />
            {kind === 'code' && <LangSelect value={lang} onChange={setLang} onOpen={() => setBurnOpen(false)} />}
            <div className="relative ml-auto flex items-center">
              <button
                onClick={() => {
                  setEmojiOpen(false);
                  setBurnOpen((o) => !o);
                }}
                className={cx('flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-semibold transition active:scale-95', burn ? 'bg-ios-orange text-white' : 'bg-fill text-muted')}
                aria-label="เผาหลังอ่าน"
                title="เผาหลังอ่าน/ดาวน์โหลด"
              >
                <Icon name="flame" className="size-4" />
                {burn ? burn : <span className="hidden sm:inline">เผาหลังอ่าน</span>}
              </button>
              {burnOpen && (
                <div className="elevated absolute bottom-full right-0 z-20 mb-2 w-56 animate-pop rounded-[18px] p-2">
                  <p className="px-2 pb-1.5 pt-1 text-[12px] text-muted">ทำลายข้อความ/ไฟล์ถัดไปเมื่อเปิดครบ</p>
                  <div className="grid grid-cols-3 gap-1">
                    {BURN_OPTIONS.map((n) => (
                      <button
                        key={n}
                        onClick={() => {
                          setBurn(n);
                          setBurnOpen(false);
                        }}
                        className={cx('rounded-[10px] py-2 text-[13px] font-medium', burn === n ? 'bg-ios-orange text-white' : 'bg-fill')}
                      >
                        {n ? `${n} ครั้ง` : 'ปิด'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {staged.length > 0 && (
            <div className="mb-2 flex items-center gap-2 overflow-x-auto px-1 pb-1 pt-0.5">
              {staged.map((s) => (
                <div
                  key={s.id}
                  className={cx(
                    'glass-inset relative shrink-0 animate-pop overflow-hidden',
                    s.previewUrl ? 'size-16 rounded-[14px]' : 'flex max-w-[200px] items-center gap-2 rounded-[14px] py-2 pl-2.5 pr-7',
                  )}
                >
                  {s.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.previewUrl} alt={s.file.name} className="size-full object-cover" />
                  ) : (
                    <>
                      <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-fill text-ios-blue">
                        <Icon name="doc" className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium">{s.file.name}</p>
                        <p className="text-[11px] text-muted">{formatBytes(s.file.size)}</p>
                      </div>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => removeStaged(s.id)}
                    aria-label={`ลบ ${s.file.name}`}
                    className="absolute right-1 top-1 grid size-5 cursor-pointer place-items-center rounded-full bg-black/65 text-white backdrop-blur-md transition hover:bg-black/85 active:scale-90"
                  >
                    <Icon name="close" className="size-3" strokeWidth={2.8} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {recording ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stopRecording('cancel')}
                aria-label="ยกเลิกการอัดเสียง"
                title="ยกเลิก"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-ios-red/15 text-ios-red transition hover:bg-ios-red/25 active:scale-90"
              >
                <Icon name="trash" className="size-5" />
              </button>
              <div className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[22px] border border-ios-red/30 bg-ios-red/10 px-3.5">
                <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-ios-red" />
                <span className="font-mono text-[14px] font-semibold tabular-nums text-ios-red">
                  {fmtSec(recSec)}
                </span>
                <div className="flex flex-1 items-center justify-center gap-[3px] overflow-hidden" aria-hidden>
                  {[0.35, 0.65, 0.9, 0.55, 1, 0.75, 0.45, 0.85, 0.6, 0.95, 0.5, 0.7].map((w, i) => (
                    <span
                      key={i}
                      className="w-[3px] rounded-full bg-ios-red/80 transition-[height] duration-100"
                      style={{ height: `${Math.round(5 + Math.max(0.12, recLevel * w) * 19)}px` }}
                    />
                  ))}
                </div>
                <span className="shrink-0 font-mono text-[11.5px] text-muted tabular-nums">/ {fmtSec(MAX_VOICE_SEC)}</span>
              </div>
              <button
                type="button"
                onClick={() => stopRecording('send')}
                aria-label="ส่งคลิปเสียง"
                title="ส่งคลิปเสียง"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-b from-[#0077ed] to-[#005ec4] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] transition active:scale-90"
              >
                <Icon name="send" className="size-5" strokeWidth={2.6} />
              </button>
            </div>
          ) : (
            <div className="flex items-end gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              aria-label="แนบไฟล์"
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-fill text-ios-blue transition active:scale-90"
            >
              <Icon name="plus" className="size-6" strokeWidth={2.4} />
            </button>
            <div ref={emojiWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setBurnOpen(false);
                  setEmojiOpen((o) => !o);
                }}
                aria-label="อิโมจิ"
                title="อิโมจิ"
                aria-expanded={emojiOpen}
                className={cx(
                  'grid size-11 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-90',
                  emojiOpen ? 'bg-ios-blue text-white' : 'bg-fill text-muted hover:text-[var(--fg)]',
                )}
              >
                <Icon name="smile" className="size-5" strokeWidth={2} />
              </button>
              {emojiOpen && (
                <div className="sheet-surface absolute bottom-full left-0 z-30 mb-2 w-[min(calc(100vw-2.5rem),320px)] animate-pop rounded-[22px] p-2.5">
                  <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
                    {EMOJI_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setEmojiCat(cat.id)}
                        title={cat.label}
                        className={cx(
                          'flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium transition',
                          emojiCat === cat.id ? 'bg-ios-blue/20 text-ios-blue dark:bg-white/15 dark:text-white' : 'text-muted hover:bg-fill',
                        )}
                      >
                        <span className="text-[15px] leading-none">{cat.icon}</span>
                        <span className="hidden sm:inline">{cat.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="max-h-56 overflow-y-auto pr-0.5">
                    {recentEmojis.length > 0 && (
                      <div className="mb-2">
                        <p className="mb-1 px-1 text-[11px] font-medium text-muted">ใช้ล่าสุด</p>
                        <div className="grid grid-cols-8 gap-0.5">
                          {recentEmojis.map((em) => (
                            <button
                              key={`recent-${em}`}
                              type="button"
                              onClick={() => insertEmoji(em)}
                              className="grid size-9 cursor-pointer place-items-center rounded-[10px] text-[20px] transition hover:bg-fill active:scale-90"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {(() => {
                      const activeCat = EMOJI_CATEGORIES.find((c) => c.id === emojiCat) ?? EMOJI_CATEGORIES[0];
                      return (
                        <div>
                          <p className="mb-1 px-1 text-[11px] font-medium text-muted">{activeCat.label}</p>
                          <div className="grid grid-cols-8 gap-0.5">
                            {activeCat.emojis.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => insertEmoji(em)}
                                className="grid size-9 cursor-pointer place-items-center rounded-[10px] text-[20px] transition hover:bg-fill active:scale-90"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length) stageFiles(files);
                e.target.value = '';
              }}
            />
            <textarea
              ref={ta}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder={
                staged.length > 0
                  ? 'เพิ่มข้อความกำกับ หรือกดส่งได้เลย…'
                  : kind === 'code'
                    ? touch
                      ? 'วางโค้ดที่นี่…'
                      : 'วางโค้ด… (Ctrl/⌘ + Enter เพื่อส่ง)'
                    : touch
                      ? 'ข้อความ…'
                      : 'พิมพ์ข้อความ หรือวางรูป/ไฟล์ (Ctrl/⌘+V)…'
              }
              spellCheck={kind === 'text'}
              className={cx(
                'max-h-80 min-h-11 flex-1 resize-none overflow-y-auto rounded-[22px] border border-[var(--hairline)] bg-[var(--surface-2)] px-4 py-[10px] text-[16px] leading-[22px] outline-none ring-ios-blue/50 placeholder:font-sans placeholder:leading-[22px] focus:ring-2',
                kind === 'code' && 'font-mono text-[14px] leading-[22px]',
              )}
            />
            {!hasContent && kind === 'text' ? (
              <button
                type="button"
                onClick={() => void startRecording()}
                aria-label="อัดคลิปเสียงสั้น"
                title="อัดคลิปเสียงสั้น (สูงสุด 1 นาที)"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-fill text-ios-blue transition hover:brightness-110 active:scale-90"
              >
                <Icon name="mic" className="size-5" strokeWidth={2.2} />
              </button>
            ) : (
              <button
                type="button"
                onClick={send}
                disabled={!hasContent || sending || tooLong}
                aria-label="ส่ง"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-b from-[#0077ed] to-[#005ec4] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] transition active:scale-90 disabled:opacity-35"
              >
                <Icon name="send" className="size-5" strokeWidth={2.6} />
              </button>
            )}
          </div>
          )}
          {tooLong && <p className="px-3 pt-1.5 text-[12px] text-ios-red">ข้อความยาวเกิน 64 KB — ส่งเป็นไฟล์แทน</p>}
        </>
      )}
    </div>
  );
}
