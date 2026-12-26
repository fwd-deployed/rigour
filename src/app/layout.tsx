import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import type { ReactNode } from "react";
import { metadataBase } from "@/lib/metadata-base";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
});

const description = "Open-source CRM for Forward Deployed Engineers";
const ogImage = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Rigour: Make the field work visible.",
};

export const metadata: Metadata = {
  metadataBase: metadataBase(process.env.APP_URL),
  title: "Rigour",
  description,
  applicationName: "Rigour",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    title: "Rigour",
    description,
    siteName: "Rigour",
    type: "website",
    images: [ogImage],
  },
  twitter: { card: "summary_large_image", images: [ogImage] },
};

export const viewport: Viewport = { themeColor: "#0F3D33" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${bricolage.variable} font-sans`}>
        {children}
      </body>
    </html>
  );
}
