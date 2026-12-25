import { Input } from '@shared/ui/fields';

export default function Filter({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  return (
    <Input
      type="search"
      placeholder={label}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="mb-5 max-w-xs"
    />
  );
}

/** True when one of the texts contains the words that the admin typed. */
export function matches(typed: string, ...texts: (string | null)[]) {
  const wanted = typed.trim().toLowerCase();
  return texts.some((t) => t?.toLowerCase().includes(wanted)) || wanted === '';
}
