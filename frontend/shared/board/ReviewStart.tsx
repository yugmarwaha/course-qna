import { Link } from 'react-router-dom';
import { buttonClass } from '../ui/Button';
import Seal from '../ui/Seal';
import { useBoard } from './Board';
import { needsAnswer } from './questions';

/** What staff see before they open a question: how much is left, and the best place to start. */
export default function ReviewStart() {
  const { questions } = useBoard();
  if (!questions) return null;
  const waiting = questions.filter(needsAnswer);
  const oldest = waiting[waiting.length - 1];

  return (
    <div className="grid h-full place-items-center px-10">
      <div className="w-full max-w-sm">
        {oldest ? (
          <>
            <h1 className="text-title font-semibold tracking-tight">
              {waiting.length} {waiting.length === 1 ? 'question needs' : 'questions need'} a verified answer
            </h1>
            <Link to={`/questions/${oldest.id}`} className={`${buttonClass()} mt-6`}>
              Start with the oldest
            </Link>
          </>
        ) : (
          <>
            <Seal size={48} draw className="text-ok" />
            <p className="mt-4 text-lead font-semibold">
              {questions.length ? 'Every open question has a verified answer.' : 'No questions yet.'}
            </p>
          </>
        )}
        <dl className="mt-10 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-ink-3">
          {[
            ['J  K', 'Next and previous question'],
            ['/', 'Search'],
            ['C', 'New question'],
          ].map(([keys, what]) => (
            <div key={keys} className="contents">
              <dt className="font-mono text-ink-2">{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
