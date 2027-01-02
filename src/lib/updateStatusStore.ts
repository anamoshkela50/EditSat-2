export interface AppUpdateStatusSnapshot {
  hasUpdate: boolean;
  latestVersion: string;
  required: boolean;
  downloadUrl: string;
  kind: 'none' | 'release' | 'web';
}

const DEFAULT_SNAPSHOT: AppUpdateStatusSnapshot = {
  hasUpdate: false,
  latestVersion: '',
  required: false,
  downloadUrl: '',
  kind: 'none',
};

let currentStatus: AppUpdateStatusSnapshot = DEFAULT_SNAPSHOT;
const statusListeners = new Set<(snapshot: AppUpdateStatusSnapshot) => void>();
const openModalListeners = new Set<() => void>();

export function getAppUpdateStatus(): AppUpdateStatusSnapshot {
  return currentStatus;
}

export function setAppUpdateStatus(next: AppUpdateStatusSnapshot): void {
  if (
    currentStatus.hasUpdate === next.hasUpdate &&
    currentStatus.latestVersion === next.latestVersion &&
    currentStatus.required === next.required &&
    currentStatus.downloadUrl === next.downloadUrl &&
    currentStatus.kind === next.kind
  ) {
    return;
  }
  currentStatus = next;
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
