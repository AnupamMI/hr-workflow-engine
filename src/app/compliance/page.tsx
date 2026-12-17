import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { CompliancePage } from "@/components/compliance/CompliancePage";

export const metadata: Metadata = { title: "Compliance · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <CompliancePage />
    </ClientArea>
  );
}
