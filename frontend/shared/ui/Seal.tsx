import { cn } from '../lib/utils';

const RING = 'M17.9 13.6A7.75 7.75 0 1 1 18.2 8.4';
const CHECK = 'M9.6 11.6l4.3 4.9 7.6-9.1';

/**
 * The mark: a Q whose tail is a check. The logo uses it in ink. A verified answer uses it in green.
 * `draw` plays the drawing once, for the moment that the state changes.
 */
export default function Seal({ size = 20, draw, className }: { size?: number; draw?: boolean | 'slow'; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('shrink-0', draw && 'seal-draw', draw === 'slow' && 'seal-slow', className)}
    >
      <path d={RING} pathLength={1} />
      <path d={CHECK} pathLength={1} />
    </svg>
  );
}
