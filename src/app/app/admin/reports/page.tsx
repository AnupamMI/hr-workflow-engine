import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { ReportsPage } from "@/components/admin/ReportsPage";

export const metadata: Metadata = { title: "Reports · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <ReportsPage />
    </ClientArea>
  );
}
