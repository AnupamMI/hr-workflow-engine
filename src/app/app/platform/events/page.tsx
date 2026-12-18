import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { EventsPage } from "@/components/platform/EventsPage";

export const metadata: Metadata = { title: "Event board · Platform" };

export default function Page() {
  return (
    <ClientArea>
      <EventsPage />
    </ClientArea>
  );
}
