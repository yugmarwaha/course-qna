import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

/** The way back to the list on a phone. A wide screen always shows the list. */
export default function BackLink() {
  return (
    <Link to="/questions" className="mb-5 inline-flex items-center gap-1.5 font-medium text-ink-2 hover:text-ink lg:hidden">
      <ArrowLeft size={17} aria-hidden="true" /> Questions
    </Link>
  );
}
