import type { Metadata, Viewport } from "next";
import { ClientArea } from "@/components/ClientArea";
import { ConfirmHost } from "@/components/ConfirmDialog";
import { DemoBanner } from "@/components/DemoBanner";
import { MotionRoot } from "@/components/motion";
import { StorageNotices } from "@/components/StorageNotices";
import { Toaster } from "@/components/Toaster";
import { BRAND } from "@/data/brand";
import "./globals.css";

/** Runs before first paint: apply the saved theme so light mode never flashes dark. Dark is the default. */
const THEME_SCRIPT = `try{var t=localStorage.getItem("pravah:theme");document.documentElement.dataset.theme=t==="light"?"light":"dark"}catch(e){}`;

export const metadata: Metadata = {
  title: { default: `${BRAND.name} — ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: `${BRAND.name}: ${BRAND.tagline}. Rules automate, agents assist, people decide.`,
  applicationName: BRAND.name,
};

export const viewport: Viewport = {
  themeColor: "#0A0A0B",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="dark" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col text-slate-900">
        <MotionRoot>
        <ClientArea fallback={null}>
          <DemoBanner />
        </ClientArea>
        {children}
        <ClientArea fallback={null}>
          <StorageNotices />
        </ClientArea>
        <Toaster />
        <ConfirmHost />
        </MotionRoot>
      </body>
    </html>
  );
}
