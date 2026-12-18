// A portal's layout. Only the header and tab bar wait for the browser (they read the session); the page itself
// renders here directly, so Next.js can prerender and validate it like any other page.
import type { ReactNode } from "react";
import type { Portal } from "@/lib/portals";
import { ClientArea } from "../ClientArea";
import { HelpBot } from "../bot/HelpBot";
import { WidgetBoundary } from "../WidgetBoundary";
import { MobileTabBar, PortalHeader, PortalHeaderSkeleton, PortalRoleProvider } from "./PortalShell";

export function PortalLayout({ portal, children }: { portal: Portal; children: ReactNode }) {
  return (
    <PortalRoleProvider portal={portal}>
      <div data-portal={portal} className="flex min-h-full flex-1 flex-col">
        <header className="glass-bar sticky top-0 z-40">
          <WidgetBoundary name="menu">
            <ClientArea fallback={<PortalHeaderSkeleton />}>
              <PortalHeader portal={portal} />
            </ClientArea>
          </WidgetBoundary>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-8 sm:px-6 sm:pt-12 md:pb-16">{children}</main>
        <WidgetBoundary name="navigation">
          <ClientArea fallback={null}>
            <MobileTabBar portal={portal} />
            {portal === "employee" && <HelpBot />}
          </ClientArea>
        </WidgetBoundary>
      </div>
    </PortalRoleProvider>
  );
}
