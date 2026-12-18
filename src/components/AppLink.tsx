"use client";
// Link + router that understand logical paths ("/requests?id=…", "/policy#gaps"): they resolve to the page in the
// current portal, or to the portal that owns the page. Everything else behaves exactly like next/link.
import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { portalOf, resolveHref } from "@/lib/portals";

export function useResolve(): (href: string) => string {
  const portal = portalOf(usePathname() ?? "");
  return (href) => resolveHref(href, portal);
}

export default function AppLink({ href, ...props }: ComponentProps<typeof NextLink>) {
  const resolve = useResolve();
  return <NextLink href={typeof href === "string" ? resolve(href) : href} {...props} />;
}

export function useAppRouter() {
  const router = useRouter();
  const resolve = useResolve();
  return {
    ...router,
    push: (href: string, options?: Parameters<typeof router.push>[1]) => router.push(resolve(href), options),
    replace: (href: string, options?: Parameters<typeof router.replace>[1]) => router.replace(resolve(href), options),
  };
}
