import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface NavigationItem {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onClick?: () => void;
}

export function NavigationDropdown({ label, icon: Icon, items, open, onOpenChange }: {
  label: string;
  icon: LucideIcon;
  items: NavigationItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const entries = () => root.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]');
  const active = items.some(item => item.active);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open || focusIndex === null) return;
    entries()?.[focusIndex]?.focus();
    setFocusIndex(null);
  }, [open, focusIndex]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, onOpenChange]);

  return <div ref={root} className="relative shrink-0"
    onPointerEnter={event => {
      if (event.pointerType !== 'mouse') return;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => onOpenChange(true), 150);
    }}
    onPointerLeave={() => {
      window.clearTimeout(timer.current);
      if (!root.current?.contains(document.activeElement)) onOpenChange(false);
    }}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
    }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        onOpenChange(false);
        trigger.current?.focus();
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const index = Array.from(entries() ?? []).indexOf(document.activeElement as HTMLAnchorElement);
      const last = items.length - 1;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
        : event.key === 'ArrowDown' ? (index + 1) % items.length : index <= 0 ? last : index - 1;
      onOpenChange(true);
      setFocusIndex(next);
    }}>
    <button type="button" id={`${id}-trigger`} ref={trigger} aria-expanded={open} aria-haspopup="menu" aria-controls={id}
      onClick={event => {
        window.clearTimeout(timer.current);
        if (event.detail === 0) setFocusIndex(0);
        onOpenChange(event.detail === 0 || !open);
      }}
      className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-sm font-medium ${active ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}>
      <Icon size={17} aria-hidden="true" /> {label}
      <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180' : ''} />
    </button>
    <div hidden={!open} className="absolute left-0 top-full z-20 min-w-52 pt-2">
      <div id={id} role="menu" aria-labelledby={`${id}-trigger`} className="rounded-xl border border-slate-700 bg-slate-800 p-1.5 shadow-2xl">
        {items.map(item => <Link key={item.to} to={item.to} role="menuitem" tabIndex={-1}
          aria-current={item.active ? 'page' : undefined}
          onClick={() => { item.onClick?.(); onOpenChange(false); }}
          className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm focus-visible:bg-slate-700 ${item.active ? 'bg-indigo-600 text-white' : 'text-slate-200 hover:bg-slate-700'}`}>
          <item.icon size={17} aria-hidden="true" /> {item.label}
        </Link>)}
      </div>
    </div>
  </div>;
}
