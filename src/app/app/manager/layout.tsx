import { PortalLayout } from "@/components/portal/PortalLayout";

export default function Layout({ children }: LayoutProps<"/app/manager">) {
  return <PortalLayout portal="manager">{children}</PortalLayout>;
}
