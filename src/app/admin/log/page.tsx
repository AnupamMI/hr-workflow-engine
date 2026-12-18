import type { Metadata } from "next";
import { AdminLog } from "@/components/admin/AdminLog";
import { ClientArea } from "@/components/ClientArea";

export const metadata: Metadata = { title: "Activity log" };

export default function Page() {
  return (
    <ClientArea>
      <AdminLog />
    </ClientArea>
  );
}
