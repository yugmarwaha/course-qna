import type { ReactNode } from 'react';
import type { Citation, Post } from '../lib/types';
import { cn, fullTime, timeAgo } from '../lib/utils';
import RichText from '../ui/RichText';
import Seal from '../ui/Seal';

export function Time({ iso }: { iso: string }) {
  const time = timeAgo(iso);
  return (
    <time dateTime={iso} title={fullTime(iso)} className="text-ink-3">
      {/\d[mhd]$/.test(time) ? `${time} ago` : time}
    </time>
  );
}

/** A citation is a link only for http and https. Anything else is plain text. */
function Sources({ citations }: { citations: Citation[] }) {
  if (!citations?.length) return null;
  return (
    <div className="mt-4 text-sm">
      <h3 className="font-medium text-ink-2">Sources</h3>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5 marker:text-ink-3">
        {citations.map((c) => (
          <li key={c.url}>
            {/^https?:\/\//i.test(c.url) ? (
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium underline decoration-ink-3 underline-offset-[3px] hover:decoration-ink"
              >
                {c.label}
              </a>
            ) : (
              c.label
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

interface PostViewProps {
  post: Post;
  /** The post appeared while the reader was on the page. */
  isNew: boolean;
  /** The answer was verified while the reader was on the page. */
  justVerified: boolean;
  action?: ReactNode;
}

export default function PostView({ post, isNew, justVerified, action }: PostViewProps) {
  const isAi = post.author_role === 'AI';
  const kind = post.kind === 'ANSWER' ? 'Answer' : 'Follow-up';
  return (
    <li className={cn('border-t border-line py-7', isNew && 'arrive')}>
      <article aria-label={`${kind} by ${isAi ? 'the course assistant' : post.author.display_name}`}>
        <header className="mb-3 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{isAi ? 'Course assistant' : post.author.display_name}</span>
          {isAi && <span className="text-ink-2">AI-generated</span>}
          {post.author_role === 'STAFF' && <span className="text-ink-2">Staff</span>}
          {post.kind === 'FOLLOWUP' && <span className="text-ink-2">Follow-up</span>}
          <Time iso={post.created_at} />
          <span className="ml-auto">{action}</span>
        </header>
        <RichText text={post.body} />
        <Sources citations={post.citations} />
        {post.is_accepted && (
          <p
            className={cn(
              'mt-5 inline-flex items-center gap-2 rounded-md bg-ok-soft py-1.5 pl-2.5 pr-3 text-sm font-medium text-ok',
              justVerified && 'arrive'
            )}
          >
            <Seal size={18} draw={justVerified} />
            Verified{post.accepted_by && ` by ${post.accepted_by.display_name}`}
          </p>
        )}
      </article>
    </li>
  );
}
