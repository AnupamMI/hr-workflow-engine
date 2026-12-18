import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { RequestDetail } from "@/components/RequestDetail";

export const metadata: Metadata = { title: "My requests · Employee" };

export default function Page() {
  return (
    <ClientArea>
      <RequestDetail />
    </ClientArea>
  );
}
