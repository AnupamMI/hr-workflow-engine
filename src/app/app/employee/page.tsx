import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { RoleHome } from "@/components/RoleHome";

export const metadata: Metadata = { title: "Home · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <RoleHome />
    </ClientArea>
  );
}
