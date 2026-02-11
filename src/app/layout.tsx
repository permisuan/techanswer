import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";
import AuthProvider from "@/components/AuthProvider";
import Script from "next/script";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TechsAnswer - Expert Answers for MD/HD Trucks",
  description: "Get expert answers to your medium and heavy-duty truck questions from certified diesel mechanics. Fast, reliable, and affordable.",
  keywords: ["diesel mechanic", "truck repair", "heavy duty trucks", "medium duty trucks", "commercial vehicle", "truck diagnostics"],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "TechsAnswer",
  },
};

export const viewport: Viewport = {
  themeColor: "#2563eb",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <AuthProvider>
          <Navbar />
          <main className="min-h-[calc(100vh-4rem)]">
            {children}
          </main>
          <footer
            className="border-t py-8 text-center text-sm"
            style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
          >
            <div className="mx-auto max-w-7xl px-4">
              <p>© {new Date().getFullYear()} TechsAnswer. All rights reserved.</p>
              <p className="mt-2">Expert MD/HD truck advice you can trust.</p>
            </div>
          </footer>
        </AuthProvider>
        <Script id="sw-register" strategy="afterInteractive">
          {`
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', () => {
                navigator.serviceWorker.register('/sw.js');
              });
            }
          `}
        </Script>
      </body>
    </html>
  );
}
