import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { AdminBot } from "@/components/admin/AdminBot";

export const metadata: Metadata = { title: "Help bot · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <AdminBot />
    </ClientArea>
  );
}
