import { useCallback, useEffect, useRef, useState } from 'react';
import { useCourse } from '../lib/course';
import type { QuestionDetail } from '../lib/types';
import { useLive } from '../lib/useLive';
import { messageOf } from '../lib/utils';

const AI_POLL_MS = 2000;

/** One thread that stays current. `askedAt` is set when this reader has just posted the question. */
export function useThread(courseId: number, questionId: string, askedAt?: number) {
  const { api } = useCourse();
  const [question, setQuestion] = useState<QuestionDetail | null>(null);
  const [error, setError] = useState('');
  const [aiDeadline, setAiDeadline] = useState(askedAt ? askedAt + 90_000 : 0);
  const [, tick] = useState(0);

  const path = `/courses/${courseId}/questions/${questionId}`;
  const sent = useRef(0); // number of the last request
  const shown = useRef(0); // number of the request that the page shows

  // Responses can arrive in the wrong order. Show one only if no newer request already answered.
  const load = useCallback(async () => {
    const number = ++sent.current;
    try {
      const data = await api.get<QuestionDetail>(path);
      if (number > shown.current) {
        shown.current = number;
        setQuestion(data);
      }
      setError('');
    } catch (err) {
      setError(messageOf(err, 'The question did not load.'));
    }
  }, [api, path]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Change the thread. A load that started before the change ended is then out of date. */
  const change = useCallback(
    async (method: 'post' | 'patch', suffix: string, body?: unknown) => {
      const data = await api[method]<QuestionDetail>(`${path}${suffix}`, body);
      shown.current = ++sent.current;
      setQuestion(data);
    },
    [api, path]
  );

  const hasAi = question?.posts.some((p) => p.author_role === 'AI') ?? false;
  const waitingForAi = question?.status === 'OPEN' && !hasAi && Date.now() < aiDeadline;
  useLive(
    async () => {
      await load();
      tick((n) => n + 1); // checks the deadline again when the thread did not change
    },
    waitingForAi ? AI_POLL_MS : undefined
  );

  const askAi = useCallback(async () => {
    await api.post(`${path}/ai-answer`);
    setAiDeadline(Date.now() + 180_000);
  }, [api, path]);

  return { question, error, load, change, hasAi, waitingForAi, askAi };
}
