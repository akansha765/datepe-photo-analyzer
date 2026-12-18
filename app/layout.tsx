import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "DatePe · Profile Photo Analyzer", description: "Find out if your photo is ready for DatePe." };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
