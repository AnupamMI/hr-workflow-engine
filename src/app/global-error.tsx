"use client";
// Last resort if the root layout itself fails. It renders its own document, without the app's styles.

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const reset = () => {
    if (!window.confirm("Reset all demo data? Every request, chat and setting goes back to the start.")) return;
    try {
      localStorage.removeItem("hr-demo:state");
      localStorage.removeItem("hr-demo:session");
    } catch {}
    // A full reload on purpose: the layout itself failed, so client navigation cannot recover it.
    window.location.reload();
  };
  const btn = { padding: "10px 16px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: "pointer", margin: 4 } as const;
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#0A0A0B", color: "#F5F5F4", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <title>Something went wrong · Pravah</title>
        <main role="alert" style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22 }}>Something went wrong</h1>
          <p style={{ color: "#A1A1AA" }}>The app could not start. Try again, or reset the demo data stored in this browser.</p>
          <button type="button" onClick={() => retry()} style={{ ...btn, background: "#C8A96A", color: "#0A0A0B", border: 0 }}>
            Try again
          </button>
          <button type="button" onClick={reset} style={{ ...btn, background: "transparent", color: "#D48C8C", border: "1px solid rgba(255,255,255,0.14)" }}>
            Reset demo data
          </button>
        </main>
      </body>
    </html>
  );
}
