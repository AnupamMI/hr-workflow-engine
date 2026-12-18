import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { RoleHome } from "@/components/RoleHome";

export const metadata: Metadata = { title: "Approvals · Manager" };

export default function Page() {
  return (
    <ClientArea>
      <RoleHome />
    </ClientArea>
  );
}
