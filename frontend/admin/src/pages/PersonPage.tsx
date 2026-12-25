import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useLoad } from '@shared/lib/useLoad';
import { messageOf } from '@shared/lib/utils';
import Button from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, Segmented, Select } from '@shared/ui/fields';
import { Empty, LoadError, LoadingRows, Page, Rows, Section } from '@shared/ui/Page';
import { toast } from '@shared/ui/toast';
import { api } from '../api';
import { loginOf, nameOf, type Course, type PersonWithAccess } from '../types';

export default function PersonPage() {
  const { userId } = useParams();
  const { data, error, reload } = useLoad(async () => {
    const [person, courses] = await Promise.all([
      api.get<PersonWithAccess>(`/admin/users/${userId}`),
      api.get<Course[]>('/admin/courses'),
    ]);
    return { person, courses };
  }, userId);
  const [adding, setAdding] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'STAFF'>('STUDENT');

  if (!data) {
    return <Page title={error ? 'Person' : ' '}>{error ? <LoadError message={error} onRetry={reload} /> : <LoadingRows />}</Page>;
  }
  const { person, courses } = data;
  const has = new Set(person.course_access.map((a) => a.course_id));
  const others = courses.filter((c) => !has.has(c.id));

  async function remove(id: number) {
    try {
      await api.delete(`/admin/users/${userId}/course-access/${id}`);
      await reload();
    } catch (err) {
      toast(messageOf(err, 'The access did not change. Try again.'), 'failed');
    }
  }

  return (
    <Page title={nameOf(person)} about={[loginOf(person), person.email].filter(Boolean).join(' · ')}>
      <Section
        title="Courses"
        action={
          <Button look="quiet" size="sm" disabled={others.length === 0} onClick={() => setAdding(true)}>
            Add to a course
          </Button>
        }
      >
        {person.course_access.length === 0 ? (
          <Empty title="No courses yet" />
        ) : (
          <Rows>
            {person.course_access.map((a) => {
              const course = courses.find((c) => c.id === a.course_id);
              const name = course?.name ?? `Course ${a.course_id}`;
              return (
                <li key={a.course_id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{name}</p>
                    <p className="text-sm text-ink-3">
                      {a.role === 'STAFF' ? 'Staff' : 'Student'}
                      {course && ` · ${course.semester}`}
                    </p>
                  </div>
                  <Button look="plain" size="sm" onClick={() => void remove(a.course_id)} aria-label={`Remove from ${name}`}>
                    Remove
                  </Button>
                </li>
              );
            })}
          </Rows>
        )}
      </Section>

      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add to a course"
        submitLabel="Add"
        onSubmit={async () => {
          await api.post(`/admin/users/${userId}/course-access`, { course_id: Number(courseId), role });
          setCourseId('');
          await reload();
        }}
      >
        <Field label="Course">
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
            <option value="" disabled>
              Choose a course
            </option>
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.semester})
              </option>
            ))}
          </Select>
        </Field>
        <Segmented
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { value: 'STUDENT', label: 'Student' },
            { value: 'STAFF', label: 'Staff' },
          ]}
        />
      </FormDialog>
    </Page>
  );
}
