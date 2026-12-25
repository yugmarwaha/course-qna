import { useEffect, useState } from 'react';
import { cn } from '../lib/utils';

interface Message {
  id: number;
  text: string;
  bad: boolean;
}

let show: ((message: Message) => void) | null = null;
let nextId = 0;

/** Tell the reader the result of an action that leaves no other trace on the page. */
export function toast(text: string, kind: 'done' | 'failed' = 'done') {
  show?.({ id: ++nextId, text, bad: kind === 'failed' });
}

export function Toaster() {
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    show = setMessage;
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.bad ? 7000 : 3000);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center">
      {message && (
        <p
          key={message.id}
          className={cn('arrive max-w-md rounded-md px-4 py-2.5 text-base font-medium shadow-lg', message.bad ? 'bg-bad text-paper' : 'bg-ink text-paper')}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
