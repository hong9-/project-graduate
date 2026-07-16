import { ExternalLinkIcon, LinkIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { getEvents, type ChainEvent } from "@/lib/api";
import { formatChainTime, shortAddr, shortHash, weiToEth, withCommas } from "@/lib/format";
import { cn } from "@/lib/utils";

const EXPLORERS: Record<string, string> = { sepolia: "https://sepolia.etherscan.io" };

type Args = ChainEvent["args"];

interface EventMeta {
  label: string;
  dot: string;
  describe: (a: Args) => string;
}

/** Korean narration per event — worded to make the public/private boundary visible. */
const META: Record<string, EventMeta> = {
  BidSubmitted: {
    label: "입찰 접수",
    dot: "bg-blue-500",
    describe: (a) =>
      `${shortAddr(String(a.bidder))} — 입찰가는 암호문으로 봉인, 공개된 것은 제안서 해시 ${shortHash(String(a.proposalHash), 10)} · CID ${shortHash(String(a.proposalCID), 14)}뿐`,
  },
  RevealReady: {
    label: "개찰",
    dot: "bg-violet-500",
    describe: (a) => `암호문 상태로 최저가 선별 완료 (입찰 ${String(a.bidCount)}건) — KMS 복호화 대기 핸들 공개`,
  },
  PublicDecryptionVerified: {
    label: "KMS 검증",
    dot: "bg-violet-400",
    describe: () => "KMS 임계값 서명 검증 통과 — 복호화 결과가 온체인에서 확인됨",
  },
  Revealed: {
    label: "낙찰 공개",
    dot: "bg-amber-500",
    describe: (a) =>
      `낙찰자 ${shortAddr(String(a.winner))} · 낙찰가 ${withCommas(String(a.winningPrice))} gwei — 복호화되어 공개된 값은 이 2개가 전부`,
  },
  NoValidBid: {
    label: "유찰",
    dot: "bg-rose-500",
    describe: () => "유효 입찰 없음 — 개별 입찰가는 유찰 후에도 비공개 유지",
  },
  RevealAborted: {
    label: "공개 실패",
    dot: "bg-rose-500",
    describe: () => "공개 타임아웃 경과 — 유찰 처리, 전원 환불 대기 적립",
  },
  PerformanceBondDeposited: {
    label: "계약 체결",
    dot: "bg-emerald-500",
    describe: (a) => `${shortAddr(String(a.winner))} 이행보증금 ${weiToEth(a.amount)} 예치`,
  },
  InspectionSigned: {
    label: "검수 투표",
    dot: "bg-teal-500",
    describe: (a) => `${shortAddr(String(a.signer))} ${a.approve === true || a.approve === "true" ? "승인" : "거부"} (2-of-3)`,
  },
  Settled: {
    label: "정산",
    dot: "bg-emerald-600",
    describe: (a) => `낙찰자 ${shortAddr(String(a.winner))}에게 ${weiToEth(a.payment)} 지급 적립`,
  },
  Forfeited: {
    label: "몰수",
    dot: "bg-rose-600",
    describe: (a) => `${shortAddr(String(a.winner))} 계약 미이행 — ${weiToEth(a.penalty)} 몰수`,
  },
  RefundWithdrawn: {
    label: "환불 인출",
    dot: "bg-slate-400",
    describe: (a) => `${shortAddr(String(a.to))} ← ${weiToEth(a.amount)}`,
  },
};

export function OnchainLog({ network, active, limit }: { network: string; active: boolean; limit?: number }) {
  const [events, setEvents] = useState<ChainEvent[] | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (!active) return;
    const load = () =>
      getEvents()
        .then((r) => {
          if (alive.current) setEvents(r.events);
        })
        .catch(() => undefined); // transient RPC errors — keep the last good list
    load();
    const t = setInterval(load, 6000);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [active]);

  if (!active) return null;
  if (events === null) return <p className="text-muted-foreground text-sm">온체인 내역 불러오는 중…</p>;
  if (events.length === 0) return <p className="text-muted-foreground text-sm">이 컨트랙트가 발생시킨 이벤트가 아직 없습니다.</p>;

  const explorer = EXPLORERS[network];
  const newestFirst = [...events].reverse();
  const shown = limit ? newestFirst.slice(0, limit) : newestFirst;

  return (
    <ol className="grid gap-0">
      {shown.map((e, i) => {
        const meta = META[e.name] ?? {
          label: e.name,
          dot: "bg-slate-400",
          describe: (a: Args) => JSON.stringify(a),
        };
        return (
          <li key={`${e.txHash}-${e.name}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
            {i < shown.length - 1 && <span className="bg-border absolute top-4 left-[5px] h-full w-px" aria-hidden />}
            <span className={cn("relative mt-1.5 size-[11px] shrink-0 rounded-full", meta.dot)} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{meta.label}</Badge>
                <span className="text-muted-foreground text-xs">
                  {formatChainTime(e.timestamp)} · 블록 {e.blockNumber}
                </span>
                {explorer ? (
                  <a
                    href={`${explorer}/tx/${e.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-mono text-xs underline underline-offset-2"
                  >
                    {shortHash(e.txHash, 10)} <ExternalLinkIcon className="size-3" />
                  </a>
                ) : (
                  <span className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs">
                    <LinkIcon className="size-3" /> {shortHash(e.txHash, 10)}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm break-all">{meta.describe(e.args)}</p>
            </div>
          </li>
        );
      })}
      {limit && newestFirst.length > limit && (
        <li className="text-muted-foreground pl-6 text-xs">…외 {newestFirst.length - limit}건 (발주자 콘솔에서 전체 확인)</li>
      )}
    </ol>
  );
}
