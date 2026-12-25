import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useCourse } from '@shared/lib/course';
import type { Ingestion, Profile, Resource } from '@shared/lib/types';
import { useLive } from '@shared/lib/useLive';
import { useLoad } from '@shared/lib/useLoad';
import { messageOf, plural } from '@shared/lib/utils';
import Button, { buttonClass } from '@shared/ui/Button';
import { FormDialog } from '@shared/ui/Dialog';
import { Menu, MenuItem } from '@shared/ui/Menu';
import { Empty, LoadError, LoadingRows, Page, Rows, Section } from '@shared/ui/Page';
import { toast } from '@shared/ui/toast';
import { api } from '../api';
import AddResource from './AddResource';

const TYPE_NAME: Record<Resource['resource_type'], string> = {
  SYLLABUS: 'Syllabus',
  SCHEDULE: 'Schedule',
  REPOSITORY: 'Repository',
  HISTORICAL_QA: 'Question history',
};

const isBusy = (ingestions: Ingestion[]) => ingestions.some((i) => i.status === 'PENDING' || i.status === 'RUNNING');

/** What each profile holds of one resource. */
function SyncState({ ingestions }: { ingestions: Ingestion[] }) {
  if (ingestions.length === 0) return <p className="mt-1 text-sm text-wait">Not synced. The assistant cannot read it yet.</p>;
  return (
    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ink-3">
      {ingestions.map((i) => (
        <li key={i.profile_id}>
          <span className="font-medium text-ink-2">{i.profile_name}</span>{' '}
          {i.status === 'SUCCEEDED' && plural(i.chunk_count, 'chunk')}
          {i.status === 'SUCCEEDED' && i.commit_sha && <span className="font-mono"> {i.commit_sha.slice(0, 7)}</span>}
          {i.status === 'PENDING' && 'waiting to sync'}
          {i.status === 'RUNNING' && <span className="reading">syncing</span>}
          {i.status === 'FAILED' && <span className="text-bad">failed{i.error && `: ${i.error}`}</span>}
        </li>
      ))}
    </ul>
  );
}

function SyncMenu({ profiles, disabled, onSync }: { profiles: Profile[]; disabled: boolean; onSync: (ids: number[]) => void }) {
  if (profiles.length === 0 || disabled) {
    return (
      <Button look="quiet" size="sm" disabled>
        {disabled ? 'Syncing' : 'Sync'}
      </Button>
    );
  }
  return (
    <Menu
      label="Sync to a profile"
      align="right"
      triggerClass={buttonClass('quiet', 'sm')}
      trigger={
        <>
          Sync <ChevronDown size={14} aria-hidden="true" />
        </>
      }
    >
      {(close) => (
        <>
          {profiles.map((p) => (
            <MenuItem
              key={p.id}
              onSelect={() => {
                close();
                onSync([p.id]);
              }}
            >
              To {p.name}
            </MenuItem>
          ))}
          {profiles.length > 1 && (
            <MenuItem
              onSelect={() => {
                close();
                onSync(profiles.map((p) => p.id));
              }}
            >
              To all profiles
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  );
}

export default function ResourcesPage() {
  const { course } = useCourse();
  const base = `/courses/${course?.id}/rag`;
  const { data, error, reload } = useLoad(async () => {
    const [resources, profiles] = await Promise.all([
      api.get<Resource[]>(`${base}/resources`),
      api.get<Profile[]>(`${base}/profiles`),
    ]);
    return { resources, profiles };
  }, base);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Resource | null>(null);

  const syncing = data?.resources.some((r) => isBusy(r.ingestions)) ?? false;
  useLive(reload, syncing ? 3000 : undefined);

  async function sync(path: string, ids: number[]) {
    try {
      await api.post(path, { profile_ids: ids });
      await reload();
    } catch (err) {
      toast(messageOf(err, 'The sync did not start. Try again.'), 'failed');
    }
  }

  const profiles = data?.profiles ?? [];
  const history = data?.resources.find((r) => r.resource_type === 'HISTORICAL_QA');
  const resources = data?.resources.filter((r) => r !== history) ?? [];

  return (
    <Page
      title="Resources"
      about="The assistant answers only from these. Every answer links to the resource that it used."
      action={<Button onClick={() => setAdding(true)}>Add resource</Button>}
    >
      {error && !data ? (
        <LoadError message={error} onRetry={reload} />
      ) : !data ? (
        <LoadingRows />
      ) : (
        <>
          {profiles.length === 0 && (
            <p className="mb-6 text-wait">
              A resource needs a profile before it can sync.{' '}
              <Link to="/rag-settings" className="font-medium underline underline-offset-4">
                Create a profile
              </Link>
            </p>
          )}
          {resources.length === 0 ? (
            <Empty title="No resources yet">Add the syllabus, the schedule or a repository, then sync it.</Empty>
          ) : (
            <Rows>
              {resources.map((r) => {
                const place = r.origin === 'URL' ? r.url : r.original_location;
                return (
                  <li key={r.id} className="flex items-start justify-between gap-4 py-4 max-sm:flex-col">
                    <div className="min-w-0 max-sm:w-full">
                      <p className="font-medium">{r.display_name}</p>
                      <p className="truncate text-sm text-ink-3">
                        {TYPE_NAME[r.resource_type]}
                        {place && ` · ${place}`}
                      </p>
                      <SyncState ingestions={r.ingestions} />
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <SyncMenu
                        profiles={profiles}
                        disabled={isBusy(r.ingestions)}
                        onSync={(ids) => void sync(`${base}/resources/${r.id}/sync`, ids)}
                      />
                      <Button
                        look="plain"
                        size="sm"
                        disabled={isBusy(r.ingestions)}
                        onClick={() => setDeleting(r)}
                        aria-label={`Delete ${r.display_name}`}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                );
              })}
            </Rows>
          )}

          <Section
            title="Question history"
            about="The assistant can also learn from verified answers, and from staff answers in closed threads. Sync again after you verify or close threads."
          >
            <div className="flex items-start justify-between gap-4 border-y border-line py-4">
              <SyncState ingestions={history?.ingestions ?? []} />
              <SyncMenu
                profiles={profiles}
                disabled={isBusy(history?.ingestions ?? [])}
                onSync={(ids) => void sync(`${base}/qa-history/sync`, ids)}
              />
            </div>
          </Section>
        </>
      )}

      <AddResource open={adding} onClose={() => setAdding(false)} base={base} onAdded={reload} />
      <FormDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.display_name ?? ''}”?`}
        submitLabel="Delete resource"
        danger
        onSubmit={async () => {
          await api.delete(`${base}/resources/${deleting?.id}`);
          await reload();
          toast('Resource deleted');
        }}
      >
        <p className="text-ink-2">The assistant stops reading it. Answers that are already on the board stay.</p>
      </FormDialog>
    </Page>
  );
}
