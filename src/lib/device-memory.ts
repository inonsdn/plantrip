/**
 * Small per-trip preferences kept on the device.
 *
 * A convenience only: every caller has to work when this returns nothing,
 * because private mode, cleared site data and disabled storage all do. Never
 * for trip data, which belongs on the server.
 */

export function readDeviceMemory(key: string, tripId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${key}:${tripId}`);
  } catch {
    return null;
  }
}

export function writeDeviceMemory(key: string, tripId: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${key}:${tripId}`, value);
  } catch {
    // Private mode or storage disabled — device memory is a convenience only.
  }
}
