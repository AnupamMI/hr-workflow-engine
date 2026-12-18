"use client";
import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const noop = () => () => {};

/**
 * Renders children straight into document.body, so dialogs and overlays never end up nested inside a <p>, <span>
 * or other text element (invalid HTML and a hydration error). Renders nothing on the server.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  return inBrowser ? createPortal(children, document.body) : null;
}
