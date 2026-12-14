export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: string[];
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'] as const;

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'ใบหน้า',
    icon: '😀',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂',
      '🙂', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘',
      '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭',
      '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏',
      '😒', '🙄', '😬', '😮‍💨', '😌', '😔', '😪', '😴',
      '😷', '🤒', '🤕', '🤢', '🤮', '🥵', '🥶', '🥴',
      '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕',
      '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '😦',
      '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣',
      '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠',
    ],
  },
  {
    id: 'gestures',
    label: 'ท่าทาง',
    icon: '👋',
    emojis: [
      '👋', '🤚', '🖐️', '✋', '👌', '🤌', '🤏', '✌️',
      '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇',
      '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏',
      '🙌', '🫶', '👐', '🤲', '🤝', '🙏', '✍️', '💪',
      '🫡', '👀', '🧠', '🫂', '🎉', '🎊', '✨', '💫',
    ],
  },
  {
    id: 'hearts',
    label: 'สัญลักษณ์',
    icon: '❤️',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍',
      '🤎', '💔', '❤️‍🔥', '💕', '💞', '💓', '💗', '💖',
      '💘', '💝', '⭐', '🌟', '🔥', '💥', '⚡', '💯',
      '✅', '❌', '⚠️', '❓', '❗', '💬', '💭', '🔔',
      '📌', '📍', '🔒', '🔓', '🔗', '📎', '🏷️', '🚩',
    ],
  },
  {
    id: 'work',
    label: 'งานและไอที',
    icon: '💻',
    emojis: [
      '💻', '🖥️', '📱', '⌨️', '🖱️', '💾', '💿', '📂',
      '📁', '📄', '📝', '📊', '📈', '📉', '📅', '⏰',
      '⏳', '🔍', '🔎', '🛠️', '⚙️', '🔧', '🔨', '🧪',
      '🧬', '🚀', '🛸', '🎯', '🏆', '🥇', '💡', '🔋',
      '🔌', '📡', '🌐', '☁️', '📦', '📮', '✉️', '🧾',
    ],
  },
  {
    id: 'fun',
    label: 'อาหารและสัตว์',
    icon: '☕',
    emojis: [
      '☕', '🧋', '🍵', '🍺', '🍻', '🥂', '🍕', '🍔',
      '🍟', '🍜', '🍣', '🍩', '🍪', '🎂', '🍰', '🍫',
      '🍎', '🍓', '🍉', '🍌', '🐶', '🐱', '🐭', '🐹',
      '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸',
      '🐵', '🐔', '🐧', '🦄', '🐝', '🦋', '🌸', '🌈',
    ],
  },
];

const RECENT_KEY = 'dr:recent-emoji';
const MAX_RECENT = 16;

export function getRecentEmojis(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function pushRecentEmoji(emoji: string): string[] {
  const next = [emoji, ...getRecentEmojis().filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

/** True when the string consists exclusively of 1–3 emojis (and optional whitespace). */
export function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 32) return false;
  const noSpace = trimmed.replace(/\s+/g, '');
  if (!noSpace) return false;
  // Match emoji sequences (including ZWJ, variation selectors, skin tones).
  const emojiSeq = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)+$/u;
  if (!emojiSeq.test(noSpace)) return false;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segs = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(noSpace));
    return segs.length >= 1 && segs.length <= 3;
  }
  return noSpace.length <= 12;
}
