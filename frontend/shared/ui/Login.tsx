import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Api } from '../lib/api';
import { messageOf } from '../lib/utils';
import Button from './Button';
import { Field, Input } from './fields';
import Seal from './Seal';

interface LoginProps {
  api: Api;
  title: string;
  about: string;
  /** Shows the netid form that stands in for campus sign-in. */
  netid?: boolean;
  onSignedIn: () => Promise<void> | void;
}

export default function Login({ api, title, about, netid, onSignedIn }: LoginProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function signIn(e: FormEvent, getToken: () => Promise<{ access_token: string }>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      localStorage.setItem('token', (await getToken()).access_token);
      await onSignedIn();
      navigate('/', { replace: true });
    } catch (err) {
      setError(messageOf(err, 'Sign-in failed. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const withPassword = () => api.post<{ access_token: string }>('/auth/login', { username, password });
  const withNetid = async () => {
    const temp = await api.post<{ temp_token: string }>('/auth/login', { netid: id });
    return api.exchange(temp.temp_token);
  };

  return (
    <main className="relative grid min-h-[100dvh] overflow-hidden lg:grid-cols-2">
      <div className="z-10 flex items-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="mx-auto w-full max-w-sm">
          <Seal size={40} draw className="lg:hidden" />
          <h1 className="mt-6 text-hero font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-lead text-ink-2">{about}</p>

          <form onSubmit={(e) => signIn(e, withPassword)} className="mt-8 space-y-4">
            <Field label="Username">
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>
            {error && (
              <p role="alert" className="text-sm text-bad">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy} className="w-full">
              Sign in
            </Button>
          </form>

          {netid && (
            <form onSubmit={(e) => signIn(e, withNetid)} className="mt-8 border-t border-line pt-6">
              <Field label="Or use a netid" hint="For development. Campus sign-in replaces this.">
                <span className="flex gap-2">
                  <Input value={id} onChange={(e) => setId(e.target.value)} aria-label="netid" autoCapitalize="none" required />
                  <Button type="submit" look="quiet" disabled={busy}>
                    Continue
                  </Button>
                </span>
              </Field>
            </form>
          )}
        </div>
      </div>
      <div className="hidden place-items-center bg-ink text-paper lg:grid" aria-hidden="true">
        <Seal draw="slow" className="h-auto w-3/5 max-w-[60vh]" />
      </div>
    </main>
  );
}
