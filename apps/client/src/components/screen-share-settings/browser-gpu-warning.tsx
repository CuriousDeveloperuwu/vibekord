import { isDesktopApp } from '@/helpers/is-desktop-app';
import { Info } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const hasSoftwareRenderer = (): boolean => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl');
  if (!gl) return false; // Unavailable/blocked is not proof of software rendering.

  try {
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    if (!extension) return false;

    const renderer = String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL));
    return /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(
      renderer
    );
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
};

const BrowserGpuWarning = memo(() => {
  const { t } = useTranslation('settings');
  const [softwareRendering, setSoftwareRendering] = useState(false);

  useEffect(() => {
    if (isDesktopApp()) return;

    try {
      setSoftwareRendering(hasSoftwareRenderer());
    } catch {
      // Privacy protections and unavailable WebGL leave the result unknown.
    }
  }, []);

  if (!softwareRendering) return null;

  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <p>
        {t('browserSoftwareRendering', {
          defaultValue:
            'Your browser appears to use software rendering. Check that hardware acceleration is enabled and restart your browser. This may affect screen sharing; video encoding is checked separately.'
        })}
      </p>
    </div>
  );
});

export { BrowserGpuWarning };
