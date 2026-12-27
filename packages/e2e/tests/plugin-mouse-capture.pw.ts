import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';

const source = readFileSync(
  new URL('../../plugin-sdk/src/capture-mouse.ts', import.meta.url),
  'utf8'
);
const { outputText } = transpileModule(source, {
  compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ESNext }
});

test('plugin captures the mouse and held Escape leaves plugin fullscreen', async ({
  page
}) => {
  await page.route('http://localhost/plugin-capture**', async (route) => {
    const request = route.request();
    if (request.url().endsWith('.js')) {
      await route.fulfill({
        contentType: 'text/javascript',
        body: outputText
      });
      return;
    }

    await route.fulfill({
      contentType: 'text/html',
      body: `
        <button id="surface">Capture</button>
        <button id="fullscreen">Fullscreen</button>
        <button id="release">Release</button>
        <script type="module">
          import { captureMouse } from '/plugin-capture.js';
          const surface = document.querySelector('#surface');
          const release = document.querySelector('#release');
          surface.onclick = async () => { release.onclick = await captureMouse(surface); };
          document.querySelector('#fullscreen').onclick = () => surface.requestFullscreen();
        </script>
      `
    });
  });
  await page.goto('http://localhost/plugin-capture');

  const surface = page.getByRole('button', { name: 'Capture' });
  const pointerLocked = () =>
    page.evaluate(() => !!document.pointerLockElement);
  const fullscreen = () => page.evaluate(() => !!document.fullscreenElement);

  await surface.click();
  await expect.poll(pointerLocked).toBe(true);
  await page.getByRole('button', { name: 'Release' }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
  await expect.poll(pointerLocked).toBe(false);

  await page.getByRole('button', { name: 'Fullscreen' }).click();
  await expect.poll(fullscreen).toBe(true);
  await surface.click();
  await expect.poll(pointerLocked).toBe(true);

  await page.clock.install();
  await page.keyboard.press('Escape');
  await page.clock.fastForward(800);
  expect(await pointerLocked()).toBe(true);
  expect(await fullscreen()).toBe(true);

  await page.keyboard.down('Escape');
  await page.clock.fastForward(800);
  await expect.poll(pointerLocked).toBe(false);
  await expect.poll(fullscreen).toBe(false);
  await page.keyboard.up('Escape');
});
