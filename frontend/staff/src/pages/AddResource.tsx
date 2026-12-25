import { useRef, useState } from 'react';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, Input, Segmented, Select } from '@shared/ui/fields';
import { api } from '../api';

interface AddResourceProps {
  open: boolean;
  onClose: () => void;
  /** The API path of the course's assistant. */
  base: string;
  onAdded: () => Promise<void>;
}

export default function AddResource({ open, onClose, base, onAdded }: AddResourceProps) {
  const [from, setFrom] = useState<'link' | 'file'>('link');
  const [type, setType] = useState('SYLLABUS');
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const file = useRef<HTMLInputElement>(null);

  async function add() {
    if (from === 'link') {
      await api.post(`${base}/resources`, { resource_type: type, url: link.trim(), display_name: name.trim() });
    } else {
      const chosen = file.current?.files?.[0];
      if (!chosen) throw new Error('Choose a file.');
      const form = new FormData();
      form.append('resource_type', type);
      form.append('display_name', name.trim());
      form.append('original_location', link.trim());
      form.append('file', chosen);
      await api.upload(`${base}/resources/upload`, form);
    }
    setName('');
    setLink('');
    await onAdded();
  }

  return (
    <FormDialog open={open} onClose={onClose} title="Add resource" submitLabel="Add resource" onSubmit={add}>
      <Segmented
        label="Where the resource comes from"
        value={from}
        onChange={setFrom}
        options={[
          { value: 'link', label: 'From a link' },
          { value: 'file', label: 'Upload a file' },
        ]}
      />
      <Field label="Type">
        <Select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="SYLLABUS">Syllabus</option>
          <option value="SCHEDULE">Schedule</option>
          <option value="REPOSITORY">Repository</option>
        </Select>
      </Field>
      {from === 'file' && (
        <Field label="File" hint={type === 'REPOSITORY' ? 'A .zip of the repository' : 'An .html page'}>
          <input
            ref={file}
            type="file"
            accept={type === 'REPOSITORY' ? '.zip' : '.html,.htm'}
            required
            className="field file:mr-3 file:rounded file:border-0 file:bg-ink/10 file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-ink"
          />
        </Field>
      )}
      <Field label={from === 'link' ? 'Link' : 'Original link'} hint={from === 'file' ? 'Answers cite this link.' : undefined}>
        <Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" required />
      </Field>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required />
      </Field>
    </FormDialog>
  );
}
