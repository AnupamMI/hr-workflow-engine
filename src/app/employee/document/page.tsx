import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { DocumentForm } from "@/components/employee/DocumentForm";

export const metadata: Metadata = { title: "Request a document · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <DocumentForm />
    </ClientArea>
  );
}
