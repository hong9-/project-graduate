import { ArrowRightIcon, BuildingIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDashboardState } from "@/hooks/use-dashboard-state";
import { shortAddr } from "@/lib/format";

export default function LandingPage() {
  const { state, error } = useDashboardState();
  const navigate = useNavigate();
  const [contractId, setContractId] = useState("");
  const idValid = /^0x[0-9a-fA-F]{40}$/.test(contractId.trim());

  return (
    <AppShell state={state}>
      <div className="mx-auto max-w-3xl">
        <div className="py-8 text-center">
          <h1 className="text-2xl font-bold tracking-tight">봉인입찰 조달 데모</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            입찰가는 FHE 암호문으로 제출되어 개찰까지 비공개 — 낙찰자와 낙찰가만 KMS 임계값 복호화로 공개됩니다.
          </p>
          {error && <p className="text-destructive mt-2 text-sm">API 연결 실패: {error} — 대시보드 서버가 떠 있는지 확인하세요.</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card tint="blue">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BuildingIcon className="size-5" /> 발주자
              </CardTitle>
              <CardDescription>공고 생성 · 입찰 설정 · 라이프사이클 관리</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-end gap-3">
              {state?.contract && (
                <p className="text-muted-foreground text-xs">진행 중 공고: {shortAddr(state.contract)}</p>
              )}
              <Button onClick={() => navigate("/buyer")}>
                발주자 콘솔 열기 <ArrowRightIcon />
              </Button>
            </CardContent>
          </Card>
          <Card tint="emerald">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UsersIcon className="size-5" /> 입찰자
              </CardTitle>
              <CardDescription>공고 ID(컨트랙트 주소)로 접속해 제안서와 입찰가 제출</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-end gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="contract-id">공고 ID</Label>
                <Input
                  id="contract-id"
                  placeholder="0x…"
                  value={contractId}
                  onChange={(e) => setContractId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && idValid) navigate(`/bidder/${contractId.trim()}`);
                  }}
                />
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" disabled={!idValid} onClick={() => navigate(`/bidder/${contractId.trim()}`)}>
                  입찰 참여 <ArrowRightIcon />
                </Button>
                {state?.contract && (
                  <Button variant="outline" onClick={() => navigate(`/bidder/${state.contract}`)}>
                    진행 중 공고로
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
