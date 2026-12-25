import type { Metadata } from "next";
import { Anek_Devanagari, Anek_Latin } from "next/font/google";
import "./globals.css";

const display = Anek_Latin({ subsets: ["latin"], variable: "--font-anek" });
const body = Anek_Devanagari({ subsets: ["devanagari"], variable: "--font-anek-hi" });

export const metadata: Metadata = {
  title: "Genie by Twiggy",
  description: "Order food by asking for it. Genie checks your diet and allergies before anything reaches your cart.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
