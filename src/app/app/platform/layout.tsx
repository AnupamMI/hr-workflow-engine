import { PortalLayout } from "@/components/portal/PortalLayout";

export default function Layout({ children }: LayoutProps<"/app/platform">) {
  return <PortalLayout portal="platform">{children}</PortalLayout>;
}
