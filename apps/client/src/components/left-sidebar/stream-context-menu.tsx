import {
  PluginMenuItems,
  type TPluginMenu
} from '@/components/context-menus/plugin-menu';
import { UserAvatar } from '@/components/user-avatar';
import { RpsMenu } from '@/components/voice-minigames';
import { useStreamVolumeControl } from '@/components/voice-provider/hooks/use-stream-volume-control';
import { MAX_STREAM_VOLUME } from '@/helpers/stream-volume';
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Slider
} from '@sharkord/ui';
import { Monitor, Router, Volume2, VolumeX } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

type TUserContextMenuProps = {
  type: 'user' | 'screen';
  menu?: TPluginMenu;
  userId: number;
  name: string;
};

type TExternalContextMenuProps = {
  type: 'external';
  pluginId: string;
  streamKey: string;
  title: string;
  avatarUrl?: string;
};

type TStreamContextMenuProps = {
  children: ReactNode;
  asChild?: boolean;
  disabled?: boolean;
} & (TUserContextMenuProps | TExternalContextMenuProps);

const StreamContextMenu = (props: TStreamContextMenuProps) => {
  const { t } = useTranslation('sidebar');
  const [portalContainer, setPortalContainer] = useState<HTMLElement>();

  const { volume, isMuted, setVolume, toggleMute } = useStreamVolumeControl(
    props.type === 'external'
      ? {
          type: 'external',
          pluginId: props.pluginId,
          streamKey: props.streamKey
        }
      : { type: props.type, userId: props.userId }
  );

  const header = useMemo(() => {
    if (props.type !== 'external') {
      return (
        <>
          <UserAvatar
            userId={props.userId}
            className="h-6 w-6"
            showUserPopover={false}
            showStatusBadge={false}
          />
          <span className="text-sm truncate flex-1">{props.name}</span>
          {props.type === 'screen' && <Monitor className="size-4 shrink-0" />}
        </>
      );
    }

    return (
      <>
        {props.avatarUrl ? (
          <img
            src={props.avatarUrl}
            alt={props.title}
            className="h-6 w-6 rounded object-cover"
          />
        ) : (
          <Router className="h-6 w-6 text-muted-foreground" />
        )}
        <span className="text-sm truncate flex-1">{props.title}</span>
      </>
    );
  }, [props]);

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) return;
        const fullscreen = document.fullscreenElement;
        setPortalContainer(
          fullscreen instanceof HTMLElement ? fullscreen : undefined
        );
      }}
    >
      <ContextMenuTrigger asChild={props.asChild} disabled={props.disabled}>
        {props.children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-64" container={portalContainer}>
        <div className="px-3 py-3">
          <div className="flex items-center gap-2 mb-3">
            {header}
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleMute}
              className="h-6 w-6 p-0"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-muted-foreground" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </Button>
          </div>

          <Slider
            value={[volume]}
            onValueChange={([val]) => setVolume(val ?? 0)}
            min={0}
            max={MAX_STREAM_VOLUME}
            step={1}
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {props.type === 'user'
                ? t('userVolume')
                : t('streamVolume', { defaultValue: 'Stream volume' })}
            </span>
            <span className="text-xs text-muted-foreground">{volume}%</span>
          </div>
          {props.type === 'user' && <RpsMenu userId={props.userId} />}
        </div>
        {props.type === 'user' && props.menu && (
          <PluginMenuItems menu={props.menu} />
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

export { StreamContextMenu };
