import { LockKeyhole, MoonIcon, SunIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { useTheme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DashboardState } from "@/lib/api";

export function ModeToggle() {
  const { resolved, setTheme } = useTheme();
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label="테마 전환"
      onClick={() => setTheme(resolved === "dark" ? "light" : "dark")}
    >
      {resolved === "dark" ? <SunIcon /> : <MoonIcon />}
    </Button>
  );
}

export function AppShell({
  state,
  subtitle,
  children,
}: {
  state: DashboardState | null;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-svh">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <LockKeyhole className="size-5" />
            SealedProcurement
          </Link>
          {subtitle && <Badge variant="secondary">{subtitle}</Badge>}
          <div className="ml-auto flex items-center gap-2">
            {state && (
              <>
                <Badge variant="outline">{state.network}</Badge>
                {state.mock && <Badge variant="warning">mock</Badge>}
              </>
            )}
            <ModeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <footer className="text-muted-foreground mx-auto max-w-6xl px-4 pb-8 text-xs">
        데모 콘솔 — 서버가 hardhat 계정으로 서명합니다. 외부에 공개하지 마세요. (
        <a href="/legacy" className="underline underline-offset-2">
          legacy 대시보드
        </a>
        )
      </footer>
    </div>
  );
}
