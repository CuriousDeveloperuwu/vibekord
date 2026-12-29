import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';

const PKEXEC = '/usr/bin/pkexec';
const PACMAN = '/usr/bin/pacman';
const VIBEKORD = '/usr/bin/vibekord';

// pkexec returns this when the user closes the password dialog
const DISMISSED_EXIT_CODE = 126;

class InstallDismissedError extends Error {}

const canInstallArchPackage = () => {
  try {
    accessSync(PKEXEC, constants.X_OK);
    accessSync(PACMAN, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const installArchPackage = (path: string, pkexec = PKEXEC) =>
  new Promise<void>((resolve, reject) => {
    // the system asks for the password, the app never sees it
    const child = spawn(pkexec, [PACMAN, '-U', '--noconfirm', '--', path], {
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let output = '';

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      output = (output + chunk).slice(-2000);
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve();
      else if (code === DISMISSED_EXIT_CODE)
        reject(new InstallDismissedError());
      else reject(new Error(`pacman exited with ${code}: ${output.trim()}`));
    });
  });

// pacman replaced the files of the running app, so Electron cannot relaunch itself. The new
// version starts once this process and its single instance lock are gone.
const startAfterExit = (pid: number, args: string[], executable = VIBEKORD) => {
  const script =
    'pid=$1; shift; while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done; exec "$@"';

  spawn('/bin/sh', ['-c', script, 'sh', String(pid), executable, ...args], {
    cwd: '/',
    detached: true,
    stdio: 'ignore'
  })
    .on('error', () => undefined)
    .unref();
};

export {
  canInstallArchPackage,
  installArchPackage,
  InstallDismissedError,
  startAfterExit
};
