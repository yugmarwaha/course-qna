import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useMatch, useNavigate, useOutletContext } from 'react-router-dom';
import { ChevronDown, Search } from 'lucide-react';
import type { Api } from '../lib/api';
import { useCourse } from '../lib/course';
import type { Category, QuestionSummary } from '../lib/types';
import { useLive } from '../lib/useLive';
import { useShortcuts } from '../lib/useShortcuts';
import { cn, messageOf } from '../lib/utils';
import { Segmented } from '../ui/fields';
import { Menu, MenuItem } from '../ui/Menu';
import { LoadError } from '../ui/Page';
import QuestionList from './QuestionList';
import { groupByDay, matchesState, type StateFilter } from './questions';

export interface BoardContext {
  isStaff: boolean;
  courseId: number;
  topics: Category[];
  /** Every question of the course, without the filters. */
  questions: QuestionSummary[] | null;
  refresh: () => Promise<void>;
}

export const useBoard = () => useOutletContext<BoardContext>();

/** The list of questions on the left, and the thread or the composer on the right. */
export default function Board({ isStaff = false }: { isStaff?: boolean }) {
  const { api, course } = useCourse();
  if (!course) return null; // RequireCourse shows the message
  // The key drops the old course's questions and filters at once.
  return <CourseBoard key={course.id} api={api} courseId={course.id} isStaff={isStaff} />;
}

function CourseBoard({ api, courseId, isStaff }: { api: Api; courseId: number; isStaff: boolean }) {
  const navigate = useNavigate();
  const showsList = useMatch('/questions') !== null; // on a phone, the list or the right side
  const openId = Number(useMatch('/questions/:id')?.params.id) || null;

  const [questions, setQuestions] = useState<QuestionSummary[] | null>(null);
  const [found, setFound] = useState<QuestionSummary[] | null>(null); // the result of a search or a topic
  const [topics, setTopics] = useState<Category[]>([]);
  const [topic, setTopic] = useState<Category | null>(null);
  const [state, setState] = useState<StateFilter>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (topic) params.set('category_id', String(topic.id));
    return params.toString();
  }, [search, topic]);

  const wantedQuery = useRef(query);
  wantedQuery.current = query;

  const load = useCallback(
    async (background: boolean) => {
      try {
        const [all, filtered] = await Promise.all([
          api.get<QuestionSummary[]>(`/courses/${courseId}/questions`),
          query ? api.get<QuestionSummary[]>(`/courses/${courseId}/questions?${query}`) : null,
        ]);
        if (wantedQuery.current !== query) return; // the reader typed more in the meantime
        setQuestions(all);
        setFound(filtered);
        setError('');
      } catch (err) {
        if (!background) setError(messageOf(err, 'The questions did not load.'));
      }
    },
    [api, courseId, query]
  );

  // Wait for a pause in the typing before a search.
  useEffect(() => {
    const timer = setTimeout(() => void load(false), query ? 200 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  const refresh = useCallback(() => load(true), [load]);
  useLive(refresh);

  useEffect(() => {
    api.get<Category[]>(`/courses/${courseId}/categories`).then(setTopics, () => undefined);
  }, [api, courseId]);

  const listed = query ? found : questions;
  const groups = useMemo(() => listed && groupByDay(listed.filter((q) => matchesState(q, state))), [listed, state]);

  function step(by: 1 | -1) {
    const ids = groups?.flatMap((g) => g.items.map((q) => q.id)) ?? [];
    if (ids.length === 0) return;
    const at = openId === null ? -1 : ids.indexOf(openId);
    const next = at === -1 ? 0 : Math.min(ids.length - 1, Math.max(0, at + by));
    navigate(`/questions/${ids[next]}`);
  }

  useShortcuts({
    '/': () => searchRef.current?.focus(),
    c: () => navigate('/questions/new'),
    j: () => step(1),
    k: () => step(-1),
  });

  const context: BoardContext = { isStaff, courseId, topics, questions, refresh };

  return (
    <div className="grid h-full lg:grid-cols-[minmax(320px,380px)_1fr]">
      <section
        aria-label="Questions"
        className={cn('min-h-0 flex-col border-r border-line bg-pane lg:flex', showsList ? 'flex' : 'hidden')}
      >
        <div className="space-y-2.5 px-4 pb-3 pt-4">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearch('');
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search"
              aria-label="Search questions"
              className="field !pl-9"
            />
          </div>
          <Segmented
            label="State"
            value={state}
            onChange={setState}
            options={[
              { value: 'all', label: 'All' },
              { value: 'needs', label: 'Needs answer' },
              { value: 'closed', label: 'Closed' },
            ]}
          />
          {topics.length > 0 && (
            <Menu
              label={`Topic: ${topic?.name ?? 'all'}`}
              width={260}
              triggerClass="press -ml-2 flex h-8 max-w-full items-center gap-1 rounded-md px-2 text-sm font-medium text-ink-2 hover:bg-ink/5 hover:text-ink"
              trigger={
                <>
                  <span className="truncate">{topic?.name ?? 'All topics'}</span>
                  <ChevronDown size={14} className="shrink-0" aria-hidden="true" />
                </>
              }
            >
              {(close) =>
                [null, ...topics].map((t) => (
                  <MenuItem
                    key={t?.id ?? 0}
                    selected={t?.id === topic?.id}
                    onSelect={() => {
                      setTopic(t);
                      close();
                    }}
                  >
                    {t?.name ?? 'All topics'}
                  </MenuItem>
                ))
              }
            </Menu>
          )}
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          {error ? (
            <div className="px-4">
              <LoadError message={error} onRetry={() => void load(false)} />
            </div>
          ) : (
            <QuestionList groups={groups} filtered={Boolean(query) || state !== 'all'} />
          )}
        </div>
      </section>
      <main className={cn('relative min-h-0 min-w-0 overflow-y-auto lg:block', showsList && 'hidden')}>
        <Outlet context={context} />
      </main>
    </div>
  );
}
