import "server-only";

import { getClient } from "@/lib/db";

import { drainQueue, hasQueuedSends, recoverInterruptedSends } from "./sends";

/**
 * The in-process queue worker. One runs at a time: a flag covers this process
 * and a Postgres advisory lock covers the brief overlap of two containers
 * during a deploy.
 */

const LOCK_KEY_A = 727274;
const LOCK_KEY_B = 2;
const LOCK_RETRY_MS = 15_000;
const LOCK_RETRY_LIMIT = 8;

type WorkerState = { running: boolean; retryTimer: NodeJS.Timeout | null };

// Survives dev-mode module reloads, which would otherwise start a second loop.
const globalState = globalThis as typeof globalThis & {
  __showerSendWorker?: WorkerState;
};

const state: WorkerState = (globalState.__showerSendWorker ??= {
  running: false,
  retryTimer: null,
});

/** Resolves true when this call held the lock and drained the queue. */
async function runOnce(attempt: number): Promise<boolean> {
  const reserved = await getClient().reserve();

  try {
    const [row] = await reserved<
      { locked: boolean }[]
    >`select pg_try_advisory_lock(${LOCK_KEY_A}, ${LOCK_KEY_B}) as locked`;

    if (!row?.locked) {
      // Another instance is draining. If it exits with work left (a container
      // being replaced), pick the queue up once it has gone.
      if (attempt < LOCK_RETRY_LIMIT && !state.retryTimer) {
        state.retryTimer = setTimeout(() => {
          state.retryTimer = null;
          kickSendWorker(attempt + 1);
        }, LOCK_RETRY_MS);
        state.retryTimer.unref?.();
      }

      return false;
    }

    try {
      const result = await drainQueue();

      if (result.sent + result.failed > 0) {
        console.log(
          `[shower] queue drained: ${result.sent} sent, ${result.failed} failed`,
        );
      }
    } finally {
      await reserved`select pg_advisory_unlock(${LOCK_KEY_A}, ${LOCK_KEY_B})`;
    }

    return true;
  } finally {
    reserved.release();
  }
}

/** Starts draining the queue unless a drain is already running. Never throws. */
export function kickSendWorker(attempt = 0): void {
  if (state.running) {
    return;
  }

  state.running = true;

  void runOnce(attempt)
    .catch((error) => {
      console.error("[shower] send worker stopped on an error", error);

      return false;
    })
    .then(async (drained) => {
      state.running = false;

      // A batch queued in the instant the loop was ending would otherwise sit.
      // Only after a real drain: when locked out, the retry timer handles it.
      if (!drained) {
        return;
      }

      try {
        if (await hasQueuedSends()) {
          kickSendWorker();
        }
      } catch {
        // The next send action kicks the worker again.
      }
    });
}

/** Boot hook: flag interrupted messages, then resume whatever is queued. */
export async function resumeSendQueue(): Promise<void> {
  const interrupted = await recoverInterruptedSends();

  if (interrupted > 0) {
    console.warn(
      `[shower] ${interrupted} message(s) were mid-send at shutdown and need review`,
    );
  }

  if (await hasQueuedSends()) {
    kickSendWorker();
  }
}
