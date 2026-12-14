const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = ({ electronPlatformName }) => {
  const verifier = {
    linux: 'verify-linux-package.py',
    win32: 'verify-windows-package.py'
  }[electronPlatformName];
  if (!verifier) return;

  const capture = path.join(__dirname, '../native/capture');
  execFileSync(
    electronPlatformName === 'win32' ? 'python' : 'python3',
    [
      path.join(capture, verifier),
      '--runtime-only',
      path.join(capture, 'runtime')
    ],
    { stdio: 'inherit' }
  );
};
