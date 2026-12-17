import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  isNativeCaptureCancelled,
  NATIVE_CAPTURE_CANCELLED
} from '../native-capture';

test('only explicit cancellations are silent across the Electron bridge', () => {
  assert.equal(
    isNativeCaptureCancelled(new Error(NATIVE_CAPTURE_CANCELLED)),
    true
  );
  assert.equal(
    isNativeCaptureCancelled(
      new Error(
        'Error invoking remote method: Error: ' + NATIVE_CAPTURE_CANCELLED
      )
    ),
    true
  );
  assert.equal(
    isNativeCaptureCancelled(
      new Error(
        'Error invoking remote method: Error: Native OBS capture cancelled'
      )
    ),
    true
  );
  assert.equal(
    isNativeCaptureCancelled(
      new Error('Native OBS capture cancelled or failed to start')
    ),
    false
  );
  assert.equal(
    isNativeCaptureCancelled(new Error('Native OBS capture failed to start')),
    false
  );
  assert.equal(
    isNativeCaptureCancelled(new Error('VIBEKORD_NATIVE_NO_HARDWARE_ENCODER')),
    false
  );
  assert.equal(isNativeCaptureCancelled(NATIVE_CAPTURE_CANCELLED), false);
});
