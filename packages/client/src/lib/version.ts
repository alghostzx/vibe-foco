import clientPkg from '../../package.json';

declare const __APP_VERSION__: string | undefined;

export const CLIENT_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
    ? __APP_VERSION__
    : clientPkg.version;

type VersionListener = (serverVersion: string) => void;

const listeners = new Set<VersionListener>();
let lastReportedServerVersion: string | null = null;

/**
 * Feeds the server's runtime version (e.g. received on Socket.IO `room:state`)
 * into the global update detector so open TVs/phones detect deploys immediately on reconnect.
 */
export function reportServerVersion(version: string | undefined | null): void {
  if (!version || typeof version !== 'string') return;
  const trimmed = version.trim();
  if (!trimmed) return;
  lastReportedServerVersion = trimmed;
  for (const fn of listeners) {
    fn(trimmed);
  }
}

export function subscribeServerVersion(listener: VersionListener): () => void {
  listeners.add(listener);
  if (lastReportedServerVersion) {
    listener(lastReportedServerVersion);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function resetReportedServerVersionForTests(): void {
  lastReportedServerVersion = null;
}
