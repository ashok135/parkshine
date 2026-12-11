"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
  reset,
}: {
  error: Error & { digest?: string };
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error("[ParkShine:GlobalErrorBoundary]", error);
  }, [error]);

  const handleRetry = () => {
    if (typeof retry === "function") {
      retry();
      return;
    }
    if (typeof reset === "function") {
      reset();
      return;
    }
    window.location.reload();
  };

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 16px",
          backgroundColor: "#F3F5F8",
          color: "#0B1320",
          fontFamily:
            '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
        }}
      >
        <title>Something went wrong | ParkShine</title>
        <main
          id="main-content"
          style={{
            width: "100%",
            maxWidth: "440px",
            backgroundColor: "#FFFFFF",
            border: "1px solid #DCE3EC",
            borderRadius: "16px",
            padding: "28px",
            boxShadow:
              "0 1px 2px rgba(10, 22, 40, 0.04), 0 8px 24px -8px rgba(10, 45, 88, 0.08)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "4px 12px",
              borderRadius: "9999px",
              backgroundColor: "#E7F0FA",
              color: "#0A4A82",
              fontSize: "12px",
              fontWeight: 700,
              letterSpacing: "0.02em",
            }}
          >
            ParkShine
          </div>

          <h1
            style={{
              margin: "16px 0 8px",
              fontSize: "22px",
              lineHeight: 1.25,
              fontWeight: 700,
              color: "#0B1320",
            }}
          >
            Application error
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#475569",
            }}
          >
            ParkShine encountered an unexpected error while rendering the page.
            Reload to recover, or return to the booking portal.
          </p>

          {error?.digest && (
            <div
              style={{
                marginTop: "16px",
                padding: "10px 12px",
                borderRadius: "10px",
                backgroundColor: "#E9EEF4",
                border: "1px solid #DCE3EC",
                fontFamily:
                  '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
                fontSize: "12px",
                color: "#0B1320",
              }}
            >
              Ref: {error.digest}
            </div>
          )}

          <div
            style={{
              marginTop: "24px",
              display: "flex",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={handleRetry}
              style={{
                flex: "1 1 140px",
                padding: "10px 16px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: "#0A4A82",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Intentional hard reload to recover from a root layout failure */}
            <a
              href="/"
              style={{
                flex: "1 1 140px",
                padding: "10px 16px",
                borderRadius: "12px",
                border: "1px solid #DCE3EC",
                backgroundColor: "#FFFFFF",
                color: "#0B1320",
                fontSize: "14px",
                fontWeight: 600,
                textAlign: "center",
                textDecoration: "none",
                boxSizing: "border-box",
              }}
            >
              Return Home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
