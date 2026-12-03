'use client';

import { useCallback, useEffect, useState } from 'react';
import { CloudCheck, CloudDownload, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import { tripSnapshotAction } from '@/lib/actions/offline';
import { downloadTrip, tripReadyState, type ReadyState } from '@/lib/offline/download';
import { registerServiceWorker, setActiveAccount } from '@/lib/offline/service-worker';

/**
 * Keeping a trip on the device.
 *
 * The label reports what is actually there, re-checked on every mount rather
 * than remembered: a browser can evict a cache whenever it likes, and a button
 * that still says "พร้อมใช้ออฟไลน์" over an evicted one is a lie somebody finds
 * out about on a plane.
 */
export function OfflineTripButton({ accountId, tripId }: { accountId: string; tripId: string }) {
  const { showToast } = useToast();
  const [state, setState] = useState<ReadyState | 'checking'>('checking');
  const [working, setWorking] = useState(false);

  const check = useCallback(async () => {
    try {
      setState(await tripReadyState(accountId, tripId));
    } catch {
      setState('unsupported');
    }
  }, [accountId, tripId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Registering here, not only on download, is what lets a trip kept last
      // week still open today: the worker has to be controlling the page
      // before the navigation it needs to answer happens.
      await registerServiceWorker();
      await setActiveAccount(accountId);
      if (!cancelled) await check();
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, check]);

  async function download() {
    setWorking(true);
    try {
      const snapshot = await tripSnapshotAction({ tripId });
      if (!snapshot.ok) {
        showToast({ message: snapshot.error, tone: 'error' });
        return;
      }

      const report = await downloadTrip({ accountId, ...snapshot.data });
      setState(report.state);

      if (report.state === 'ready') {
        showToast({ message: 'เก็บทริปนี้ไว้ใช้ออฟไลน์แล้ว', tone: 'success' });
      } else if (report.state === 'unsupported') {
        showToast({ message: 'เบราว์เซอร์นี้ใช้งานออฟไลน์ไม่ได้', tone: 'error' });
      } else {
        showToast({
          message: `เก็บได้ไม่ครบ ${report.missing.length} หน้า — ลองอีกครั้งตอนสัญญาณดีขึ้น`,
          tone: 'error',
        });
      }
    } catch (error) {
      showToast({
        message: error instanceof Error ? error.message : 'เก็บทริปไว้ใช้ออฟไลน์ไม่สำเร็จ',
        tone: 'error',
      });
    } finally {
      setWorking(false);
    }
  }

  if (state === 'unsupported') return null;

  const ready = state === 'ready';
  const label = working
    ? 'กำลังเก็บ…'
    : ready
      ? 'พร้อมใช้ออฟไลน์'
      : state === 'partial'
        ? 'เก็บได้ไม่ครบ'
        : 'เก็บทริปไว้ใช้ออฟไลน์';

  return (
    <button
      type="button"
      onClick={download}
      disabled={working || state === 'checking'}
      title={label}
      aria-label={label}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors ${
        ready
          ? 'border-positive/40 bg-positive-soft text-positive'
          : state === 'partial'
            ? 'border-accent/40 bg-accent-soft text-accent'
            : 'border-line-strong bg-surface text-ink hover:bg-canvas'
      }`}
    >
      {working ? (
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
      ) : ready ? (
        <CloudCheck aria-hidden className="size-4" />
      ) : state === 'partial' ? (
        <TriangleAlert aria-hidden className="size-4" />
      ) : (
        <CloudDownload aria-hidden className="size-4" />
      )}
      <span className="sr-only sm:not-sr-only">{label}</span>
    </button>
  );
}
