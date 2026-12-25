import { useEffect, useRef } from 'react';

/** Single-key shortcuts. They stay silent while the reader types or a dialog is open. */
export function useShortcuts(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  latest.current = keys;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (document.querySelector('dialog[open]')) return;
      const action = latest.current[e.key.toLowerCase()];
      if (!action) return;
      e.preventDefault();
      action();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** True for ⌘ Return and Ctrl Enter. */
export function isSendKey(e: { key: string; metaKey: boolean; ctrlKey: boolean }) {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey);
}
