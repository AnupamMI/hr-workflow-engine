import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { AskHR } from "@/components/employee/AskHR";

export const metadata: Metadata = { title: "Ask HR · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <AskHR />
    </ClientArea>
  );
}
