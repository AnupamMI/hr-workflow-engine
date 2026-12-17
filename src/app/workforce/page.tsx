import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { WorkforcePage } from "@/components/workforce/WorkforcePage";

export const metadata: Metadata = { title: "Workforce · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <WorkforcePage />
    </ClientArea>
  );
}
