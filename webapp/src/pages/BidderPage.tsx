import { KeyRoundIcon, PartyPopperIcon, ShieldCheckIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { CopyButton } from "@/components/copy-button";
import { Dropzone, type PickedFile } from "@/components/dropzone";
import { OnchainLog } from "@/components/onchain-log";
import { PhaseStepper } from "@/components/phase-stepper";
import { PriceInput } from "@/components/price-input";
import { Stat, StatGrid } from "@/components/stat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useDashboardState } from "@/hooks/use-dashboard-state";
import { postAction, type BidResult, type DashboardState } from "@/lib/api";
import { formatChainTime, formatDuration, formatEth, formatGwei, shortAddr, withCommas } from "@/lib/format";

interface StoredBid extends BidResult {
  fileName: string | null;
  priceGwei: string;
}

const bidKey = (contract: string, slot: string) => `sp-bid-${contract.toLowerCase()}-${slot}`;

function loadStoredBid(contract: string, slot: string): StoredBid | null {
  try {
    const raw = localStorage.getItem(bidKey(contract, slot));
    return raw ? (JSON.parse(raw) as StoredBid) : null;
  } catch {
    return null;
  }
}

export default function BidderPage() {
  const { contract } = useParams();
  const navigate = useNavigate();
  const { state, error, refresh } = useDashboardState();
  const [entered, setEntered] = useState("");

  if (!contract) {
    const valid = /^0x[0-9a-fA-F]{40}$/.test(entered.trim());
    return (
      <AppShell state={state} subtitle="입찰자">
        <Card tint="blue" className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle>공고 ID 입력</CardTitle>
            <CardDescription>발주자에게 받은 공고 ID(컨트랙트 주소)를 입력하세요.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Input placeholder="0x…" value={entered} onChange={(e) => setEntered(e.target.value)} />
            <Button disabled={!valid} onClick={() => navigate(`/bidder/${entered.trim()}`)}>
              입장
            </Button>
          </CardContent>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell state={state} subtitle="입찰자">
      {error && <p className="text-destructive mb-4 text-sm">API 연결 실패: {error}</p>}
      <BidderBody contract={contract} state={state} refresh={() => void refresh()} />
    </AppShell>
  );
}

function BidderBody({ contract, state, refresh }: { contract: string; state: DashboardState | null; refresh: () => void }) {
  const attachTried = useRef(false);

  // If the server session has no contract yet, attach this one automatically.
  useEffect(() => {
    if (!state || attachTried.current) return;
    if (state.contract === null) {
      attachTried.current = true;
      postAction("attach", { contract })
        .then(refresh)
        .catch((e: Error) => toast.error(`공고 연결 실패: ${e.message}`));
    }
  }, [state, contract, refresh]);

  if (!state) return <p className="text-muted-foreground text-sm">불러오는 중…</p>;

  if (state.contract && state.contract.toLowerCase() !== contract.toLowerCase()) {
    return (
      <Card tint="amber" className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>다른 공고가 진행 중입니다</CardTitle>
          <CardDescription>
            데모 서버 세션은 한 번에 한 공고만 다룹니다. 현재 세션: <span className="font-mono">{shortAddr(state.contract)}</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="outline"
            onClick={() => {
              postAction("attach", { contract })
                .then(() => {
                  toast.success("이 공고로 전환했습니다 (세션 로그 초기화)");
                  refresh();
                })
                .catch((e: Error) => toast.error(e.message));
            }}
          >
            이 공고로 전환
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (state.phase === undefined) return <p className="text-muted-foreground text-sm">공고 연결 중…</p>;
  return <BidderPanel contract={contract} state={state} refresh={refresh} />;
}

function BidderPanel({ contract, state, refresh }: { contract: string; state: DashboardState; refresh: () => void }) {
  const [slot, setSlot] = useState("1");
  const [price, setPrice] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [storedBid, setStoredBid] = useState<StoredBid | null>(() => loadStoredBid(contract, "1"));

  useEffect(() => {
    setStoredBid(loadStoredBid(contract, slot));
  }, [contract, slot]);

  const phase = state.phase!;
  const chainTime = state.chainTime;
  const bidDeadline = Number(state.bidDeadline ?? 0);
  const open = phase === 0 && chainTime < bidDeadline;

  const slotInfo = state.signers.find((s) => s.index === parseInt(slot) + 1);
  const myAddress = slotInfo?.address;
  const alreadyBid = state.bids.some((b) => b.slot === parseInt(slot));
  const isWinner = state.winner != null && myAddress != null && state.winner === myAddress;
  const myPending = myAddress ? state.pendingReturns?.[myAddress] : undefined;

  const budget = BigInt(state.maxBudgetGwei ?? "0");
  const floor = BigInt(state.floorPriceGwei ?? "0");
  const priceNum = price === "" ? null : BigInt(price);
  const priceError = useMemo(() => {
    if (priceNum === null) return null;
    if (priceNum > budget) return `예산 상한(${withCommas(budget.toString())} gwei)을 초과합니다.`;
    if (priceNum < floor) return `최저 입찰가(${withCommas(floor.toString())} gwei) 미만입니다.`;
    return null;
  }, [priceNum, budget, floor]);

  const submit = () => {
    if (!file || priceNum === null || priceError) return;
    setBusy(true);
    postAction<BidResult>("bid", { slot: parseInt(slot), priceGwei: price, fileName: file.name, fileBase64: file.base64 })
      .then((r) => {
        const stored: StoredBid = { ...r, fileName: file.name, priceGwei: price };
        localStorage.setItem(bidKey(contract, slot), JSON.stringify(stored));
        setStoredBid(stored);
        setFile(null);
        setPrice("");
        toast.success("입찰 제출 완료 — 입찰가는 암호문으로 봉인되었습니다.");
        refresh();
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <Card tint="indigo">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="font-mono text-sm">{contract}</CardTitle>
            <CopyButton value={contract} />
          </div>
          <CardDescription>
            {open
              ? `입찰 마감까지 ${formatDuration(bidDeadline - chainTime)} (${formatChainTime(bidDeadline)})`
              : "입찰 접수가 마감되었습니다."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <PhaseStepper phase={phase} />
          <StatGrid>
            <Stat label="예산 상한" value={formatGwei(state.maxBudgetGwei)} />
            <Stat label="최저 입찰가" value={formatGwei(state.floorPriceGwei)} />
            <Stat label="입찰 보증금" value={formatEth(state.fixedDepositEth)} hint="제출 시 자동 첨부" />
            <Stat label="접수된 입찰" value={`${String(state.bidCount ?? 0)} / ${state.bidderCount}`} />
          </StatGrid>
          <Separator />
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label>내 입찰자 슬롯 (데모 계정)</Label>
            <Select value={slot} onValueChange={setSlot}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: state.bidderCount }, (_, i) => {
                  const n = i + 1;
                  const s = state.signers.find((x) => x.index === n + 1);
                  const taken = state.bids.some((b) => b.slot === n);
                  return (
                    <SelectItem key={n} value={String(n)}>
                      입찰자 {n} — {shortAddr(s?.address)} {taken ? "· 제출됨" : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {storedBid && (
        <Card tint="emerald">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheckIcon className="text-success size-5" /> 내 입찰 (입찰자 {storedBid.slot})
            </CardTitle>
            <CardDescription>이 브라우저에만 저장된 기록입니다. AES 키는 낙찰 시 발주자에게 오프체인으로 전달하세요.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <KV label="입찰가" value={`${withCommas(storedBid.priceGwei)} gwei`} />
            <KV label="제안서" value={storedBid.fileName ?? "(텍스트)"} />
            <KV label="IPFS CID" value={storedBid.cid} copy mono />
            <KV label="제안서 해시" value={storedBid.proposalHash} copy mono />
            <KV label="AES-256 키" value={storedBid.aesKey} copy mono icon={<KeyRoundIcon className="size-3.5" />} />
          </CardContent>
        </Card>
      )}

      {open && !alreadyBid && (
        <Card tint="blue">
          <CardHeader>
            <CardTitle>입찰 제출</CardTitle>
            <CardDescription>
              제안서는 AES-256-GCM으로 암호화되어 IPFS에 올라가고, 입찰가는 FHE 암호문으로 컨트랙트에 제출됩니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-1.5">
              <Label>제안서 파일</Label>
              <Dropzone file={file} onFile={setFile} disabled={busy} />
            </div>
            <div className="grid gap-1.5 sm:max-w-xs">
              <Label htmlFor="price">입찰가 (gwei)</Label>
              <PriceInput id="price" value={price} onChange={setPrice} placeholder="예: 8,000" invalid={!!priceError} disabled={busy} />
              {priceError ? (
                <p className="text-destructive text-xs">{priceError}</p>
              ) : (
                <p className="text-muted-foreground text-xs">천 단위 구분 기호가 자동 적용됩니다.</p>
              )}
            </div>
            <Button disabled={busy || !file || priceNum === null || !!priceError} onClick={submit}>
              {busy ? "암호화·제출 중…" : `입찰 제출 (보증금 ${formatEth(state.fixedDepositEth, 4)} 첨부)`}
            </Button>
          </CardContent>
        </Card>
      )}

      {open && alreadyBid && !storedBid && (
        <Card tint="slate">
          <CardContent className="text-muted-foreground py-6 text-sm">
            이 슬롯은 이미 입찰을 제출했습니다. 다른 슬롯을 선택하세요.
          </CardContent>
        </Card>
      )}

      {phase >= 3 && phase !== 7 && (
        <Card tint="amber">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {isWinner ? (
                <>
                  <PartyPopperIcon className="text-warning size-5" /> 낙찰되었습니다
                </>
              ) : (
                "개찰 결과"
              )}
            </CardTitle>
            <CardDescription>
              낙찰자 {shortAddr(state.winner)} · 낙찰가 {formatGwei(state.winningPriceGwei)} — 패자의 입찰가는 영원히 공개되지
              않습니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {isWinner && phase === 3 && (
              <Button
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  postAction("bond")
                    .then(() => {
                      toast.success("이행보증금 예치 완료 — 계약이 체결되었습니다.");
                      refresh();
                    })
                    .catch((e: Error) => toast.error(e.message))
                    .finally(() => setBusy(false));
                }}
              >
                이행보증금 예치 ({formatEth(state.performanceBondEth ?? null, 4)})
              </Button>
            )}
            {isWinner && phase > 3 && <Badge variant="success">계약 진행 중 — 발주자 검수·정산을 기다리세요.</Badge>}
            {!isWinner && myPending && (
              <div className="flex items-center gap-3">
                <span className="text-sm">환불 가능: {Number(myPending).toFixed(6)} ETH</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    postAction("withdraw", { signer: parseInt(slot) + 1 })
                      .then(() => {
                        toast.success("환불 인출 완료");
                        refresh();
                      })
                      .catch((e: Error) => toast.error(e.message))
                      .finally(() => setBusy(false));
                  }}
                >
                  보증금 환불 인출
                </Button>
              </div>
            )}
            {!isWinner && !myPending && alreadyBid && (
              <p className="text-muted-foreground text-sm">환불 대기 잔액이 없습니다 (이미 인출했거나 처리 전).</p>
            )}
          </CardContent>
        </Card>
      )}

      {phase === 7 && (
        <Card tint="rose">
          <CardHeader>
            <CardTitle>유찰 / 실패</CardTitle>
            <CardDescription>공고가 실패 처리되었습니다. 보증금은 인출 대기 잔액으로 환불됩니다.</CardDescription>
          </CardHeader>
          <CardContent>
            {myPending ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  postAction("withdraw", { signer: parseInt(slot) + 1 })
                    .then(() => {
                      toast.success("환불 인출 완료");
                      refresh();
                    })
                    .catch((e: Error) => toast.error(e.message))
                    .finally(() => setBusy(false));
                }}
              >
                보증금 환불 인출 ({Number(myPending).toFixed(6)} ETH)
              </Button>
            ) : (
              <p className="text-muted-foreground text-sm">이 슬롯에는 환불 대기 잔액이 없습니다.</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card tint="cyan">
        <CardHeader>
          <CardTitle>온체인 내역</CardTitle>
          <CardDescription>이 공고 컨트랙트가 체인에 남긴 공개 기록 — 입찰가는 어디에도 없습니다.</CardDescription>
        </CardHeader>
        <CardContent>
          <OnchainLog network={state.network} active limit={8} />
        </CardContent>
      </Card>
    </div>
  );
}

function KV({
  label,
  value,
  copy,
  mono,
  icon,
}: {
  label: string;
  value: string;
  copy?: boolean;
  mono?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground w-28 shrink-0 text-xs">{label}</span>
      <span className={`min-w-0 flex-1 truncate ${mono ? "font-mono text-xs" : ""}`}>
        {icon} {value}
      </span>
      {copy && <CopyButton value={value} />}
    </div>
  );
}
