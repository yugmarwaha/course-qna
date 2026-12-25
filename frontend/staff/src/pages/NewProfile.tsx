import { useState } from 'react';
import type { ChunkingConfig, Profile } from '@shared/lib/types';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, Input, Segmented, Select } from '@shared/ui/fields';
import { api } from '../api';

type Kind = keyof Profile['chunking'];

const KINDS: { value: Kind; label: string }[] = [
  { value: 'web', label: 'Web pages' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'pdf', label: 'PDF' },
];

const WINDOW: ChunkingConfig = { method: 'sliding_window', chunk_size: 180, chunk_overlap: 30 };
const SEMANTIC: ChunkingConfig = {
  method: 'semantic',
  unit: 'sentence',
  similarity_threshold: 0.45,
  max_size: 180,
  fallback: { chunk_size: 120, chunk_overlap: 20 },
};

/** One line, for example "Web pages by size, 180 words · PDF by meaning, up to 180 words". */
export function describe(chunking: Profile['chunking']) {
  const part = (c: ChunkingConfig) =>
    c.method === 'semantic' ? `by meaning, up to ${c.max_size} words` : `by size, ${c.chunk_size} words`;
  const parts = KINDS.map((k) => part(chunking[k.value]));
  if (parts.every((p) => p === parts[0])) return `All files ${parts[0]}`;
  return KINDS.map((k, i) => `${k.label} ${parts[i]}`).join(' · ');
}

function NumberField({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (n: number) => void }) {
  return (
    <Field label={label}>
      <Input type="number" min={0} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} required />
    </Field>
  );
}

function Chunking({ value, onChange }: { value: ChunkingConfig; onChange: (next: ChunkingConfig) => void }) {
  return (
    <>
      <Field label="Cut the text">
        <Select value={value.method} onChange={(e) => onChange(e.target.value === 'semantic' ? SEMANTIC : WINDOW)}>
          <option value="sliding_window">By size (sliding window)</option>
          <option value="semantic">By meaning (semantic)</option>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        {value.method === 'sliding_window' ? (
          <>
            <NumberField label="Chunk size, in words" value={value.chunk_size} onChange={(n) => onChange({ ...value, chunk_size: n })} />
            <NumberField label="Overlap, in words" value={value.chunk_overlap} onChange={(n) => onChange({ ...value, chunk_overlap: n })} />
          </>
        ) : (
          <>
            <NumberField
              label="Similarity, 0 to 1"
              step={0.01}
              value={value.similarity_threshold}
              onChange={(n) => onChange({ ...value, similarity_threshold: n })}
            />
            <NumberField label="Largest chunk, in words" value={value.max_size} onChange={(n) => onChange({ ...value, max_size: n })} />
            <NumberField
              label="Fallback chunk size"
              value={value.fallback.chunk_size}
              onChange={(n) => onChange({ ...value, fallback: { ...value.fallback, chunk_size: n } })}
            />
            <NumberField
              label="Fallback overlap"
              value={value.fallback.chunk_overlap}
              onChange={(n) => onChange({ ...value, fallback: { ...value.fallback, chunk_overlap: n } })}
            />
          </>
        )}
      </div>
    </>
  );
}

interface NewProfileProps {
  open: boolean;
  onClose: () => void;
  base: string;
  models: string[];
  modelsError: string;
  onCreated: () => Promise<void>;
}

export default function NewProfile({ open, onClose, base, models, modelsError, onCreated }: NewProfileProps) {
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState('');
  const [prefix, setPrefix] = useState('');
  const [kind, setKind] = useState<Kind>('web');
  const [chunking, setChunking] = useState<Profile['chunking']>({ web: WINDOW, markdown: WINDOW, pdf: WINDOW });
  const model = chosen || models[0] || '';

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      wide
      title="New profile"
      submitLabel="Create profile"
      disabled={!model}
      onSubmit={async () => {
        await api.post(`${base}/profiles`, { name: name.trim(), embedding_model: model, query_prefix: prefix, chunking });
        setName('');
        setPrefix('');
        await onCreated();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" hint="Small letters, digits and hyphens">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
            title="3 to 40 small letters, digits or hyphens"
            autoFocus
            required
          />
        </Field>
        <Field label="Embedding model" error={modelsError} hint="Compares questions with chunks">
          <Select value={model} onChange={(e) => setChosen(e.target.value)} required>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Query prefix (optional)" hint="Text to put before each question. OpenAI models do not need it.">
        <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={1000} />
      </Field>
      <div className="space-y-4 border-t border-line pt-5">
        <Segmented label="Kind of file" value={kind} onChange={setKind} options={KINDS} />
        <Chunking value={chunking[kind]} onChange={(next) => setChunking((c) => ({ ...c, [kind]: next }))} />
      </div>
    </FormDialog>
  );
}
