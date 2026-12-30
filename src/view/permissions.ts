// What Android allows the app, as the owner reads it.

/** `off` is switched off for all apps. Null when it could not be read. */
export type Permission = boolean | 'off' | null;

/** One that fails does not hide the others. */
export async function readEach<K extends string>(checks: Record<K, () => Permission | Promise<Permission>>): Promise<Record<K, Permission>> {
  const read = async ([name, check]: [string, () => Permission | Promise<Permission>]) => {
    try {
      return [name, await check()] as const;
    } catch {
      return [name, null] as const;
    }
  };
  return Object.fromEntries(await Promise.all(Object.entries<() => Permission | Promise<Permission>>(checks).map(read))) as Record<K, Permission>;
}

/** Nothing while it is still read. */
export function permissionText(state: Permission | undefined): string | undefined {
  if (state === undefined) return undefined;
  if (state === null) return 'Not known';
  if (state === 'off') return 'Off on this phone';
  return state ? 'Allowed' : 'Not allowed';
}
