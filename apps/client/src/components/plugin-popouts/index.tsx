import { closePluginPopouts, usePluginPopouts } from '@/helpers/plugin-popouts';
import { memo, useEffect } from 'react';
import { PluginPopout } from './plugin-popout';

const PluginPopouts = memo(() => {
  const popouts = usePluginPopouts();

  useEffect(() => {
    // the windows would stay behind without anything that draws into them
    window.addEventListener('pagehide', closePluginPopouts);

    return () => {
      window.removeEventListener('pagehide', closePluginPopouts);
      closePluginPopouts();
    };
  }, []);

  // a live page is drawn into its window from where it has been all along
  const reloaded = popouts.filter(({ isLive }) => !isLive);

  return reloaded.map((popout) => (
    <PluginPopout key={popout.key} popout={popout} />
  ));
});

export { PluginPopouts };
