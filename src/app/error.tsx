"use client";
// Error boundary for every page (they all sit under this segment).
import { FriendlyError } from "@/components/ErrorFallback";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <FriendlyError error={error} retry={retry} />;
}
