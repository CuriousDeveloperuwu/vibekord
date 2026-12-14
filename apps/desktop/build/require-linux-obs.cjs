const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = ({ electronPlatformName }) => {
  if (electronPlatformName !== 'linux') return;

  const capture = path.join(__dirname, '../native/capture');
  execFileSync(
    'python3',
    [
      path.join(capture, 'verify-linux-package.py'),
      '--runtime-only',
      path.join(capture, 'runtime')
    ],
    { stdio: 'inherit' }
  );
};
