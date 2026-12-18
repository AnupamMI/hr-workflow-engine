import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { SettingsPage } from "@/components/admin/SettingsPage";

export const metadata: Metadata = { title: "Settings · Admin" };

export default function Page() {
  return (
    <ClientArea>
      <SettingsPage />
    </ClientArea>
  );
}
