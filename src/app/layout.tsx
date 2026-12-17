import type { Metadata } from "next";
import "@fontsource-variable/dm-sans/index.css";
import "./globals.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "FormBanao AI — Form banao, bas bolke",
  description: "India-first AI form builder for coaching institutes and event organisers. Describe a form in English or Hinglish; AI builds it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
