import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../lib/utils';

interface MenuProps {
  label: string;
  trigger: ReactNode;
  triggerClass?: string;
  align?: 'left' | 'right';
  width?: number;
  children: (close: () => void) => ReactNode;
}

/** A button that opens a panel. Escape or a click outside closes it. The arrow keys move the focus. */
export function Menu({ label, trigger, triggerClass, align = 'left', width = 240, children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[data-panel] button') ?? [])];
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[at === -1 ? (step === 1 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
    }
  }

  return (
    <div ref={root} className="relative min-w-0" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={triggerClass}
      >
        {trigger}
      </button>
      {open && (
        <div
          data-panel
          className={cn(
            'popover absolute top-full z-40 mt-1.5 max-h-[70vh] max-w-[calc(100vw-1.5rem)] overflow-y-auto p-1.5',
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
          )}
          style={{ width }}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  onSelect,
  selected,
  danger,
  children,
}: {
  onSelect: () => void;
  selected?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-base hover:bg-ink/[0.07] focus-visible:bg-ink/[0.07] focus-visible:outline-none',
        danger && 'text-bad'
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {selected && <Check size={16} className="shrink-0" aria-hidden="true" />}
    </button>
  );
}
