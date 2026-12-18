"use client";
// Old addresses (before portals) still work: they forward to the same page in your current portal, or in the
// portal that owns it, keeping ?query and #hash.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { resolveHref } from "@/lib/portals";
import { useSession } from "@/lib/store/store";
import { PageSkeleton } from "../ClientArea";

export function LegacyRedirect({ from }: { from: string }) {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    router.replace(resolveHref(from + window.location.search + window.location.hash, session.role));
  }, [from, router, session.role]);
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
      <p className="sr-only">This page has moved; taking you there…</p>
      <PageSkeleton />
    </main>
  );
}
