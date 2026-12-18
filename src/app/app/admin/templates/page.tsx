import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { TemplateEditor } from "@/components/admin/TemplateEditor";

export const metadata: Metadata = { title: "Templates · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <TemplateEditor />
    </ClientArea>
  );
}
