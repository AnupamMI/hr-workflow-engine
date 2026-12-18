import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { WorkforcePage } from "@/components/workforce/WorkforcePage";

export const metadata: Metadata = { title: "Workforce · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <WorkforcePage />
    </ClientArea>
  );
}
