import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource/noto-nastaliq-urdu/400.css";
import "@fontsource/noto-nastaliq-urdu/700.css";
import { AppProvider } from "@/lib/app";
import "./globals.css";

// Fonts are self-hosted from npm packages so the app works on a shop LAN without internet.
export const metadata: Metadata = { title: "RangDesk · رنگ ڈیسک", description: "Paint shop POS & ERP" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#10211D" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
