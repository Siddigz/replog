// What Android allows the app, as the owner reads it.

/** `off` is switched off for all apps, and the last two are notifications without one kind. Null when it could not be read. */
export type Permission = boolean | 'off' | 'no rest' | 'no reminders' | null;

/** `silenced` are the ids of the kinds that are switched off by themselves. */
export function noticeState(isAllowed: boolean, silenced: string[]): Permission {
  const [rest, reminders] = [!silenced.includes('rest'), !silenced.includes('reminders')];
  if (!isAllowed || (!rest && !reminders)) return false;
  return !rest ? 'no rest' : !reminders ? 'no reminders' : true;
}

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
  if (state === 'no rest') return 'Rest timer off';
  if (state === 'no reminders') return 'Reminders off';
  return state ? 'Allowed' : 'Not allowed';
}
