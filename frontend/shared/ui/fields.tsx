import {
  forwardRef,
  useLayoutEffect,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/utils';

/** A label above a control, with an optional hint below it. */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink-2">{label}</span>
      {children}
      {error ? (
        <span className="mt-1.5 block text-sm text-bad">{error}</span>
      ) : (
        hint && <span className="mt-1.5 block text-sm text-ink-3">{hint}</span>
      )}
    </label>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref
) {
  return <input ref={ref} className={cn('field', className)} {...props} />;
});

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('field', className)} {...props} />;
}

/** A text area that grows with its text. */
export function GrowingText({ className, value, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight === 0) return; // not visible yet, for example in a dialog that opens
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [value]);
  return <textarea ref={ref} value={value} className={cn('resize-none overflow-hidden', className)} {...props} />;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200',
        checked ? 'bg-ok' : 'bg-line-strong'
      )}
    >
      <span
        className={cn(
          'absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-paper shadow transition-transform duration-200 ease-out',
          checked && 'translate-x-5'
        )}
      />
    </button>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
}

/** One choice out of a few. The thumb slides to the new choice. */
export function Segmented<T extends string>({ label, value, onChange, options }: SegmentedProps<T>) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      role="group"
      aria-label={label}
      className="relative grid rounded-md bg-ink/[0.07] p-0.5"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0.5 left-0.5 rounded bg-paper shadow-sm transition-transform dark:bg-ink/20 duration-200 ease-out"
        style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'relative h-7 truncate rounded px-2.5 text-sm font-medium transition-colors',
            o.value === value ? 'text-ink' : 'text-ink-2 hover:text-ink'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A choice that can be on or off, such as a topic of a question. */
export function Chip({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        'press h-8 rounded-md border px-3 text-sm font-medium',
        on ? 'border-ink bg-ink text-paper' : 'border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink'
      )}
    >
      {children}
    </button>
  );
}
