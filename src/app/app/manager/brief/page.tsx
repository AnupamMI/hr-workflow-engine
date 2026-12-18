import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { BriefPage } from "@/components/brief/BriefPage";

export const metadata: Metadata = { title: "Monday brief · Manager" };

export default function Page() {
  return (
    <ClientArea>
      <BriefPage />
    </ClientArea>
  );
}
