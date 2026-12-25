import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { messageOf } from '../lib/utils';
import Button from './Button';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  children: ReactNode;
}

/** A modal. The native element keeps the focus inside and closes on Escape. */
export function Dialog({ open, onClose, title, wide, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [present, setPresent] = useState(open); // keeps the content during the exit
  const titleId = useId();

  useEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    ref.current?.close();
    const timer = setTimeout(() => setPresent(false), 220);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (open && present && !ref.current?.open) ref.current?.showModal();
  }, [open, present]);

  if (!present) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="sheet"
      style={{ maxWidth: wide ? 640 : 440 }}
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lead font-semibold">
          {title}
        </h2>
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}

interface FormDialogProps extends DialogProps {
  submitLabel: string;
  danger?: boolean;
  disabled?: boolean;
  /** The dialog closes when this resolves. It stays open and shows the error when this rejects. */
  onSubmit: () => Promise<unknown>;
}

/** A modal with one form and one main action. */
export function FormDialog({ submitLabel, danger, disabled, onSubmit, children, ...dialog }: FormDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (dialog.open) setError('');
  }, [dialog.open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit();
      dialog.onClose();
    } catch (err) {
      setError(messageOf(err, 'This did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog {...dialog}>
      <form onSubmit={submit} className="space-y-4">
        {children}
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button look="plain" onClick={dialog.onClose}>
            Cancel
          </Button>
          <Button type="submit" look={danger ? 'danger' : 'primary'} disabled={busy || disabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
