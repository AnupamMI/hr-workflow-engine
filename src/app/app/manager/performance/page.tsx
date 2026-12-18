import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { PerformancePage } from "@/components/talent/PerformancePage";

export const metadata: Metadata = { title: "Performance · Manager" };

export default function Page() {
  return (
    <ClientArea>
      <PerformancePage />
    </ClientArea>
  );
}
