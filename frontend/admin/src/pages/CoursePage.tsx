import { useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLoad } from '@shared/lib/useLoad';
import { cn, messageOf, plural } from '@shared/lib/utils';
import Button from '@shared/ui/Button';
import { Segmented } from '@shared/ui/fields';
import { Empty, LoadError, LoadingRows, Page, Rows } from '@shared/ui/Page';
import { toast } from '@shared/ui/toast';
import { api } from '../api';
import Filter, { matches } from '../Filter';
import { loginOf, nameOf, type Course, type RosterEntry, type RosterResult, type StaffMember, type StaffResult } from '../types';

interface UploadProps<T> {
  path: string;
  label: string;
  about: ReactNode;
  summary: (result: T) => string;
  onDone: () => Promise<void>;
}

/** Uploads a CSV as soon as the admin chooses it, then says what changed. */
function CsvUpload<T extends { errors: string[] }>({ path, label, about, summary, onDone }: UploadProps<T>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<T | null>(null);

  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      setResult(await api.upload<T>(path, form));
      await onDone();
    } catch (err) {
      setError(messageOf(err, 'The upload failed. Try again.'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="mb-8">
      <div className="flex items-start justify-between gap-6 max-sm:flex-col max-sm:gap-3">
        <p className="max-w-xl text-ink-2">{about}</p>
        <Button disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Uploading' : label}
        </Button>
        <input ref={input} type="file" accept=".csv" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      </div>
      <div aria-live="polite">
        {error && <p className="mt-3 text-bad">{error}</p>}
        {result && <p className="mt-3 font-medium">{summary(result)}</p>}
        {result && result.errors.length > 0 && (
          <ul className="mt-1 list-disc pl-5 text-wait">
            {result.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Students({ base }: { base: string }) {
  const { data: roster, error, reload } = useLoad(() => api.get<RosterEntry[]>(`${base}/roster`), base);
  const [filter, setFilter] = useState('');

  async function setActive(entry: RosterEntry) {
    try {
      await api.patch(`${base}/roster/${entry.id}`, { is_active: !entry.is_active });
      await reload();
    } catch (err) {
      toast(messageOf(err, 'The student did not change. Try again.'), 'failed');
    }
  }

  const visible = roster?.filter((r) => matches(filter, r.full_name, r.netid, r.email)) ?? [];
  return (
    <>
      <CsvUpload<RosterResult>
        path={`${base}/roster`}
        label="Upload roster"
        about="Use the gradebook CSV from Canvas. Students get access when they sign in. A new file takes missing students off the roster, but a student who has already signed in keeps access until you remove it on their page."
        summary={(r) => `${r.imported} added, ${r.updated} updated, ${r.deactivated} taken off.`}
        onDone={reload}
      />
      {error && !roster ? (
        <LoadError message={error} onRetry={reload} />
      ) : !roster ? (
        <LoadingRows />
      ) : roster.length === 0 ? (
        <Empty title="No students yet" />
      ) : (
        <>
          {roster.length > 8 && <Filter label="Find a student" value={filter} onChange={setFilter} />}
          <Rows>
            {visible.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-4 py-3">
                <div className={cn('min-w-0', !r.is_active && 'text-ink-3')}>
                  <p className="truncate font-medium">
                    {r.full_name}
                    {!r.is_active && <span className="ml-2 font-normal">Off the roster</span>}
                  </p>
                  <p className="truncate text-sm text-ink-3">
                    {r.netid} · {r.email}
                  </p>
                </div>
                <Button look="plain" size="sm" onClick={() => void setActive(r)} aria-label={`${r.is_active ? 'Take off the roster' : 'Put back on the roster'}: ${r.full_name}`}>
                  {r.is_active ? 'Take off' : 'Put back'}
                </Button>
              </li>
            ))}
          </Rows>
        </>
      )}
    </>
  );
}

function Staff({ base }: { base: string }) {
  const { data: staff, error, reload } = useLoad(() => api.get<StaffMember[]>(`${base}/staff`), base);
  return (
    <>
      <CsvUpload<StaffResult>
        path={`${base}/staff`}
        label="Upload staff"
        about={
          <>
            Use a CSV with the columns <code className="font-mono text-sm">netid</code>,{' '}
            <code className="font-mono text-sm">full_name</code> and <code className="font-mono text-sm">email</code>. Staff get
            access at once.
          </>
        }
        summary={(r) =>
          `${r.access_granted} added, ${plural(r.accounts_created, 'new account')}, ${r.already_staff} already on the staff.`
        }
        onDone={reload}
      />
      {error && !staff ? (
        <LoadError message={error} onRetry={reload} />
      ) : !staff ? (
        <LoadingRows />
      ) : staff.length === 0 ? (
        <Empty title="No staff yet" />
      ) : (
        <Rows>
          {staff.map((s) => (
            <li key={s.id}>
              <Link to={`/users/${s.id}`} className="group block py-3">
                <span className="block truncate font-medium underline-offset-4 group-hover:underline">{nameOf(s)}</span>
                <span className="block truncate text-sm text-ink-3">{[loginOf(s), s.email].filter(Boolean).join(' · ')}</span>
              </Link>
            </li>
          ))}
        </Rows>
      )}
    </>
  );
}

export default function CoursePage() {
  const { courseId } = useParams();
  const base = `/admin/courses/${courseId}`;
  const { data: courses } = useLoad(() => api.get<Course[]>('/admin/courses'), 'courses');
  const [tab, setTab] = useState<'students' | 'staff'>('students');
  const course = courses?.find((c) => c.id === Number(courseId));

  return (
    <Page
      title={course?.name ?? (courses ? 'Course' : ' ')}
      about={course?.semester}
      action={
        <div className="w-56">
          <Segmented
            label="Show"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'students', label: 'Students' },
              { value: 'staff', label: 'Staff' },
            ]}
          />
        </div>
      }
    >
      {tab === 'students' ? <Students base={base} /> : <Staff base={base} />}
    </Page>
  );
}
