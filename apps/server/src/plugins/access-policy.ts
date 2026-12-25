import type { Permission, TPluginAccessPolicy } from '@sharkord/shared';

// `requires` was replaced by `requiresNativePermission` in SDK v3
const REQUIRES_REMOVED_IN = 3;

// ignoring `requires` would leave what it guards open to everyone, so it is either read
// or refused
const resolveAccessPolicy = <T extends TPluginAccessPolicy>(
  sdkVersion: number,
  name: string,
  definition: T
): T => {
  const { requires, ...rest } = definition as T & { requires?: Permission };

  if (requires === undefined) return { ...definition };

  if (sdkVersion >= REQUIRES_REMOVED_IN) {
    throw new Error(
      `'${name}' uses 'requires', which SDK v${REQUIRES_REMOVED_IN} replaced with 'requiresNativePermission'.`
    );
  }

  return { ...(rest as unknown as T), requiresNativePermission: requires };
};

export { REQUIRES_REMOVED_IN, resolveAccessPolicy };
