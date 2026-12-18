import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { RoleHome } from "@/components/RoleHome";

export const metadata: Metadata = { title: "Overview · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <RoleHome />
    </ClientArea>
  );
}
