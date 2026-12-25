import { useEffect, useRef, type RefObject } from 'react';
import { NavLink } from 'react-router-dom';
import type { QuestionSummary } from '../lib/types';
import { cn, plural, timeAgo } from '../lib/utils';
import Seal from '../ui/Seal';
import { needsAnswer } from './questions';

/** What a reader wants to know before opening: verified, needs a person, or closed. */
function StateMark({ question }: { question: QuestionSummary }) {
  if (question.has_accepted_answer) {
    return (
      <span className="text-ok">
        <Seal size={17} />
        <span className="sr-only">Verified answer</span>
      </span>
    );
  }
  return (
    <span className="grid h-[17px] w-[17px] place-items-center">
      <span className={cn('h-2 w-2 rounded-full', needsAnswer(question) ? 'bg-wait' : 'bg-line-strong')} />
      <span className="sr-only">{needsAnswer(question) ? 'Needs an answer' : 'Closed'}</span>
    </span>
  );
}

/** Keep the open question in view when the reader moves with the keyboard. */
function Follow({ active, target }: { active: boolean; target: RefObject<HTMLElement> }) {
  useEffect(() => {
    if (active) target.current?.scrollIntoView({ block: 'nearest' });
  }, [active, target]);
  return null;
}

function Row({ question }: { question: QuestionSummary }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const topics = question.categories.map((c) => c.name).join(', ');
  return (
    <li>
      <NavLink
        ref={ref}
        to={`/questions/${question.id}`}
        className={({ isActive }) =>
          cn(
            'grid grid-cols-[17px_1fr] gap-x-2.5 rounded-md px-2.5 py-2.5 focus-visible:outline-offset-[-2px]',
            isActive ? 'bg-ink/10' : 'hover:bg-ink/5'
          )
        }
      >
        {({ isActive }) => (
          <>
            <span className="pt-0.5">
              <Follow active={isActive} target={ref} />
              <StateMark question={question} />
            </span>
            <span className="min-w-0">
              <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{question.title}</span>
              <span className="mt-0.5 flex gap-1.5 text-sm text-ink-3">
                {topics && <span className="truncate">{topics}</span>}
                {topics && <span aria-hidden="true">·</span>}
                <span className="shrink-0">{question.post_count ? plural(question.post_count, 'reply', 'replies') : 'No replies'}</span>
                <span className="ml-auto shrink-0 pl-2">{timeAgo(question.created_at)}</span>
              </span>
            </span>
          </>
        )}
      </NavLink>
    </li>
  );
}

interface QuestionListProps {
  groups: { label: string; items: QuestionSummary[] }[] | null;
  filtered: boolean;
}

export default function QuestionList({ groups, filtered }: QuestionListProps) {
  if (!groups) {
    return (
      <div className="space-y-6 px-4 pt-3" aria-label="Loading questions">
        {[72, 54, 80, 63, 48].map((w) => (
          <div key={w} className="space-y-2">
            <div className="bone h-3.5" style={{ width: `${w}%` }} />
            <div className="bone h-3 w-2/5" />
          </div>
        ))}
      </div>
    );
  }
  if (groups.length === 0) {
    return (
      <p className="px-5 pt-6 text-ink-2">
        {filtered ? 'No question matches.' : 'No questions yet. The first one starts the board.'}
      </p>
    );
  }
  return (
    <div className="px-2 pb-6">
      {groups.map((group) => (
        <section key={group.label} className="mb-3">
          <h2 className="px-2.5 pb-1 pt-2 text-sm font-medium text-ink-3">{group.label}</h2>
          <ul>
            {group.items.map((q) => (
              <Row key={q.id} question={q} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
