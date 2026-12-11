import { describe, expect, test } from 'bun:test';
import { collectTransferFiles } from '../collect-transfer-files';

const screenshot = new File(['image'], 'screenshot.png', { type: 'image/png' });
const transfer = (items: unknown[], files: File[]) =>
  ({ items, files }) as unknown as DataTransfer;

describe('collectTransferFiles', () => {
  test('reads clipboard images without duplicating FileList entries', () => {
    expect(
      collectTransferFiles(
        transfer(
          [{ kind: 'string' }, { kind: 'file', getAsFile: () => screenshot }],
          [screenshot]
        )
      )
    ).toEqual([screenshot]);
  });

  test('falls back when the drag item list is empty', () => {
    expect(collectTransferFiles(transfer([], [screenshot]))).toEqual([
      screenshot
    ]);
  });

  test('falls back when a file item cannot be resolved', () => {
    expect(
      collectTransferFiles(
        transfer([{ kind: 'file', getAsFile: () => null }], [screenshot])
      )
    ).toEqual([screenshot]);
  });

  test('leaves text-only paste and unavailable clipboard alone', () => {
    expect(collectTransferFiles(transfer([{ kind: 'string' }], []))).toEqual(
      []
    );
    expect(collectTransferFiles(null)).toEqual([]);
  });
});
