import type { TSharedServicePort } from '@sharkord/shared';
import { ServiceIcon } from '@sharkord/ui';
import { memo, type ReactNode } from 'react';

const formatPorts = (ports: TSharedServicePort[]) =>
  ports
    .map(({ protocol, port }) => `${protocol.toUpperCase()} ${port}`)
    .join(', ');

const formatGamePort = (ports: TSharedServicePort[]) =>
  formatPorts(ports.slice(0, 1));

type TServiceRowProps = {
  name: string;
  game?: string;
  details: string[];
  children: ReactNode;
};

const ServiceRow = memo(
  ({ name, game, details, children }: TServiceRowProps) => (
    <li className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
      <ServiceIcon game={game} className="h-10 w-10" />
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-medium">{name}</h3>
        {details.map((detail) => (
          <p key={detail} className="truncate text-xs text-muted-foreground">
            {detail}
          </p>
        ))}
      </div>
      {children}
    </li>
  )
);

export { formatGamePort, formatPorts, ServiceRow };
