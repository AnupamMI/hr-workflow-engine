"use client";
// The "this page is for…" guard's way out: a link to the same page in the portal that has it.
import NextLink from "next/link";
import { PORTALS, resolveHref, type Portal } from "@/lib/portals";

export function SwitchPortal({ portal, to }: { portal: Portal; to: string }) {
  return (
    <NextLink href={resolveHref(to, portal)} className="font-medium text-indigo-700 underline">
      Open the {PORTALS[portal].label} portal
    </NextLink>
  );
}
