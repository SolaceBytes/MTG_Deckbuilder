// Desktop only: hovering a card name shows a large picture of the card next to the pointer.
// One floating layer (<HoverPreviewLayer/> in App) is shared by every <CardName/>.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Card } from '../lib/types';

interface State {
  card: Card | null;
  /** The hovered name's box: the preview sits beside it, never on top of it. */
  left: number;
  right: number;
  mid: number;
}
let state: State = { card: null, left: 0, right: 0, mid: 0 };
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True on devices with a mouse (hover + fine pointer); false on phones and tablets. */
export function canHover(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
}

const hide = () => state.card && set({ ...state, card: null });

/** Pointer handlers that show the floating preview for a card. */
export function hoverProps(card: Card | undefined) {
  if (!card) return {};
  return {
    onMouseEnter: (e: React.MouseEvent) => {
      if (!canHover()) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      set({ card, left: r.left, right: r.right, mid: r.top + r.height / 2 });
    },
    onMouseLeave: hide,
  };
}

/** A card name that previews the card on hover (desktop) and calls onClick when clicked. */
export function CardName({ card, onClick, children, className = '' }: { card: Card; onClick?: () => void; children?: ReactNode; className?: string }) {
  const content = children ?? card.name;
  return onClick ? (
    <button
      className={`link card-name ${className}`}
      {...hoverProps(card)}
      onClick={() => {
        hide();
        onClick();
      }}
    >
      {content}
    </button>
  ) : (
    <span className={`card-name ${className}`} {...hoverProps(card)}>
      {content}
    </span>
  );
}

const W = 250;
const H = Math.round((W * 88) / 63);

export function HoverPreviewLayer() {
  const s = useSyncExternalStore(subscribe, () => state);
  const [, force] = useState(0);
  useEffect(() => {
    // Hide when the page scrolls or changes, so a preview never gets stuck on screen.
    const h = () => hide();
    window.addEventListener('scroll', h, true);
    window.addEventListener('hashchange', h);
    window.addEventListener('blur', h);
    const r = () => force((n) => n + 1);
    window.addEventListener('resize', r);
    return () => {
      window.removeEventListener('scroll', h, true);
      window.removeEventListener('hashchange', h);
      window.removeEventListener('blur', h);
      window.removeEventListener('resize', r);
    };
  }, []);
  if (!s.card) return null;
  const src = s.card.image ?? s.card.faces?.[0]?.image ?? s.card.image_small;
  // Right of the name, or left of it near the right edge; kept inside the window.
  const left = s.right + 16 + W > window.innerWidth ? Math.max(8, s.left - 16 - W) : s.right + 16;
  const top = Math.max(8, Math.min(window.innerHeight - H - 8, s.mid - H / 2));
  return (
    <div className="hover-preview" style={{ left, top, width: W }} aria-hidden="true">
      {src ? <img src={src} alt="" /> : <div className="card-img placeholder">{s.card.name}</div>}
    </div>
  );
}
