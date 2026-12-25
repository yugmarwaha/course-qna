import { useState, type FormEvent } from 'react';
import { isSendKey } from '../lib/useShortcuts';
import { messageOf } from '../lib/utils';
import Button from '../ui/Button';
import { GrowingText, Segmented } from '../ui/fields';

export type ReplyKind = 'ANSWER' | 'FOLLOWUP';

export default function Reply({ send }: { send: (kind: ReplyKind, body: string) => Promise<void> }) {
  const [kind, setKind] = useState<ReplyKind>('ANSWER');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await send(kind, body);
      setBody('');
    } catch (err) {
      setError(messageOf(err, 'The reply was not posted. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => isSendKey(e) && void submit()}
      className="mt-2 rounded-lg border border-line-strong transition-colors focus-within:border-ink"
    >
      <GrowingText
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={10000}
        placeholder={kind === 'ANSWER' ? 'Write an answer' : 'Ask a follow-up or add details'}
        aria-label="Your reply"
        className="bare px-4 pt-3.5 text-read"
      />
      {error && (
        <p role="alert" className="px-4 pb-1 text-sm text-bad">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3 p-2.5">
        <Segmented
          label="Kind of reply"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'ANSWER', label: 'Answer' },
            { value: 'FOLLOWUP', label: 'Follow-up' },
          ]}
        />
        <Button type="submit" size="sm" disabled={!body.trim() || busy}>
          Reply
        </Button>
      </div>
    </form>
  );
}
