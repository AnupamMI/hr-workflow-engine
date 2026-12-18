import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { AdminLog } from "@/components/admin/AdminLog";

export const metadata: Metadata = { title: "Activity log · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <AdminLog />
    </ClientArea>
  );
}
