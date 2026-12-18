import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { PayPage } from "@/components/workforce/PayPage";

export const metadata: Metadata = { title: "Pay · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <PayPage />
    </ClientArea>
  );
}
