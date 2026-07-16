import { ClockIcon, ExternalLinkIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { CopyButton } from "@/components/copy-button";
import { NoticeList } from "@/components/notice-list";
import { OnchainLog } from "@/components/onchain-log";
import { PhaseStepper } from "@/components/phase-stepper";
import { PriceInput } from "@/components/price-input";
import { Stat, StatGrid } from "@/components/stat";
import { TxLog } from "@/components/tx-log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDashboardState } from "@/hooks/use-dashboard-state";
import { postAction, type DashboardState } from "@/lib/api";
import { formatChainTime, formatDuration, formatEth, formatGwei, shortAddr, shortHash } from "@/lib/format";

const BID_WINDOWS = [
  { v: "300", l: "5분" },
  { v: "900", l: "15분" },
  { v: "3600", l: "1시간" },
  { v: "86400", l: "24시간" },
];
const LONG_WINDOWS = [
  { v: "3600", l: "1시간" },
  { v: "86400", l: "24시간" },
  { v: "259200", l: "3일" },
];

export default function BuyerPage() {
  const { state, error, refresh } = useDashboardState();
  const [tab, setTab] = useState("create");
  const autoSwitched = useRef(false);

  // Land on the manage tab when a notice is already in progress.
  useEffect(() => {
    if (!autoSwitched.current && state?.contract) {
      autoSwitched.current = true;
      setTab("manage");
    }
  }, [state?.contract]);

  return (
    <AppShell state={state} subtitle="발주자 콘솔">
      {error && <p className="text-destructive mb-4 text-sm">API 연결 실패: {error}</p>}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="list">공고 목록</TabsTrigger>
          <TabsTrigger value="create">입찰 생성</TabsTrigger>
          <TabsTrigger value="manage">입찰 관리</TabsTrigger>
        </TabsList>
        <TabsContent value="list">
          <NoticeList
            onManage={() => {
              void refresh();
              setTab("manage");
            }}
          />
        </TabsContent>
        <TabsContent value="create">
          <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
            <CreateNoticeCard
              maxSlots={state?.maxBidderSlots ?? 18}
              onCreated={() => {
                void refresh();
                setTab("manage");
              }}
            />
            <AttachCard onAttached={() => {
              void refresh();
              setTab("manage");
            }} />
          </div>
        </TabsContent>
        <TabsContent value="manage">
          {state?.contract && state.phase !== undefined ? (
            <ManagePanel state={state} refresh={() => void refresh()} />
          ) : (
            <Card>
              <CardContent className="text-muted-foreground py-10 text-center text-sm">
                연결된 공고가 없습니다. “공고 목록” 탭에서 기존 공고를 고르거나 “입찰 생성” 탭에서 새 공고를 올리세요.
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function CreateNoticeCard({ maxSlots, onCreated }: { maxSlots: number; onCreated: () => void }) {
  const [budget, setBudget] = useState("10000");
  const [floor, setFloor] = useState("0");
  const [bidderCount, setBidderCount] = useState("3");
  const [bidWindow, setBidWindow] = useState("900");
  const [depositEth, setDepositEth] = useState("0.001");
  const [rateBp, setRateBp] = useState("1000");
  const [revealTimeout, setRevealTimeout] = useState("86400");
  const [contracting, setContracting] = useState("86400");
  const [delivery, setDelivery] = useState("86400");
  const [busy, setBusy] = useState(false);

  const budgetInvalid = budget === "" || BigInt(budget || "0") === 0n;
  const floorInvalid = floor !== "" && budget !== "" && BigInt(floor || "0") > BigInt(budget || "0");

  const submit = async () => {
    setBusy(true);
    try {
      const r = await postAction<{ contract: string }>("notice", {
        budgetGwei: budget,
        floorGwei: floor || "0",
        bidderCount: parseInt(bidderCount),
        bidWindowSec: parseInt(bidWindow),
        depositEth,
        rateBp,
        revealTimeoutSec: parseInt(revealTimeout),
        contractingSec: parseInt(contracting),
        deliverySec: parseInt(delivery),
      });
      toast.success(`공고 배포 완료: ${shortAddr(r.contract)} (예산 전액 에스크로 예치)`);
      onCreated();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card tint="blue">
      <CardHeader>
        <CardTitle>새 공고 (입찰 생성 · 설정)</CardTitle>
        <CardDescription>
          컨트랙트 배포와 동시에 예산 전액이 에스크로로 예치됩니다. 가격·예산 단위는 gwei입니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="budget">예산 상한 (gwei)</Label>
            <PriceInput id="budget" value={budget} onChange={setBudget} invalid={budgetInvalid} placeholder="10,000" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="floor">최저 입찰가 (gwei, 0 = 없음)</Label>
            <PriceInput id="floor" value={floor} onChange={setFloor} invalid={floorInvalid} placeholder="0" />
            {floorInvalid && <p className="text-destructive text-xs">최저가가 예산을 넘을 수 없습니다.</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>입찰자 수 (데모 슬롯)</Label>
            <Select value={bidderCount} onValueChange={setBidderCount}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: maxSlots }, (_, i) => String(i + 1)).map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}명
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">hardhat 계정이 입찰자 슬롯으로 배정됩니다 (최대 {maxSlots}명).</p>
          </div>
          <div className="grid gap-1.5">
            <Label>입찰 접수 기간</Label>
            <Select value={bidWindow} onValueChange={setBidWindow}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BID_WINDOWS.map((o) => (
                  <SelectItem key={o.v} value={o.v}>
                    {o.l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="deposit">입찰 보증금 (ETH)</Label>
            <Input id="deposit" value={depositEth} onChange={(e) => setDepositEth(e.target.value)} inputMode="decimal" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rate">이행보증금 요율 (bp)</Label>
            <Input id="rate" value={rateBp} onChange={(e) => setRateBp(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
            <p className="text-muted-foreground text-xs">{rateBp ? `낙찰가의 ${(parseInt(rateBp) / 100).toFixed(2)}%` : "-"}</p>
          </div>
          <div className="grid gap-1.5">
            <Label>공개(KMS) 타임아웃</Label>
            <Select value={revealTimeout} onValueChange={setRevealTimeout}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LONG_WINDOWS.map((o) => (
                  <SelectItem key={o.v} value={o.v}>
                    {o.l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>계약 체결 기한</Label>
            <Select value={contracting} onValueChange={setContracting}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LONG_WINDOWS.map((o) => (
                  <SelectItem key={o.v} value={o.v}>
                    {o.l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>인도 기한</Label>
            <Select value={delivery} onValueChange={setDelivery}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LONG_WINDOWS.map((o) => (
                  <SelectItem key={o.v} value={o.v}>
                    {o.l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Button disabled={busy || budgetInvalid || floorInvalid} onClick={() => void submit()}>
          {busy ? "배포 중…" : "공고 배포 (예산 예치)"}
        </Button>
      </CardContent>
    </Card>
  );
}

function AttachCard({ onAttached }: { onAttached: () => void }) {
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = /^0x[0-9a-fA-F]{40}$/.test(addr.trim());
  return (
    <Card tint="slate">
      <CardHeader>
        <CardTitle>기존 공고 연결</CardTitle>
        <CardDescription>이미 배포된 SealedProcurement 주소를 세션에 연결합니다.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Input placeholder="0x…" value={addr} onChange={(e) => setAddr(e.target.value)} />
        <Button
          variant="outline"
          disabled={!valid || busy}
          onClick={() => {
            setBusy(true);
            postAction("attach", { contract: addr.trim() })
              .then(() => {
                toast.success("공고 연결 완료");
                onAttached();
              })
              .catch((e: Error) => toast.error(e.message))
              .finally(() => setBusy(false));
          }}
        >
          연결
        </Button>
      </CardContent>
    </Card>
  );
}

function ManagePanel({ state, refresh }: { state: DashboardState; refresh: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [inspectSigner, setInspectSigner] = useState("0");
  const [inspectApprove, setInspectApprove] = useState(true);

  const phase = state.phase!;
  const chainTime = state.chainTime;
  const bidDeadline = Number(state.bidDeadline ?? 0);
  const revealAbortAt = Number(state.finalizedAt ?? 0) + Number(state.revealTimeout ?? 0);
  const forfeitAt = Number(state.revealedAt ?? 0) + Number(state.contractingWindow ?? 0);
  const bidderUrl = `${window.location.origin}/bidder/${state.contract}`;

  const run = (name: string, action: string, body: Record<string, unknown> = {}) => {
    setBusy(name);
    postAction(action, body)
      .then(() => {
        toast.success(`${name} 완료`);
        refresh();
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(null));
  };

  const timeTravel = (label: string, to: number) => {
    setBusy(label);
    postAction("advance-time", { to })
      .then(() => {
        toast.success(`체인 시간을 ${formatChainTime(to)}(으)로 이동`);
        refresh();
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(null));
  };

  return (
    <div className="grid gap-4">
      <Card tint="indigo">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="font-mono text-sm">{state.contract}</CardTitle>
            <CopyButton value={state.contract!} />
            <Badge variant="secondary">
              입찰 {String(state.bidCount ?? 0)} / 슬롯 {state.bidderCount}
            </Badge>
            {state.decryptLatencyMs !== null && <Badge variant="outline">KMS 복호화 {state.decryptLatencyMs}ms</Badge>}
          </div>
          <CardDescription className="flex flex-wrap items-center gap-2">
            입찰자 접속 링크:
            <span className="font-mono text-xs">{bidderUrl}</span>
            <CopyButton value={bidderUrl} />
            <Link to={`/bidder/${state.contract}`} className="inline-flex items-center gap-1 underline underline-offset-2">
              열기 <ExternalLinkIcon className="size-3" />
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <PhaseStepper phase={phase} />
          <StatGrid>
            <Stat label="예산 상한" value={formatGwei(state.maxBudgetGwei)} />
            <Stat label="최저 입찰가" value={formatGwei(state.floorPriceGwei)} />
            <Stat label="입찰 마감" value={formatChainTime(state.bidDeadline)} hint={`체인 시간 ${formatChainTime(chainTime)}`} />
            <Stat label="에스크로 잔액" value={formatEth(state.escrowEth)} />
            <Stat label="입찰 보증금" value={formatEth(state.fixedDepositEth)} />
            <Stat label="이행보증 요율" value={`${Number(state.performanceBondRateBp ?? 0) / 100}%`} />
            {state.winner && <Stat label="낙찰자" value={shortAddr(state.winner)} />}
            {state.winningPriceGwei != null && <Stat label="낙찰가" value={formatGwei(state.winningPriceGwei)} />}
          </StatGrid>

          <Separator />
          <ActionRow
            phase={phase}
            winnerSignerIndex={state.signers.find((s) => s.address === state.winner)?.index ?? null}
            chainTime={chainTime}
            bidDeadline={bidDeadline}
            revealAbortAt={revealAbortAt}
            forfeitAt={forfeitAt}
            mock={state.mock}
            busy={busy}
            run={run}
            timeTravel={timeTravel}
            inspectSigner={inspectSigner}
            setInspectSigner={setInspectSigner}
            inspectApprove={inspectApprove}
            setInspectApprove={setInspectApprove}
          />
        </CardContent>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card tint="violet">
          <CardHeader>
            <CardTitle>접수된 입찰</CardTitle>
            <CardDescription>입찰가는 FHE 암호문으로만 제출되어 개찰 전에는 어디에도 표시되지 않습니다.</CardDescription>
          </CardHeader>
          <CardContent>
            {state.bids.length === 0 ? (
              <p className="text-muted-foreground text-sm">아직 접수된 입찰이 없습니다.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>슬롯</TableHead>
                    <TableHead>주소</TableHead>
                    <TableHead>제안서</TableHead>
                    <TableHead>IPFS CID</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {state.bids.map((b) => (
                    <TableRow key={b.slot}>
                      <TableCell>입찰자 {b.slot}</TableCell>
                      <TableCell className="font-mono text-xs">{shortAddr(b.address)}</TableCell>
                      <TableCell className="max-w-32 truncate text-xs">{b.fileName ?? "(텍스트)"}</TableCell>
                      <TableCell className="font-mono text-xs">{shortHash(b.cid, 14)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card tint="teal">
          <CardHeader>
            <CardTitle>참여자 · 환불</CardTitle>
            <CardDescription>환불은 pull 패턴 — 잔액이 잡힌 계정만 인출할 수 있습니다.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>역할</TableHead>
                  <TableHead>주소</TableHead>
                  <TableHead className="text-right">잔액 (ETH)</TableHead>
                  <TableHead className="text-right">인출 대기</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.signers.map((s) => {
                  const pending = state.pendingReturns?.[s.address];
                  return (
                    <TableRow key={s.index}>
                      <TableCell>{s.role}</TableCell>
                      <TableCell className="font-mono text-xs">{shortAddr(s.address)}</TableCell>
                      <TableCell className="text-right tabular-nums">{Number(s.balanceEth).toFixed(4)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pending ? Number(pending).toFixed(6) : "-"}</TableCell>
                      <TableCell className="text-right">
                        {pending && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy !== null}
                            onClick={() => run(`인출 (${s.role})`, "withdraw", { signer: s.index })}
                          >
                            인출
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Card tint="cyan">
        <CardHeader>
          <CardTitle>온체인 내역</CardTitle>
          <CardDescription>
            체인이 직접 기록한 이벤트 이력 — 서버 세션과 무관하게 재시작·재연결 후에도 유지되며, 누구나 검증할 수 있습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OnchainLog network={state.network} active />
        </CardContent>
      </Card>

      <Card tint="slate">
        <CardHeader>
          <CardTitle>트랜잭션 로그 (세션)</CardTitle>
          <CardDescription>이 서버 세션에서 실행한 트랜잭션의 가스·수수료·소요 시간입니다.</CardDescription>
        </CardHeader>
        <CardContent>
          <TxLog log={state.log} />
        </CardContent>
      </Card>
    </div>
  );
}

function ActionRow(props: {
  phase: number;
  winnerSignerIndex: number | null;
  chainTime: number;
  bidDeadline: number;
  revealAbortAt: number;
  forfeitAt: number;
  mock: boolean;
  busy: string | null;
  run: (name: string, action: string, body?: Record<string, unknown>) => void;
  timeTravel: (label: string, to: number) => void;
  inspectSigner: string;
  setInspectSigner: (v: string) => void;
  inspectApprove: boolean;
  setInspectApprove: (v: boolean) => void;
}) {
  const { phase, chainTime, bidDeadline, revealAbortAt, forfeitAt, mock, busy, run, timeTravel } = props;
  const disabled = busy !== null;

  if (phase === 0) {
    const open = chainTime < bidDeadline;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-sm">
          {open ? `마감까지 ${formatDuration(bidDeadline - chainTime)}` : "입찰 마감 시간이 지났습니다."}
        </span>
        {mock && open && (
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => timeTravel("시간 이동", bidDeadline)}>
            <ClockIcon /> 마감 시각으로 이동 (mock)
          </Button>
        )}
        <Button disabled={disabled || open} onClick={() => run("개찰 (finalize)", "finalize")}>
          개찰 — 암호문 최저가 선별
        </Button>
      </div>
    );
  }
  if (phase === 2) {
    const canAbort = chainTime >= revealAbortAt;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => run("낙찰 공개 (reveal)", "reveal")}>
          낙찰자·낙찰가 공개 (KMS 복호화)
        </Button>
        {mock && !canAbort && (
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => timeTravel("시간 이동", revealAbortAt)}>
            <ClockIcon /> 공개 타임아웃 경과 (mock)
          </Button>
        )}
        <Button variant="destructive" disabled={disabled || !canAbort} onClick={() => run("공개 실패 처리 (abort)", "abort")}>
          공개 타임아웃 — 전원 환불
        </Button>
      </div>
    );
  }
  if (phase === 3) {
    const canForfeit = chainTime >= forfeitAt;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => run("이행보증금 예치 (데모 대행)", "bond")}>
          낙찰자 이행보증금 예치 (데모 대행)
        </Button>
        {mock && !canForfeit && (
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => timeTravel("시간 이동", forfeitAt)}>
            <ClockIcon /> 계약 기한 경과 (mock)
          </Button>
        )}
        <Button variant="destructive" disabled={disabled || !canForfeit} onClick={() => run("미이행 몰수 (forfeit)", "forfeit")}>
          계약 미체결 몰수
        </Button>
      </div>
    );
  }
  if (phase === 4) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-muted-foreground w-full text-xs">
          검수는 발주자·낙찰자·중재자 2-of-3 투표입니다. 승인 두 표가 모이면 검수 통과, 인도 기한까지 표를 바꿀 수 있습니다.
        </p>
        <div className="flex items-center gap-2">
          <Label className="text-muted-foreground">검수자</Label>
          <Select value={props.inspectSigner} onValueChange={props.setInspectSigner}>
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">발주자</SelectItem>
              <SelectItem value="1">중재자</SelectItem>
              {props.winnerSignerIndex !== null && <SelectItem value={String(props.winnerSignerIndex)}>낙찰자</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Switch checked={props.inspectApprove} onCheckedChange={props.setInspectApprove} id="approve" />
          <Label htmlFor="approve">{props.inspectApprove ? "승인" : "반려"}</Label>
        </div>
        <Button
          disabled={disabled}
          onClick={() =>
            run(`검수 ${props.inspectApprove ? "승인" : "반려"}`, "inspect", {
              signer: parseInt(props.inspectSigner),
              approve: props.inspectApprove,
            })
          }
        >
          검수 제출
        </Button>
      </div>
    );
  }
  if (phase === 5) {
    return (
      <Button disabled={disabled} onClick={() => run("정산 (settle)", "settle")}>
        정산 — 낙찰가 지급 · 잔액 환불
      </Button>
    );
  }
  if (phase === 6) return <p className="text-success text-sm font-medium">정산 완료 — 참여자별 인출만 남았습니다.</p>;
  if (phase === 7) return <p className="text-destructive text-sm font-medium">유찰/실패 — 예치금은 인출 대기 잔액으로 환불됩니다.</p>;
  return <RefreshCwIcon className="text-muted-foreground size-4 animate-spin" />;
}
