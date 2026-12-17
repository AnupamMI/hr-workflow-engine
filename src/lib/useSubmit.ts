"use client";
import { useCallback, useRef, useState } from "react";

/**
 * Guards a form against double submits: `busy` disables the button, and the ref blocks a second click that
 * lands before React re-renders. `run` keeps the button disabled until the action (and any navigation) starts.
 */
export function useSubmit() {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (action: () => void | Promise<void>, { keepBusy = false } = {}) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      // After a successful navigation the form unmounts; keepBusy avoids a flash of an enabled button.
      if (!keepBusy) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }, []);
  const release = useCallback(() => {
    inFlight.current = false;
    setBusy(false);
  }, []);
  return { busy, run, release };
}
