import { useEffect, useRef } from 'react';

/**
 * Run `refresh` every `everyMs` while the tab is visible, and at once when the reader returns to it.
 * `refresh` must handle its own errors.
 */
export function useLive(refresh: () => unknown, everyMs = 15_000, enabled = true) {
  const latest = useRef(refresh);
  latest.current = refresh;

  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      void latest.current();
    };
    // `focus` and `visibilitychange` arrive together, so skip the second one.
    const onReturn = () => {
      if (Date.now() - last > 1000) run();
    };
    const timer = setInterval(run, everyMs);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [everyMs, enabled]);
}
