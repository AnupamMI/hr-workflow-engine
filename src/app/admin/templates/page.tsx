import type { Metadata } from "next";
import { TemplateEditor } from "@/components/admin/TemplateEditor";
import { ClientArea } from "@/components/ClientArea";

export const metadata: Metadata = { title: "Templates" };

export default function Page() {
  return (
    <ClientArea>
      <TemplateEditor />
    </ClientArea>
  );
}
