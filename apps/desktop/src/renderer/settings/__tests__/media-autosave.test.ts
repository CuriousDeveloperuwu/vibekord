import { createDefaultGlobalMediaPreferences } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { createMediaAutosave } from '../media-autosave';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
describe('desktop media autosave', () => {
  test('coalesces slider edits and preserves changes across sections', async () => {
    const writes: number[] = [];
    const release: (() => void)[] = [];
    const queue = createMediaAutosave(
      createDefaultGlobalMediaPreferences(),
      async (draft) => {
        writes.push(draft.devices.screenFramerate);
        await new Promise<void>((resolve) => release.push(resolve));
      }
    );
    for (const fps of [31, 32, 90])
      queue.update((draft) => ({
        ...draft,
        devices: { ...draft.devices, screenFramerate: fps }
      }));
    queue.update((draft) => ({
      ...draft,
      preferredDevices: { ...draft.preferredDevices, microphone: 'USB mic' }
    }));
    expect(writes).toEqual([31]);
    release.shift()!();
    await tick();
    expect(writes).toEqual([31, 90]);
    release.shift()!();
    await tick();
    expect(queue.getSnapshot().draft.preferredDevices.microphone).toBe(
      'USB mic'
    );
    expect(queue.getSnapshot().pending).toBe(false);
  });
  test('keeps unsaved data and retries a failed write', async () => {
    let fail = true;
    const queue = createMediaAutosave(
      createDefaultGlobalMediaPreferences(),
      async () => {
        if (fail) throw new Error('disk');
      }
    );
    queue.update((draft) => ({
      ...draft,
      devices: { ...draft.devices, screenFramerate: 90 }
    }));
    await tick();
    expect(queue.getSnapshot().error).not.toBeNull();
    expect(queue.getSnapshot().draft.devices.screenFramerate).toBe(90);
    fail = false;
    queue.retry();
    await tick();
    expect(queue.getSnapshot().error).toBeNull();
  });
});
