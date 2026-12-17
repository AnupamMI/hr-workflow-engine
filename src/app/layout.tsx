import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { HelpBot } from "@/components/bot/HelpBot";
import { ClientArea } from "@/components/ClientArea";
import { ConfirmHost } from "@/components/ConfirmDialog";
import { Header } from "@/components/Header";
import { StorageNotices } from "@/components/StorageNotices";
import { WidgetBoundary } from "@/components/WidgetBoundary";
import { Toaster } from "@/components/Toaster";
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
  title: "No-touch HR Workflow Engine",
  description: "Rules automate, AI assists, humans decide.",
};

export const viewport: Viewport = {
  themeColor: "#4f46e5",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        <WidgetBoundary name="menu">
          <Header />
        </WidgetBoundary>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
          Demo with synthetic data. Every integration is simulated; data stays in this browser.
        </footer>
        <WidgetBoundary name="help chat">
          <ClientArea fallback={null}>
            <HelpBot />
            <StorageNotices />
          </ClientArea>
        </WidgetBoundary>
        <Toaster />
        <ConfirmHost />
      </body>
    </html>
  );
}
