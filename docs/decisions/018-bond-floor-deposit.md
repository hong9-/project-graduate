# ADR-018: 이행보증금 하한 = 입찰보증금

- 날짜: 2026-07-10
- 상태: Accepted (ADR-012 개정)

## 결정

이행보증금을 `max(낙찰가 × performanceBondRate, fixedDeposit)`로 정의한다. 항상 `required >= fixedDeposit`이므로 ADR-012의 전환 규칙은 "입찰보증금 전액 전환 + 차액(`required − fixedDeposit`) 납부"로 단순해지고, 전환 잉여 환급 분기는 삭제된다.

## 맥락

2026-07-10 전체 검수에서 **페널티 역전**이 확인됐다: ADR-012 원안은 `required < fixedDeposit`일 때 잉여를 계약 시점에 즉시 환급했는데, 그러면 "계약 후 포기"(bond만 몰수)가 "미계약 포기"(보증금 전액 몰수)보다 저렴해진다. rate 라운딩으로 bond가 0이 되면 페널티가 아예 소멸했다. 하한을 입찰보증금으로 두면 계약 진입이 페널티를 줄이는 경로가 사라진다.

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| 전환 잉여를 종결 시점까지 보류(settle 반환/forfeit 몰수) | 효과는 동일하나 잉여 추적 상태와 회계 분기가 추가됨 — max 하한이 1줄로 동일 보장 |
| 현행 유지 + 한계 문서화 | 파일럿에서도 재현 가능한 인센티브 결함을 알고도 남길 이유 없음 |

## 결과

- `performanceBond()`는 storage가 아니라 view 함수로 재정의(낙찰가·rate·fixedDeposit에서 유도 — 저장 드리프트 원천 제거, 검수 지적 반영).
- `depositPerformanceBond`의 `msg.value == performanceBond() − fixedDeposit` 단일 검사.
- rate = 0 공고도 유효(bond = fixedDeposit) — 소액 조달에서 합리적.
- [ADR-012](012-performance-bond-rate-conversion.md)에 개정 표시.
