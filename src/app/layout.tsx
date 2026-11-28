import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "台灣中央與地方行政架構互動式人員圖",
  description:
    "互動式呈現中華民國總統府、五院、行政院所屬部會署局與全台灣 22 縣市政府、縣市議會之組織架構、政黨、學經歷與官方來源。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
