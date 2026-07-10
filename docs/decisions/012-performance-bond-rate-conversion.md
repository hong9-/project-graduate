# ADR-012: 이행보증금은 낙찰가 비율 + 입찰보증금 자동 전환

- 날짜: 2026-07-10
- 상태: Accepted — **ADR-018로 일부 개정** (하한 = fixedDeposit, 잉여 환급 분기 삭제)

## 결정

이행보증금 = **낙찰가 × `performanceBondRate`** (비율은 공고 시 constructor에 고정, 예: 10%). 낙찰자의 입찰보증금(fixedDeposit)은 반환하지 않고 **이행보증금의 일부로 자동 전환**하며, 낙찰자는 차액(`winningPrice × rate − fixedDeposit`)만 추가 납부한다. 차액이 0 이하면 추가 납부 없이 전환만으로 충족(초과분은 pendingReturns 적립).

## 맥락

이행보증금은 이 시스템의 유일한 이행 강제 장치다(실물 인도는 오프체인, ADR-006은 미이행 시 재공고). 입찰보증금은 입찰가 힌트 차단을 위해 전원 동일 고정액(ADR-004)이라 계약 규모와 무관하므로, 이행 담보는 낙찰가에 비례해야 저가·고가 계약 모두에서 적정하다. 조달 관행(계약보증금 ~10%)과도 일치한다. reveal 콜백이 낙찰자 보증금만 pendingReturns 적립을 보류하는 현 구현과 자연스럽게 연결된다(구 open-questions #8).

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| 공고 시 고정액 | 계약 규모와 무관 — 저가 계약엔 과도, 고가 계약엔 담보 부족 |
| 비율만, 전환 없이 전액 신규 납부 | 낙찰자 자금 흐름이 불필요하게 무겁고, 보류된 입찰보증금의 별도 반환 경로가 추가로 필요 |

## 결과

- constructor에 `performanceBondRate`(bp 단위 권장, 예 1000 = 10%) 추가 — 공고 후 변경 불가 규칙에 편입.
- `depositPerformanceBond()`: `msg.value == required − fixedDeposit` 검사(전환분 반영). 상태 전이 Revealed → Contracted.
- 몰수(forfeit) 시 이행보증금 전액(전환분 포함)이 발주자에게 적립. 정산(settle) 시 전액 낙찰자 반환.
- [data-model.md](../data-model.md) §2·§3 갱신.
