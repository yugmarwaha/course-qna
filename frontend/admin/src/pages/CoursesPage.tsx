import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLoad } from '@shared/lib/useLoad';
import Button from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, Input } from '@shared/ui/fields';
import { Empty, LoadError, LoadingRows, Page, Rows } from '@shared/ui/Page';
import { api } from '../api';
import Filter, { matches } from '../Filter';
import type { Course } from '../types';

export default function CoursesPage() {
  const { data: courses, error, reload } = useLoad(() => api.get<Course[]>('/admin/courses'), 'courses');
  const [filter, setFilter] = useState('');
  // 'new' creates a course. A course edits that course.
  const [form, setForm] = useState<Course | 'new' | null>(null);
  const [name, setName] = useState('');
  const [semester, setSemester] = useState('');
  const [isNew, setIsNew] = useState(true); // keeps the title during the exit of the dialog

  function open(target: Course | 'new') {
    setIsNew(target === 'new');
    setName(target === 'new' ? '' : target.name);
    setSemester(target === 'new' ? '' : target.semester);
    setForm(target);
  }

  async function save() {
    const body = { name: name.trim(), semester: semester.trim() };
    if (form === 'new') await api.post('/admin/courses', body);
    else if (form) await api.put(`/admin/courses/${form.id}`, body);
    await reload();
  }

  const visible = courses?.filter((c) => matches(filter, c.name, c.semester)) ?? [];

  return (
    <Page title="Courses" action={<Button onClick={() => open('new')}>New course</Button>}>
      {error && !courses ? (
        <LoadError message={error} onRetry={reload} />
      ) : !courses ? (
        <LoadingRows />
      ) : courses.length === 0 ? (
        <Empty title="No courses yet">Create one, then upload its roster.</Empty>
      ) : (
        <>
          {courses.length > 8 && <Filter label="Find a course" value={filter} onChange={setFilter} />}
          {visible.length === 0 && <p className="text-ink-2">No course matches.</p>}
          {visible.length > 0 && (
            <Rows>
              {visible.map((c) => (
                <li key={c.id} className="flex items-center gap-4">
                  <Link to={`/courses/${c.id}/roster`} className="group min-w-0 flex-1 py-3.5">
                    <span className="block truncate font-medium underline-offset-4 group-hover:underline">{c.name}</span>
                    <span className="block text-ink-2">{c.semester}</span>
                  </Link>
                  <Button look="plain" size="sm" onClick={() => open(c)} aria-label={`Edit ${c.name}`}>
                    Edit
                  </Button>
                </li>
              ))}
            </Rows>
          )}
        </>
      )}

      <FormDialog
        open={form !== null}
        onClose={() => setForm(null)}
        title={isNew ? 'New course' : 'Edit course'}
        submitLabel={isNew ? 'Create course' : 'Save'}
        onSubmit={save}
      >
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </Field>
        <Field label="Semester" hint="For example, Fall 2026">
          <Input value={semester} onChange={(e) => setSemester(e.target.value)} required />
        </Field>
      </FormDialog>
    </Page>
  );
}
