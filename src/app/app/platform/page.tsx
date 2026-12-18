import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { PlatformConsole } from "@/components/platform/Console";

export const metadata: Metadata = { title: "Console · Platform" };

export default function Page() {
  return (
    <ClientArea>
      <PlatformConsole />
    </ClientArea>
  );
}
