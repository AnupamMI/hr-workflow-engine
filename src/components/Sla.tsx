"use client";
import { Icon } from "./icons";
import { useEffect, useState } from "react";
import { diffMs, formatDuration, type HRRequest } from "@/lib/engine";
import { nowISO } from "@/lib/store/store";
import { Badge } from "./ui";

/** Re-render every 30 s so SLA timers count down. */
export function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

/** "due in 3 h 20 m" / "overdue by 1 h" against the demo clock. */
export function slaLabel(dueAt: string): string {
  const ms = diffMs(nowISO(), dueAt);
  return ms >= 0 ? `due in ${formatDuration(ms)}` : `overdue by ${formatDuration(-ms)}`;
}

export function SlaTimer({ request: r }: { request: HRRequest }) {
  useTick();
  if (!r.slaDueAt) return null;
  const left = diffMs(nowISO(), r.slaDueAt);
  return (
    <Badge tone={left < 0 ? "red" : left < 4 * 3_600_000 ? "amber" : "neutral"}>
      <Icon name="clock" className="h-3 w-3" /> {slaLabel(r.slaDueAt)}
    </Badge>
  );
}
