// ADR 0005: sessions in several tabs exclude each other (Web Locks API).
// The lock is held as long as the page is open.

export function acquireTabLock(name = 'blocktug-session'): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks?.request) return Promise.resolve(true);
  return new Promise((resolve) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false);
          return undefined;
        }
        resolve(true);
        return new Promise<void>(() => {
          // never resolve: the lock stays until the tab is closed
        });
      })
      .catch(() => resolve(true));
  });
}
