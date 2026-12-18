import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { HelpBot } from "@/components/bot/HelpBot";
import { ClientArea } from "@/components/ClientArea";
import { ConfirmHost } from "@/components/ConfirmDialog";
import { DemoBanner } from "@/components/DemoBanner";
import { Header } from "@/components/Header";
import { MotionRoot } from "@/components/motion";
import { StorageNotices } from "@/components/StorageNotices";
import { WidgetBoundary } from "@/components/WidgetBoundary";
import { Toaster } from "@/components/Toaster";
import { BRAND } from "@/data/brand";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: `${BRAND.name} — ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: `${BRAND.name}: ${BRAND.tagline}. Rules automate, agents assist, people decide.`,
  applicationName: BRAND.name,
};

export const viewport: Viewport = {
  themeColor: "#4f46e5",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col text-slate-900">
        <div aria-hidden className="bg-aurora">
          <span />
          <span />
          <span />
        </div>
        <MotionRoot>
        <ClientArea fallback={null}>
          <DemoBanner />
        </ClientArea>
        <WidgetBoundary name="menu">
          <Header />
        </WidgetBoundary>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        <WidgetBoundary name="help chat">
          <ClientArea fallback={null}>
            <HelpBot />
            <StorageNotices />
          </ClientArea>
        </WidgetBoundary>
        <Toaster />
        <ConfirmHost />
        </MotionRoot>
      </body>
    </html>
  );
}
