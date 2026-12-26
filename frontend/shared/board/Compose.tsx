import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useMatch, useNavigate } from 'react-router-dom';
import { useCourse } from '../lib/course';
import type { QuestionDetail } from '../lib/types';
import { isSendKey } from '../lib/useShortcuts';
import { messageOf } from '../lib/utils';
import Button from '../ui/Button';
import { Chip, GrowingText } from '../ui/fields';
import Seal from '../ui/Seal';
import BackLink from './BackLink';
import { useBoard } from './Board';
import { similarQuestions } from './questions';

export default function Compose() {
  const { api, course } = useCourse();
  const { courseId, isStaff, topics, questions, refresh } = useBoard();
  const onPurpose = useMatch('/questions/new') !== null;
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [error, setError] = useState('');
  const submission = useRef<{ payload: string; id: string }>();
  const [busy, setBusy] = useState(false);

  const similar = useMemo(() => similarQuestions(title, questions ?? []), [title, questions]);
  const missing = !title.trim() ? 'a title' : !body.trim() ? 'some details' : picked.length === 0 ? 'a topic' : '';

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (missing || busy) return;
    setBusy(true);
    setError('');
    try {
      const draft = { title: title.trim(), body, category_ids: picked };
      const payload = JSON.stringify([courseId, draft]);
      // A lost response may follow a successful commit. Retry that draft with
      // the same ID. Edits and newly mounted composers get independent IDs.
      if (submission.current?.payload !== payload) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        submission.current = { payload, id };
      }
      const question = await api.post<QuestionDetail>(`/courses/${courseId}/questions`, {
        ...draft,
        submission_id: submission.current.id,
      });
      void refresh();
      navigate(`/questions/${question.id}`, { replace: onPurpose });
    } catch (err) {
      setError(messageOf(err, 'The question was not posted. Try again.'));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={send}
      onKeyDown={(e) => isSendKey(e) && void send()}
      className="mx-auto max-w-[720px] px-5 pb-16 pt-5 sm:px-10 lg:pt-12"
    >
      <BackLink />
      <h1 className="font-medium text-ink-3">
        {isStaff ? 'New question in' : 'Ask'} {course?.name}
      </h1>
      <GrowingText
        rows={1}
        value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isSendKey(e)) e.preventDefault();
        }}
        maxLength={255}
        autoFocus={onPurpose}
        placeholder="What do you want to know?"
        aria-label="Title"
        className="bare mt-3 text-title font-semibold tracking-tight"
      />

      {similar.length > 0 && (
        <section className="arrive mt-5 rounded-md bg-pane px-4 py-3" aria-label="Already asked">
          <h2 className="text-sm font-medium text-ink-2">Already asked</h2>
          <ul className="mt-1">
            {similar.map((q) => (
              <li key={q.id}>
                <Link to={`/questions/${q.id}`} className="flex items-start gap-2 py-1.5 font-medium underline-offset-4 hover:underline">
                  <span className="min-w-0 flex-1">{q.title}</span>
                  {q.has_accepted_answer && (
                    <span className="flex shrink-0 items-center gap-1 text-sm text-ok">
                      <Seal size={15} /> Verified
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <GrowingText
        rows={6}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={10000}
        placeholder="Say what you tried and where you are stuck. Put code between ``` lines."
        aria-label="Details"
        className="bare mt-5 text-read"
      />

      <div className="mt-6 border-t border-line pt-5">
        {topics.length === 0 ? (
          <p className="text-ink-2">
            {isStaff ? (
              <>
                A question needs a topic, and this course has none.{' '}
                <Link to="/categories" className="font-medium text-ink underline underline-offset-4">
                  Add a topic
                </Link>
              </>
            ) : (
              'A question needs a topic, and this course has none yet. Ask the course staff to add one.'
            )}
          </p>
        ) : (
          <div role="group" aria-labelledby="topics-label" className="flex flex-wrap gap-2">
            <p id="topics-label" className="w-full text-sm font-medium text-ink-2">
              Topic
            </p>
            {topics.map((t) => (
              <Chip
                key={t.id}
                on={picked.includes(t.id)}
                onToggle={() => setPicked((p) => (p.includes(t.id) ? p.filter((id) => id !== t.id) : [...p, t.id]))}
              >
                {t.name}
              </Chip>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-bad">
            {error}
          </p>
        )}
        <div className="mt-6 flex items-center gap-4">
          <Button type="submit" disabled={Boolean(missing) || busy}>
            {busy ? 'Posting' : 'Post question'}
          </Button>
          {missing && (title || body) && <p className="text-sm text-ink-3">Add {missing} to post.</p>}
        </div>
      </div>
    </form>
  );
}
