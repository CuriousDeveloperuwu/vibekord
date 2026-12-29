import { app } from 'electron';
import { spawn } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  realpathSync
} from 'node:fs';
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm
} from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import {
  canInstallArchPackage,
  installArchPackage,
  startAfterExit
} from './arch-package';
import type { TVerifiedAsset } from './desktop-release';
import { verifyUpdateFile } from './verified-download';

const appImage = () => {
  const path = process.env.APPIMAGE;
  if (!path || !isAbsolute(path)) return;
  try {
    const real = realpathSync(path);
    const stat = lstatSync(real);
    if (!stat.isFile() || stat.uid !== process.getuid?.()) return;
    accessSync(dirname(real), constants.W_OK);
    return real;
  } catch {
    return;
  }
};

const nsisDirectory = () => {
  if (process.platform !== 'win32') return;
  const dir = dirname(app.getPath('exe'));
  // MSI and portable installs do not have the electron-builder NSIS uninstaller.
  if (!existsSync(join(dir, 'Uninstall Vibekord.exe'))) return;
  return dir;
};

export const isNativeArchInstall = () =>
  app.isPackaged &&
  process.platform === 'linux' &&
  existsSync(join(process.resourcesPath, 'arch-package'));

export const supportsInAppInstall = () => {
  if (!app.isPackaged) return false;
  if (isNativeArchInstall()) return canInstallArchPackage();
  return process.platform === 'linux' ? !!appImage() : !!nsisDirectory();
};

const cacheRoot = () => join(app.getPath('userData'), 'verified-updates');

export const cleanOldUpdates = async () => {
  if (process.platform !== 'win32' && !isNativeArchInstall()) return;
  const root = cacheRoot();
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('pending-')) continue;
    const path = join(root, entry.name);
    const stat = await lstat(path).catch(() => undefined);
    if (stat?.isDirectory() && Date.now() - stat.mtimeMs > 24 * 60 * 60 * 1000)
      await rm(path, { recursive: true, force: true }).catch(() => undefined);
  }
};

export type TStagedUpdate = {
  directory: string;
  path: string;
  asset: TVerifiedAsset;
  target?: string;
  preserve?: boolean;
};

export const createUpdateStage = async (
  asset: TVerifiedAsset
): Promise<TStagedUpdate> => {
  if (!supportsInAppInstall())
    throw new Error('Installation type cannot update itself');
  const isAppImage = process.platform === 'linux' && !isNativeArchInstall();
  const target = isAppImage ? appImage() : undefined;
  if (isAppImage && !target) throw new Error('AppImage path unavailable');
  const root = target ? dirname(target) : cacheRoot();
  if (!target) await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(
    join(root, target ? '.vibekord-update-' : 'pending-')
  );
  // Asset name was derived from the exact selected desktop release.
  return { directory, path: join(directory, asset.name), asset, target };
};

export const discardUpdateStage = (stage: TStagedUpdate) =>
  stage.preserve
    ? Promise.resolve()
    : rm(stage.directory, { recursive: true, force: true });

export const installVerifiedUpdate = async (
  stage: TStagedUpdate,
  signal: AbortSignal
) => {
  // Check again at the actual execution boundary, not just at download time.
  await verifyUpdateFile(stage.path, stage.asset);
  signal.throwIfAborted();
  if (isNativeArchInstall() && !stage.target) {
    await installArchPackage(stage.path);
    await discardUpdateStage(stage).catch(() => undefined);
    startAfterExit(process.pid, process.argv.slice(1));
    app.quit();
    return;
  }
  if (
    process.platform === 'linux' &&
    stage.target &&
    appImage() === stage.target
  ) {
    const target = stage.target;
    const old = await lstat(target);
    const backup = join(stage.directory, 'previous.AppImage');
    // Keep a rollback copy in the private same-filesystem staging directory.
    await link(target, backup).catch(() =>
      copyFile(target, backup, constants.COPYFILE_EXCL)
    );
    try {
      await chmod(stage.path, old.mode & 0o777);
      signal.throwIfAborted();
      await rename(stage.path, target);
      stage.preserve = true;
      try {
        app.relaunch({ execPath: target, args: process.argv.slice(1) });
      } catch (error) {
        await rename(backup, target);
        stage.preserve = false;
        throw error;
      }
    } catch (error) {
      if (!stage.preserve)
        await rm(backup, { force: true }).catch(() => undefined);
      throw error;
    }
    // Leave the previous AppImage available if the new version fails to boot.
    app.quit();
    return;
  }
  const installDir = nsisDirectory();
  if (process.platform === 'win32' && installDir && !stage.target) {
    signal.throwIfAborted();
    // Standard electron-builder NSIS upgrade switches. No shell, no elevation
    // workaround, no unattended execution; the user has confirmed installation.
    await new Promise<void>((resolve, reject) => {
      const child = spawn(stage.path, ['--updated', '--force-run'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
    app.quit();
    return;
  }
  throw new Error('Installation type changed');
};
