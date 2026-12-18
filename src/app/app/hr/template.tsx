// Re-mounts on every navigation inside the portal, so each page fades in (CSS only; off for reduced motion).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
