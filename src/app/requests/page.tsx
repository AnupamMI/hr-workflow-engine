import type { Metadata } from "next";
import { ClientArea } from "@/components/ClientArea";
import { RequestDetail } from "@/components/RequestDetail";

export const metadata: Metadata = { title: "Request" };

// Request ids are created in the browser, so the id comes from ?id= and the page stays fully static.
export default function Page() {
  return (
    <ClientArea>
      <RequestDetail />
    </ClientArea>
  );
}
