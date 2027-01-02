export interface AppUpdateStatusSnapshot {
  hasUpdate: boolean;
  latestVersion: string;
  required: boolean;
  downloadUrl: string;
  kind: 'none' | 'release' | 'web';
  checking?: boolean;
  lastCheckResult?: 'idle' | 'up_to_date' | 'error';
}

const DEFAULT_SNAPSHOT: AppUpdateStatusSnapshot = {
  hasUpdate: false,
  latestVersion: '',
  required: false,
  downloadUrl: '',
  kind: 'none',
  checking: false,
  lastCheckResult: 'idle',
};

let currentStatus: AppUpdateStatusSnapshot = DEFAULT_SNAPSHOT;
const statusListeners = new Set<(snapshot: AppUpdateStatusSnapshot) => void>();
const openModalListeners = new Set<() => void>();
const checkNowListeners = new Set<() => void>();

export function getAppUpdateStatus(): AppUpdateStatusSnapshot {
  return currentStatus;
}

export function setAppUpdateStatus(next: AppUpdateStatusSnapshot): void {
  const checking = Boolean(next.checking);
  const lastCheckResult = next.lastCheckResult ?? 'idle';
  if (
    currentStatus.hasUpdate === next.hasUpdate &&
    currentStatus.latestVersion === next.latestVersion &&
    currentStatus.required === next.required &&
    currentStatus.downloadUrl === next.downloadUrl &&
    currentStatus.kind === next.kind &&
    Boolean(currentStatus.checking) === checking &&
    (currentStatus.lastCheckResult ?? 'idle') === lastCheckResult
  ) {
    return;
  }
  currentStatus = { ...next, checking, lastCheckResult };
  for (const listener of statusListeners) {
    try {
      listener(currentStatus);
    } catch {
      // ignore listener error
    }
  }
}

export function subscribeAppUpdateStatus(
  listener: (snapshot: AppUpdateStatusSnapshot) => void
): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function requestOpenUpdateModal(): void {
  for (const listener of openModalListeners) {
    try {
      listener();
    } catch {
      // ignore listener error
    }
  }
}

export function subscribeOpenUpdateModal(listener: () => void): () => void {
  openModalListeners.add(listener);
  return () => {
    openModalListeners.delete(listener);
  };
}

export function requestCheckForUpdates(): void {
  for (const listener of checkNowListeners) {
    try {
      listener();
    } catch {
      // ignore listener error
    }
  }
}

export function subscribeCheckForUpdates(listener: () => void): () => void {
  checkNowListeners.add(listener);
  return () => {
    checkNowListeners.delete(listener);
  };
}
