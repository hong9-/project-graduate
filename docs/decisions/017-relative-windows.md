# ADR-017: 개찰 이후 기한은 직전 단계 기준 상대 윈도

- 날짜: 2026-07-10
- 상태: Accepted (ADR-014·015의 기한 정의를 개정)

## 결정

개찰 이후의 모든 기한을 절대 시각(`deliveryDeadline`)에서 **직전 단계 시각 기준 상대 윈도**로 전환한다:

| 단계 | 앵커 | 윈도 (공고 파라미터) |
|---|---|---|
| reveal 대기 | `finalizedAt` (finalize 실행 시각) | `revealTimeout` — 경과 시 `abortReveal` 가능 |
| 계약(이행보증금 예치) | `revealedAt` | `contractingWindow` — 경과 시 미계약 forfeit(입찰보증금 몰수) 가능 |
| 인도·검수 | `contractedAt` | `deliveryWindow` — 경과 시(승인 2표 미충족) forfeit 가능 |

경계는 전부 ADR-009의 strict 규약으로 통일: **`now < 앵커+윈도`에서 행위 허용, `now >= 앵커+윈도`부터 대응 수단 활성**.

## 맥락

2026-07-10 전체 검수에서 절대 시각 설계의 결함 3건이 확인됐다(CONFIRMED):

1. **abortReveal 그리핑**: 타임아웃이 `bidDeadline` 앵커라, 공격자가 finalize를 타임아웃 이후까지 미뤘다가 finalize→abortReveal을 연속 호출하면 유효한 복호화 증명이 존재할 수 없어(핸들이 방금 공개됨) 유찰을 강제하고 보증금을 회수할 수 있었다.
2. **계약 윈도 0**: reveal 시점에 상한이 없어 KMS 지연으로 reveal이 `deliveryDeadline` 이후에 도착하면 낙찰자가 무과실로 즉시 몰수 대상이 됐다.
3. **검수 윈도 압축**: 계약·인도·검수가 단일 기한을 공유해 마감 직전 계약자는 검수받을 블록이 없었다.

상대 윈도는 세 결함을 구조적으로 제거한다: 어떤 지연이 발생해도 각 단계는 항상 자기 윈도 전체를 보장받는다.

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| 절대 시각 유지 + constructor 제약(`deliveryDeadline > bidDeadline + revealTimeout + 여유`) | abortReveal 앵커는 어차피 수정해야 하고, reveal이 늦을수록 계약 윈도가 압축되는 문제가 잔존 |
| 검수 기한만 별도 절대 시각 추가 | 시각 파라미터가 늘수록 조합 오류 여지만 증가 — 상대 윈도가 더 단순 |

## 결과

- constructor 파라미터: `deliveryDeadline` 제거, `contractingWindow`·`deliveryWindow` 추가 (모두 0 금지). storage에 `finalizedAt`·`revealedAt`·`contractedAt` 기록.
- ADR-014의 "bidDeadline + revealTimeout" 앵커, ADR-015의 "deliveryDeadline 단일 기한"은 이 ADR로 개정됨 (거부 2표 조기 forfeit·표 번복·2표 통과 규칙은 유지).
- "낙찰자 미계약 시 contractingWindow 경과 후 입찰보증금 몰수" 규칙이 이 ADR로 정식 문서화됨 (검수에서 ADR 부재 지적 해소).
- 트레이드오프: 절차 종료 시각이 사전에 확정되지 않음(각 단계 실행 시각에 의존) — 조달 공고문에는 "최대 소요 기간"으로 안내.
