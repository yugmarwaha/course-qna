import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import type { QuestionDetail } from '../lib/types';
import { messageOf, plural } from '../lib/utils';
import Button from '../ui/Button';
import { LoadError } from '../ui/Page';
import RichText from '../ui/RichText';
import { toast } from '../ui/toast';
import BackLink from './BackLink';
import { useBoard } from './Board';
import PostView, { Time } from './PostView';
import Reply from './Reply';
import { useThread } from './useThread';

const COLUMN = 'mx-auto max-w-[720px] px-5 pb-16 pt-5 sm:px-10 lg:pt-12';

export default function Thread() {
  const { id = '' } = useParams();
  // The key gives every question its own draft and its own timers.
  return <OpenThread key={id} id={id} />;
}

function OpenThread({ id }: { id: string }) {
  const { courseId, isStaff, refresh } = useBoard();
  const askedAt = (useLocation().state as { askedAt?: number } | null)?.askedAt;
  const { question, error, load, change, hasAi, waitingForAi, askAi } = useThread(courseId, id, askedAt);
  const [busy, setBusy] = useState(false);
  const fresh = useFresh(question);
  const waited = useRef(false);
  waited.current ||= waitingForAi;

  async function act(action: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    try {
      await action();
      void refresh();
    } catch (err) {
      toast(messageOf(err, fallback), 'failed');
    } finally {
      setBusy(false);
    }
  }

  if (!question) {
    return (
      <div className={COLUMN}>
        <BackLink />
        {error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : (
          <div className="space-y-4" aria-label="Loading question">
            <div className="bone h-7 w-3/4" />
            <div className="bone h-3.5 w-1/4" />
            <div className="bone h-3.5" />
            <div className="bone h-3.5 w-5/6" />
          </div>
        )}
      </div>
    );
  }

  const isOpen = question.status === 'OPEN';
  const replies = question.posts.length;
  return (
    <article className={COLUMN}>
      <BackLink />
      <div className="flex items-start justify-between gap-6">
        <h1 className="min-w-0 text-title font-semibold tracking-tight [overflow-wrap:anywhere]">{question.title}</h1>
        {isStaff && (
          <Button
            look="quiet"
            size="sm"
            disabled={busy}
            onClick={() => act(() => change('post', isOpen ? '/close' : '/reopen'), 'The thread did not change. Try again.')}
          >
            {isOpen ? 'Close thread' : 'Reopen'}
          </Button>
        )}
      </div>
      <p className="mt-2 text-ink-2">
        <span className="font-medium text-ink">{question.author.display_name}</span>
        {question.categories.length > 0 && <> in {question.categories.map((c) => c.name).join(', ')}</>}{' '}
        <Time iso={question.created_at} />
      </p>
      <div className="mt-6">
        <RichText text={question.body} />
      </div>

      {(replies > 0 || !waitingForAi) && (
        <h2 className="mb-3 mt-10 text-sm font-medium text-ink-3">
          {replies ? plural(replies, 'reply', 'replies') : 'No replies yet'}
        </h2>
      )}
      <ol>
        {question.posts.map((post) => (
          <PostView
            key={post.id}
            post={post}
            isNew={fresh.posts.has(post.id)}
            justVerified={fresh.verified.has(post.id)}
            action={
              isStaff &&
              post.kind === 'ANSWER' && (
                <Button
                  look={post.is_accepted ? 'plain' : 'quiet'}
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    act(
                      () => change('patch', `/posts/${post.id}/accept`, { is_accepted: !post.is_accepted }),
                      'The answer did not change. Try again.'
                    )
                  }
                >
                  {post.is_accepted ? 'Remove verification' : 'Verify answer'}
                </Button>
              )
            }
          />
        ))}
      </ol>

      {waitingForAi && (
        <p role="status" className="mt-6 border-t border-line py-7 font-medium">
          <span className="reading">Reading the course materials for an answer</span>
        </p>
      )}
      {isOpen && !hasAi && !waitingForAi && (isStaff || waited.current) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-5">
          <p className="text-ink-2">
            {waited.current
              ? 'The assistant has no answer from the course materials. A person needs to reply.'
              : 'The assistant has not answered this question.'}
          </p>
          {isStaff && (
            <Button look="quiet" size="sm" disabled={busy} onClick={() => act(askAi, 'The assistant is not available.')}>
              Ask the assistant
            </Button>
          )}
        </div>
      )}

      {isOpen ? (
        <Reply
          send={async (kind, body) => {
            await change('post', '/posts', { kind, body });
            void refresh();
          }}
        />
      ) : (
        <p className="border-t border-line py-6 text-ink-2">
          {question.closed_by ? `${question.closed_by.display_name} closed this thread.` : 'This thread is closed.'}{' '}
          {isStaff ? 'Reopen it to add a reply.' : 'Post a new question if you still need help.'}
        </p>
      )}
    </article>
  );
}

/** The posts that arrived, and the answers that were verified, after the thread opened. */
function useFresh(question: QuestionDetail | null) {
  const first = useRef<{ posts: Set<number>; verified: Set<number> } | null>(null);
  if (question && !first.current) {
    first.current = {
      posts: new Set(question.posts.map((p) => p.id)),
      verified: new Set(question.posts.filter((p) => p.is_accepted).map((p) => p.id)),
    };
  }
  // An answer that loses its seal can get it again. The seal then draws again.
  useEffect(() => {
    question?.posts.forEach((p) => {
      if (!p.is_accepted) first.current?.verified.delete(p.id);
    });
  }, [question]);

  const posts = question?.posts ?? [];
  return {
    posts: new Set(posts.filter((p) => !first.current?.posts.has(p.id)).map((p) => p.id)),
    verified: new Set(posts.filter((p) => p.is_accepted && !first.current?.verified.has(p.id)).map((p) => p.id)),
  };
}
