import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

// Keep the temporary file on the same filesystem for atomic replacement.
// A unique private directory avoids reusing an existing predictable .tmp file.
const writePrivateFile = (filePath: string, contents: string) => {
  const parent = dirname(filePath);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const tempDir = mkdtempSync(join(parent, '.vibekord-store-'));
  const tempPath = join(tempDir, 'store.json');

  try {
    writeFileSync(tempPath, contents, { flag: 'wx', mode: 0o600 });
    renameSync(tempPath, filePath);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
};

export { writePrivateFile };
