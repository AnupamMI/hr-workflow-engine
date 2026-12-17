import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { PayPage } from "@/components/workforce/PayPage";

export const metadata: Metadata = { title: "Pay & expenses · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <PayPage />
    </ClientArea>
  );
}
