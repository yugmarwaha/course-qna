import { Fragment, type ReactNode } from 'react';

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g;

function link(href: string, text: string, key: number) {
  return (
    <a
      key={key}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-ink-3 underline-offset-[3px] hover:decoration-ink"
    >
      {text}
    </a>
  );
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    out.push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) {
      out.push(
        <code key={at} className="rounded bg-ink/[0.07] px-1 py-0.5 font-mono text-[0.88em]">
          {m[1].slice(1, -1)}
        </code>
      );
    } else if (m[2]) out.push(<strong key={at}>{m[2].slice(2, -2)}</strong>);
    else if (m[4]) out.push(link(m[4], m[3], at));
    else out.push(link(m[5], m[5], at));
  }
  out.push(text.slice(at));
  return out;
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

function block(lines: string[], key: number): ReactNode {
  const marker = lines.every((l) => BULLET.test(l)) ? BULLET : lines.every((l) => NUMBER.test(l)) ? NUMBER : null;
  if (marker) {
    const items = lines.map((l, i) => <li key={i}>{inline(l.replace(marker, ''))}</li>);
    return marker === BULLET ? (
      <ul key={key} className="list-disc space-y-1 pl-5 marker:text-ink-3">
        {items}
      </ul>
    ) : (
      <ol key={key} start={parseInt(lines[0], 10)} className="list-decimal space-y-1 pl-5 marker:text-ink-3">
        {items}
      </ol>
    );
  }
  return (
    <p key={key}>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {inline(l)}
        </Fragment>
      ))}
    </p>
  );
}

/** Split text into runs of lines: a list starts a new block even without an empty line before it. */
function paragraphs(text: string): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  let kind = '';
  for (const line of text.split('\n')) {
    const next = !line.trim() ? '' : BULLET.test(line) ? 'bullet' : NUMBER.test(line) ? 'number' : 'text';
    if (next !== kind && current.length) {
      blocks.push(current);
      current = [];
    }
    kind = next;
    if (next) current.push(line);
  }
  if (current.length) blocks.push(current);
  return blocks;
}

/** Shows the text of a post: a small part of Markdown, built as React elements and never as HTML. */
export default function RichText({ text }: { text: string }) {
  // The odd parts are the insides of ``` fences.
  const parts = text.replace(/\r\n/g, '\n').split(/^```[^\n]*\n?/m);
  return (
    <div className="space-y-3 break-words text-read">
      {parts.map((part, i) =>
        i % 2 ? (
          <pre key={i} className="overflow-x-auto rounded-md bg-pane px-4 py-3 font-mono text-sm leading-relaxed">
            {part.replace(/\n$/, '')}
          </pre>
        ) : (
          <Fragment key={i}>{paragraphs(part).map(block)}</Fragment>
        )
      )}
    </div>
  );
}
