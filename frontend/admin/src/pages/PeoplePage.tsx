import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLoad } from '@shared/lib/useLoad';
import { parseTime } from '@shared/lib/utils';
import Button from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, Input } from '@shared/ui/fields';
import { LoadError, LoadingRows, Page, Rows } from '@shared/ui/Page';
import { api } from '../api';
import Filter, { matches } from '../Filter';
import { loginOf, nameOf, type Person } from '../types';

const EMPTY = { username: '', display_name: '', email: '', password: '' };

export default function PeoplePage() {
  const { data: people, error, reload } = useLoad(() => api.get<Person[]>('/admin/users'), 'users');
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const visible = people?.filter((p) => matches(filter, p.display_name, p.username, p.netid, p.email)) ?? [];

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <Page
      title="People"
      about="Open a person to change their courses."
      action={<Button onClick={() => setAdding(true)}>New account</Button>}
    >
      {error && !people ? (
        <LoadError message={error} onRetry={reload} />
      ) : !people ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          <Filter label="Find a person" value={filter} onChange={setFilter} />
          {visible.length === 0 && <p className="text-ink-2">Nobody matches.</p>}
          {visible.length > 0 && (
            <Rows>
              {visible.map((p) => (
                <li key={p.id}>
                  <Link to={`/users/${p.id}`} className="group flex items-center justify-between gap-4 py-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium underline-offset-4 group-hover:underline">
                        {nameOf(p)}
                        {p.role === 'ADMIN' && <span className="ml-2 font-normal text-ink-2">Admin</span>}
                      </span>
                      <span className="block truncate text-sm text-ink-3">
                        {[loginOf(p), p.email].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm text-ink-3 max-sm:hidden">
                      {p.last_login
                        ? `Last seen ${parseTime(p.last_login).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
                        : 'Never signed in'}
                    </span>
                  </Link>
                </li>
              ))}
            </Rows>
          )}
        </>
      )}

      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title="New account"
        submitLabel="Create account"
        onSubmit={async () => {
          await api.post('/admin/users', { ...form, email: form.email || undefined });
          setForm(EMPTY);
          await reload();
        }}
      >
        <p className="text-ink-2">For a person who cannot use the campus sign-in.</p>
        <Field label="Name">
          <Input {...field('display_name')} autoComplete="off" autoFocus required />
        </Field>
        <Field label="Username" hint="Letters, digits, hyphens and underscores">
          <Input {...field('username')} pattern="[a-zA-Z0-9_\-]+" autoComplete="off" autoCapitalize="none" required />
        </Field>
        <Field label="Email (optional)">
          <Input {...field('email')} type="email" autoComplete="off" />
        </Field>
        <Field label="Password">
          <Input {...field('password')} type="password" autoComplete="new-password" required />
        </Field>
      </FormDialog>
    </Page>
  );
}
