export const PHASES = [
  "Open",
  "Closed",
  "RevealPending",
  "Revealed",
  "Contracted",
  "Inspected",
  "Settled",
  "Failed",
] as const;

export const PHASE_LABELS: Record<string, string> = {
  Open: "입찰 접수",
  Closed: "마감",
  RevealPending: "개찰 대기",
  Revealed: "낙찰 공개",
  Contracted: "계약 체결",
  Inspected: "검수 완료",
  Settled: "정산 완료",
  Failed: "유찰/실패",
};

export interface TxLogEntry {
  step: string;
  txHash: string;
  gasUsed: string;
  feeEth: string;
  wallMs: number;
  time: string;
}

export interface SignerInfo {
  index: number;
  address: string;
  role: string;
  balanceEth: string;
}

export interface BidRecord {
  slot: number;
  address: string;
  cid: string;
  proposalHash: string;
  fileName: string | null;
  txHash: string;
  time: string;
}

export interface DashboardState {
  network: string;
  chainId: number | null;
  mock: boolean;
  chainTime: number;
  contract: string | null;
  log: TxLogEntry[];
  decryptLatencyMs: number | null;
  lastTally: { clearPrice: string; clearIdx: string } | null;
  bidderCount: number;
  maxBidderSlots: number;
  bids: BidRecord[];
  signers: SignerInfo[];
  // present only when a contract is attached
  phase?: number;
  phaseName?: string;
  buyer?: string;
  arbiter?: string;
  maxBudgetGwei?: string;
  floorPriceGwei?: string;
  bidDeadline?: string;
  fixedDepositEth?: string;
  performanceBondRateBp?: string;
  revealTimeout?: string;
  contractingWindow?: string;
  deliveryWindow?: string;
  finalizedAt?: string;
  revealedAt?: string;
  contractedAt?: string;
  bidCount?: string;
  maxBids?: string;
  winner?: string | null;
  winningPriceGwei?: string | null;
  performanceBondEth?: string | null;
  escrowEth?: string;
  pendingReturns?: Record<string, string>;
}

export interface NoticeSummary {
  address: string;
  createdAt: string;
  budgetGwei: string;
  bidderCount: number;
  active: boolean;
  missing?: boolean;
  phase?: number;
  phaseName?: string;
  bidCount?: string;
  bidDeadline?: string;
  maxBudgetGwei?: string;
  escrowEth?: string;
}

export interface ChainEvent {
  name: string;
  args: Record<string, string | number | boolean>;
  blockNumber: number;
  txHash: string;
  timestamp: number;
}

export interface BidResult extends TxLogEntry {
  slot: number;
  cid: string;
  proposalHash: string;
  aesKey: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body: unknown = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

export function getState(): Promise<DashboardState> {
  return request<DashboardState>("/api/state");
}

export function getEvents(): Promise<{ events: ChainEvent[] }> {
  return request<{ events: ChainEvent[] }>("/api/events");
}

export function getNotices(): Promise<{ notices: NoticeSummary[]; chainTime: number }> {
  return request<{ notices: NoticeSummary[]; chainTime: number }>("/api/notices");
}

export function postAction<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  return request<T>(`/api/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
