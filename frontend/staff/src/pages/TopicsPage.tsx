import { useState } from 'react';
import { useCourse } from '@shared/lib/course';
import type { Category } from '@shared/lib/types';
import { useLoad } from '@shared/lib/useLoad';
import Button from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, GrowingText, Input } from '@shared/ui/fields';
import { Empty, LoadError, LoadingRows, Page, Rows } from '@shared/ui/Page';
import { toast } from '@shared/ui/toast';
import { api } from '../api';

export default function TopicsPage() {
  const { course } = useCourse();
  const path = `/courses/${course?.id}/categories`;
  const { data: topics, error, reload } = useLoad(() => api.get<Category[]>(path), path);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  return (
    <Page
      title="Topics"
      about="Students choose at least one topic for every question."
      action={<Button onClick={() => setAdding(true)}>Add topic</Button>}
    >
      {error && !topics ? (
        <LoadError message={error} onRetry={reload} />
      ) : !topics ? (
        <LoadingRows />
      ) : topics.length === 0 ? (
        <Empty title="No topics yet">Students cannot ask a question until this course has a topic.</Empty>
      ) : (
        <Rows>
          {topics.map((topic) => (
            <li key={topic.id} className="flex items-center justify-between gap-4 py-3.5">
              <div className="min-w-0">
                <p className="font-medium">{topic.name}</p>
                {topic.description && <p className="text-ink-2">{topic.description}</p>}
              </div>
              <Button look="plain" size="sm" onClick={() => setDeleting(topic)} aria-label={`Delete ${topic.name}`}>
                Delete
              </Button>
            </li>
          ))}
        </Rows>
      )}

      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add topic"
        submitLabel="Add topic"
        onSubmit={async () => {
          await api.post(path, { name: name.trim(), description: description.trim() });
          setName('');
          setDescription('');
          await reload();
        }}
      >
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </Field>
        <Field label="Description (optional)">
          <GrowingText rows={2} className="field" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </FormDialog>

      <FormDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        submitLabel="Delete topic"
        danger
        onSubmit={async () => {
          await api.delete(`${path}/${deleting?.id}`);
          await reload();
          toast('Topic deleted');
        }}
      >
        <p className="text-ink-2">Its questions stay on the board without this topic.</p>
      </FormDialog>
    </Page>
  );
}
