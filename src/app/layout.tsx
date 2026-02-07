import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TechAnswer - Expert Answers for MD/HD Trucks",
  description: "Get expert answers to your medium and heavy-duty truck questions from certified diesel mechanics. Fast, reliable, and affordable.",
  keywords: ["diesel mechanic", "truck repair", "heavy duty trucks", "medium duty trucks", "commercial vehicle", "truck diagnostics"],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <Navbar />
        <main className="min-h-[calc(100vh-4rem)]">
          {children}
        </main>
        <footer
          className="border-t py-8 text-center text-sm"
          style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
        >
          <div className="mx-auto max-w-7xl px-4">
            <p>© {new Date().getFullYear()} TechAnswer. All rights reserved.</p>
            <p className="mt-2">Expert MD/HD truck advice you can trust.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
