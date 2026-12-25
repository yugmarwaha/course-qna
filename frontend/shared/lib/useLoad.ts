import { useCallback, useEffect, useRef, useState } from 'react';
import { messageOf } from './utils';

/** Load the data of a page. `reload` keeps the old data on the page until the new data arrives. */
export function useLoad<T>(request: () => Promise<T>, key: unknown) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(request);
  latest.current = request;
  const number = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++number.current;
    try {
      const next = await latest.current();
      if (mine !== number.current) return; // a newer request replaced this one
      setData(next);
      setError('');
    } catch (err) {
      if (mine === number.current) setError(messageOf(err, 'This page did not load.'));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, key]);

  return { data, error, reload, setData };
}
