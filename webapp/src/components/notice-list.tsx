import { LinkIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CopyButton } from "@/components/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getNotices, postAction, PHASE_LABELS, type NoticeSummary } from "@/lib/api";
import { formatChainTime, formatGwei, shortAddr, withCommas } from "@/lib/format";
import { cn } from "@/lib/utils";

const PHASE_BADGE: Record<string, string> = {
  Open: "border-blue-400/60 text-blue-600 dark:text-blue-300",
  RevealPending: "border-violet-400/60 text-violet-600 dark:text-violet-300",
  Revealed: "border-amber-400/60 text-amber-600 dark:text-amber-300",
  Contracted: "border-teal-400/60 text-teal-600 dark:text-teal-300",
  Inspected: "border-teal-400/60 text-teal-600 dark:text-teal-300",
  Settled: "border-emerald-400/60 text-emerald-600 dark:text-emerald-300",
  Failed: "border-rose-400/60 text-rose-600 dark:text-rose-300",
};

export function NoticeList({ onManage }: { onManage: (address: string) => void }) {
  const [data, setData] = useState<{ notices: NoticeSummary[]; chainTime: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const alive = useRef(true);

  const load = () =>
    getNotices()
      .then((r) => {
        if (alive.current) setData(r);
      })
      .catch(() => undefined);

  useEffect(() => {
    alive.current = true;
    void load();
    const t = setInterval(() => void load(), 6000);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, []);

  return (
    <Card tint="violet">
      <CardHeader>
        <CardTitle>공고 목록</CardTitle>
        <CardDescription>
          이 대시보드에서 생성·연결한 공고들입니다. 목록은 서버에 영속 저장되고 상태는 체인에서 실시간 조회합니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {data === null && <p className="text-muted-foreground text-sm">불러오는 중…</p>}
        {data?.notices.length === 0 && (
          <p className="text-muted-foreground text-sm">아직 공고가 없습니다. “입찰 생성” 탭에서 첫 공고를 올려보세요.</p>
        )}
        {data?.notices.map((n) => (
          <div
            key={n.address}
            className={cn(
              "bg-background/70 dark:bg-background/40 rounded-lg border p-3",
              n.active && "ring-primary/50 ring-2",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold">{shortAddr(n.address)}</span>
              <CopyButton value={n.address} />
              {n.missing ? (
                <Badge variant="destructive">체인에 없음</Badge>
              ) : (
                <Badge variant="outline" className={PHASE_BADGE[n.phaseName ?? ""] ?? ""}>
                  {PHASE_LABELS[n.phaseName ?? ""] ?? n.phaseName ?? "?"}
                </Badge>
              )}
              {n.active && <Badge>현재 연결됨</Badge>}
              <span className="text-muted-foreground text-xs">
                {new Date(n.createdAt).toLocaleString("ko-KR", { hour12: false })} 생성
              </span>
            </div>
            {!n.missing && (
              <div className="text-muted-foreground mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span>예산 {formatGwei(n.maxBudgetGwei ?? n.budgetGwei)}</span>
                <span>
                  입찰 {withCommas(String(n.bidCount ?? 0))} / 슬롯 {n.bidderCount}
                </span>
                <span>마감 {formatChainTime(n.bidDeadline)}</span>
                <span>에스크로 {Number(n.escrowEth ?? 0).toFixed(4)} ETH</span>
              </div>
            )}
            {n.missing && (
              <p className="text-muted-foreground mt-1.5 text-xs">
                이 주소에 컨트랙트 코드가 없습니다 — 로컬 목 노드가 재시작되어 체인이 초기화됐을 수 있습니다.
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {!n.missing && (
                <>
                  <Button
                    size="sm"
                    variant={n.active ? "secondary" : "default"}
                    disabled={busy !== null}
                    onClick={() => {
                      setBusy(n.address);
                      postAction("attach", { contract: n.address })
                        .then(() => onManage(n.address))
                        .catch((e: Error) => toast.error(e.message))
                        .finally(() => setBusy(null));
                    }}
                  >
                    <SettingsIcon /> 관리
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(`${window.location.origin}/bidder/${n.address}`);
                      toast.success("입찰자 링크를 복사했습니다");
                    }}
                  >
                    <LinkIcon /> 입찰자 링크
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="text-muted-foreground"
                disabled={busy !== null}
                onClick={() => {
                  setBusy(n.address);
                  postAction("forget", { contract: n.address })
                    .then(() => {
                      toast.success("목록에서 제거했습니다 (체인 데이터는 그대로 남습니다)");
                      return load();
                    })
                    .catch((e: Error) => toast.error(e.message))
                    .finally(() => setBusy(null));
                }}
              >
                <Trash2Icon /> 목록에서 제거
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
