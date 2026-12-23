import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import  AppHeader  from "@/app/_components/AppHeader";
import { currentInstallApp } from "@/lib/apps/install";

export const dynamic = "force-dynamic";
export const revalidate = 0;


const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const app = await currentInstallApp();
  return {
    title: app.name,
    description: app.description,
    appleWebApp: { capable: true, title: app.shortName, statusBarStyle: "default" },
    icons: { apple: { url: `/icons/${app.icon}-180.png`, sizes: "180x180" } },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`} style={{ margin: 0 }}>
        {/* Shows only when logged in */}
        <AppHeader />

        <main style={{ padding: 20 }}>{children}</main>
      </body>
    </html>
  );
}
