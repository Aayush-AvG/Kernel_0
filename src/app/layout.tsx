
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Script from "next/script";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

const themeBootstrap = `
(() => {
  try {
    const saved = localStorage.getItem("kernel0-theme");
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme =
      saved === "dark" || saved === "light"
        ? saved
        : systemDark
          ? "dark"
          : "light";

    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    root.classList.toggle("dark", theme === "dark");
    root.classList.toggle("light", theme === "light");
  } catch {
    document.documentElement.dataset.theme = "light";
    document.documentElement.style.colorScheme = "light";
  }
})();
`;

export const metadata: Metadata = {
  title: {
    default: "Kernel0 | Incident Command",
    template: "%s | Kernel0",
  },
  description:
    "A global emergency operations platform for incident coordination, evacuation planning and shelter management.",
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body className="min-h-full">
        <Script
          id="kernel0-theme-bootstrap"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeBootstrap }}
        />

        <ThemeProvider>
          <Suspense fallback={null}>{children}</Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}