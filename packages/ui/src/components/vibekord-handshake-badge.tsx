import { BadgeCheck } from 'lucide-react';

const VibekordHandshakeBadge = () => (
  <span
    className="inline-flex shrink-0"
    role="img"
    aria-label="Vibekord Server"
    title="Vibekord Server"
  >
    <BadgeCheck aria-hidden="true" className="size-4 fill-sky-500 text-white" />
  </span>
);

export { VibekordHandshakeBadge };
