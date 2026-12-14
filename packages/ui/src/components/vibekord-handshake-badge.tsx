type TVibekordHandshakeBadgeProps = {
  iconSrc: string;
};

const VibekordHandshakeBadge = ({ iconSrc }: TVibekordHandshakeBadgeProps) => (
  <span
    className="inline-flex shrink-0"
    role="img"
    aria-label="Vibekord Server"
    title="Vibekord Server"
  >
    <img src={iconSrc} alt="" className="size-4 object-contain" />
  </span>
);

export { VibekordHandshakeBadge };
