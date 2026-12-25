import { useState } from 'react';
import { useCourse } from '@shared/lib/course';
import type { Profile, RagSettings } from '@shared/lib/types';
import { useLoad } from '@shared/lib/useLoad';
import { messageOf } from '@shared/lib/utils';
import Button from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Field, GrowingText, Select, Switch } from '@shared/ui/fields';
import { Empty, LoadError, LoadingRows, Page, Rows, Section } from '@shared/ui/Page';
import { toast } from '@shared/ui/toast';
import { api } from '../api';
import NewProfile, { describe } from './NewProfile';

type Models = { models: string[] };

export default function AssistantPage() {
  const { course } = useCourse();
  const base = `/courses/${course?.id}/rag`;
  const saved = useLoad(() => api.get<RagSettings>(`${base}/settings`), base);
  const profiles = useLoad(() => api.get<Profile[]>(`${base}/profiles`), base);
  const writers = useLoad(() => api.get<Models>(`${base}/generation-models`), base);
  const embedders = useLoad(() => api.get<Models>(`${base}/embedding-models`), base);
  const [edits, setEdits] = useState<Partial<RagSettings>>({});
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Profile | null>(null);

  const settings = saved.data && { ...saved.data, ...edits };
  const changed = settings && JSON.stringify(settings) !== JSON.stringify(saved.data);
  const edit = (next: Partial<RagSettings>) => setEdits((e) => ({ ...e, ...next }));

  async function save() {
    if (!settings) return;
    setSaving(true);
    try {
      saved.setData(await api.put<RagSettings>(`${base}/settings`, settings));
      setEdits({});
      toast('Saved');
    } catch (err) {
      toast(messageOf(err, 'The settings were not saved. Try again.'), 'failed');
    } finally {
      setSaving(false);
    }
  }

  const error = saved.error || profiles.error;
  const list = profiles.data ?? [];
  const models = writers.data?.models ?? [];

  if (!settings || !profiles.data) {
    return (
      <Page title="Assistant">
        {error ? (
          <LoadError
            message={error}
            onRetry={() => {
              void saved.reload();
              void profiles.reload();
            }}
          />
        ) : (
          <LoadingRows />
        )}
      </Page>
    );
  }

  return (
    <Page title="Assistant" about="It replies to new questions when the course resources contain the answer.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex items-center justify-between gap-6 border-y border-line py-4">
          <div>
            <p className="font-medium">Answer new questions</p>
            <p className="text-ink-2">
              {settings.enabled ? 'Students get a reply in seconds, with its sources.' : 'Every question waits for a person.'}
            </p>
          </div>
          <Switch label="Answer new questions" checked={settings.enabled} onChange={(enabled) => edit({ enabled })} />
        </div>
        {settings.enabled && !settings.active_profile_id && (
          <p className="mt-3 text-sm text-wait">Choose an active profile. Without one, the assistant has nothing to read.</p>
        )}

        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <Field label="Active profile" hint="The copy of the resources that it reads.">
            <Select
              value={settings.active_profile_id ?? ''}
              onChange={(e) => edit({ active_profile_id: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">None</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" error={writers.error} hint="The OpenAI model that writes the answers.">
            <Select value={settings.generation_model} onChange={(e) => edit({ generation_model: e.target.value })} required>
              {!models.includes(settings.generation_model) && (
                <option value={settings.generation_model}>
                  {settings.generation_model}
                  {models.length > 0 && ' (no longer available)'}
                </option>
              )}
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="mt-8">
          <div className="flex items-baseline justify-between text-sm">
            <label htmlFor="threshold" className="font-medium text-ink-2">
              How close a resource must match
            </label>
            <output htmlFor="threshold" className="font-semibold">
              {settings.similarity_threshold.toFixed(2)}
            </output>
          </div>
          <input
            id="threshold"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={settings.similarity_threshold}
            onChange={(e) => edit({ similarity_threshold: Number(e.target.value) })}
            className="mt-3 w-full cursor-pointer [accent-color:rgb(var(--ink))]"
          />
          <div className="mt-1 flex justify-between text-sm text-ink-3">
            <span>Answers more questions</span>
            <span>Makes fewer mistakes</span>
          </div>
        </div>

        <div className="mt-8">
          <Field label="Instructions">
            <GrowingText
              rows={6}
              maxLength={10000}
              required
              value={settings.system_prompt}
              onChange={(e) => edit({ system_prompt: e.target.value })}
              className="field !leading-relaxed"
            />
          </Field>
        </div>

        {changed && (
          <div className="arrive sticky bottom-4 z-10 mt-6 flex items-center justify-between gap-3 rounded-lg bg-raised p-2.5 pl-4 [box-shadow:var(--shadow)]">
            <p className="font-medium">Unsaved changes</p>
            <span className="flex gap-1">
              <Button look="plain" size="sm" onClick={() => setEdits({})}>
                Discard
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                Save
              </Button>
            </span>
          </div>
        )}
      </form>

      <div className="mt-14">
        <Section
          title="Profiles"
          about="A profile sets how resources are cut into chunks and which model compares them with a question."
          action={
            <Button look="quiet" size="sm" onClick={() => setCreating(true)}>
              New profile
            </Button>
          }
        >
          {list.length === 0 ? (
            <Empty title="No profiles yet">Create one, sync your resources to it, then make it active.</Empty>
          ) : (
            <Rows>
              {list.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {p.name}
                      {p.id === saved.data?.active_profile_id && <span className="ml-2 font-normal text-ink-2">Active</span>}
                    </p>
                    <p className="text-sm text-ink-3">{p.embedding_model}</p>
                    <p className="text-sm text-ink-3">{describe(p.chunking)}</p>
                  </div>
                  <Button look="plain" size="sm" onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`}>
                    Delete
                  </Button>
                </li>
              ))}
            </Rows>
          )}
        </Section>
      </div>

      <NewProfile
        open={creating}
        onClose={() => setCreating(false)}
        base={base}
        models={embedders.data?.models ?? []}
        modelsError={embedders.error}
        onCreated={profiles.reload}
      />
      <FormDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        submitLabel="Delete profile"
        danger
        onSubmit={async () => {
          await api.delete(`${base}/profiles/${deleting?.id}`);
          await Promise.all([profiles.reload(), saved.reload()]);
          toast('Profile deleted');
        }}
      >
        <p className="text-ink-2">Its synced chunks are deleted too. The resources stay.</p>
      </FormDialog>
    </Page>
  );
}
