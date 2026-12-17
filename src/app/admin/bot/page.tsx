import type { Metadata } from "next";
import { AdminBot } from "@/components/admin/AdminBot";
import { ClientArea } from "@/components/ClientArea";

export const metadata: Metadata = { title: "Help bot · No-touch HR" };

export default function Page() {
  return (
    <ClientArea>
      <AdminBot />
    </ClientArea>
  );
}
