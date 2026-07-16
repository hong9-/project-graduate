import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { TxLogEntry } from "@/lib/api";
import { shortHash, withCommas } from "@/lib/format";

export function TxLog({ log }: { log: TxLogEntry[] }) {
  if (log.length === 0) return <p className="text-muted-foreground text-sm">아직 실행된 트랜잭션이 없습니다.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>단계</TableHead>
          <TableHead className="text-right">가스</TableHead>
          <TableHead className="text-right">수수료 (ETH)</TableHead>
          <TableHead className="text-right">소요 (ms)</TableHead>
          <TableHead>tx</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {log.map((e, i) => (
          <TableRow key={`${e.txHash}-${i}`}>
            <TableCell>{e.step}</TableCell>
            <TableCell className="text-right tabular-nums">{withCommas(e.gasUsed)}</TableCell>
            <TableCell className="text-right tabular-nums">{Number(e.feeEth).toFixed(6)}</TableCell>
            <TableCell className="text-right tabular-nums">{e.wallMs}</TableCell>
            <TableCell className="text-muted-foreground font-mono text-xs">{shortHash(e.txHash, 12)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
