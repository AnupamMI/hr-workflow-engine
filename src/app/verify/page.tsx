import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { VerifyDocument } from "@/components/VerifyDocument";

export const metadata: Metadata = { title: "Verify a document · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <VerifyDocument />
    </ClientArea>
  );
}
