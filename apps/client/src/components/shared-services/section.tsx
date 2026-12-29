import { memo, type ReactNode } from 'react';

type TSectionProps = {
  title: string;
  children: ReactNode;
};

const Section = memo(({ title, children }: TSectionProps) => (
  <section className="space-y-3">
    <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
    {children}
  </section>
));

export { Section };
