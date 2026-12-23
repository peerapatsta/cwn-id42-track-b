import type { ReactNode } from "react";
import BuildStamp from "@/app/_components/BuildStamp";

export const metadata = { title: "CWN HW" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 16 }}>
        {children}
        {/* APP-SPEC ข้อ 8: ทุกหน้าต้องมี build-stamp ท้ายหน้า */}
        <BuildStamp />
      </body>
    </html>
  );
}
