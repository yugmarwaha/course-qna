import { useCallback, useEffect, useRef, useState } from 'react';
import { useCourse } from '../lib/course';
import type { QuestionDetail } from '../lib/types';
import { useLive } from '../lib/useLive';
import { messageOf } from '../lib/utils';

const AI_POLL_MS = 2000;

/** One thread that stays current. */
export function useThread(courseId: number, questionId: string) {
  const { api } = useCourse();
  const [question, setQuestion] = useState<QuestionDetail | null>(null);
  const [error, setError] = useState('');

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
  const waitingForAi = question?.status === 'OPEN' && !hasAi && question.ai_answering;
  useLive(load, waitingForAi ? AI_POLL_MS : undefined);

  const askAi = useCallback(async () => {
    await api.post(`${path}/ai-answer`);
    await load();
  }, [api, path, load]);

  return { question, error, load, change, hasAi, waitingForAi, askAi };
}
