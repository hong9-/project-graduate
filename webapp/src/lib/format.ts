/** Insert thousands separators into a digit string ("1234567" -> "1,234,567"). */
export function withCommas(digits: string): string {
  const clean = digits.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Strip separators back to a plain digit string ("1,234" -> "1234"). */
export function stripCommas(value: string): string {
  return value.replace(/\D/g, "");
}

export function formatGwei(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined) return "-";
  return `${withCommas(String(value))} gwei`;
}

export function shortAddr(addr: string | null | undefined): string {
  if (!addr) return "-";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortHash(hash: string | null | undefined, head = 10): string {
  if (!hash) return "-";
  return hash.length > head + 2 ? `${hash.slice(0, head)}…` : hash;
}

export function formatEth(value: string | null | undefined, digits = 6): string {
  if (value === null || value === undefined) return "-";
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return `${n.toLocaleString("en-US", { maximumFractionDigits: digits })} ETH`;
}

/** Seconds -> "3일 2시간" style Korean duration. */
export function formatDuration(totalSec: number): string {
  if (totalSec <= 0) return "0초";
  const units: Array<[number, string]> = [
    [86400, "일"],
    [3600, "시간"],
    [60, "분"],
    [1, "초"],
  ];
  const parts: string[] = [];
  let rest = Math.floor(totalSec);
  for (const [size, label] of units) {
    const q = Math.floor(rest / size);
    if (q > 0) {
      parts.push(`${q}${label}`);
      rest -= q * size;
    }
    if (parts.length === 2) break;
  }
  return parts.join(" ") || "0초";
}

export function formatChainTime(unixSec: number | string | null | undefined): string {
  if (unixSec === null || unixSec === undefined) return "-";
  const n = Number(unixSec);
  if (!Number.isFinite(n) || n === 0) return "-";
  return new Date(n * 1000).toLocaleString("ko-KR", { hour12: false });
}

export function weiToEth(wei: string | number | boolean): string {
  const n = Number(wei) / 1e18;
  if (Number.isNaN(n)) return String(wei);
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 6 })} ETH`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
