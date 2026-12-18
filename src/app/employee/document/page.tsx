// Moved: forwards to the same page inside a portal (see lib/portals.ts).
import { ClientArea } from "@/components/ClientArea";
import { LegacyRedirect } from "@/components/portal/LegacyRedirect";

export default function Page() {
  return (
    <ClientArea>
      <LegacyRedirect from="/employee/document" />
    </ClientArea>
  );
}
