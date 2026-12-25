import type { QuestionSummary } from '../lib/types';
import { parseTime } from '../lib/utils';

export type StateFilter = 'all' | 'needs' | 'closed';

export function needsAnswer(q: QuestionSummary) {
  return q.status === 'OPEN' && !q.has_accepted_answer;
}

export function matchesState(q: QuestionSummary, state: StateFilter) {
  if (state === 'needs') return needsAnswer(q);
  if (state === 'closed') return q.status === 'CLOSED';
  return true;
}

/** Group a list that is sorted from new to old under "Today", "This week" and so on. */
export function groupByDay(questions: QuestionSummary[]) {
  const today = new Date().setHours(0, 0, 0, 0);
  const DAY = 86_400_000;
  const groups: { label: string; items: QuestionSummary[] }[] = [];
  for (const q of questions) {
    const at = parseTime(q.created_at).getTime();
    const label =
      at >= today ? 'Today' : at >= today - DAY ? 'Yesterday' : at >= today - 6 * DAY ? 'This week' : 'Earlier';
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(q);
    else groups.push({ label, items: [q] });
  }
  return groups;
}

const COMMON = new Set(
  'about after also and any are but can did does for from get has have how into not our should some than that the their them then there they this was were what when where which who why will with would you your'.split(' ')
);

function keywords(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((w) => w.length > 2 && !COMMON.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')));
}

/** Questions whose title shares at least half of the important words of the draft, best first. */
export function similarQuestions(draft: string, questions: QuestionSummary[], limit = 3) {
  const wanted = keywords(draft);
  if (wanted.size === 0) return [];
  return questions
    .map((question) => {
      const title = keywords(question.title);
      const shared = [...wanted].filter((w) => title.has(w)).length;
      return { question, shared, score: shared / wanted.size };
    })
    .filter(({ shared, score }) => score >= 0.5 && (shared >= 2 || wanted.size === 1))
    .sort((a, b) => b.score - a.score || Number(b.question.has_accepted_answer) - Number(a.question.has_accepted_answer))
    .slice(0, limit)
    .map(({ question }) => question);
}
