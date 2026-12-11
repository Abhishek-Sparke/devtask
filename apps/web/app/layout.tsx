import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { SessionProvider } from "@/components/session-provider";

export const metadata: Metadata = {
  title: {
    default: "DevTrack — code, review and ship together",
    template: "%s · DevTrack",
  },
  description:
    "DevTrack keeps repositories, pull requests, issues and project boards in one workspace for small developer teams.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>
          <SessionProvider>{children}</SessionProvider>
        </Providers>
      </body>
    </html>
  );
}
