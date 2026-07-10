# ADR-011: finalize HCU 한도 대응은 입찰 수 상한(MAX_BIDS = 20)

- 날짜: 2026-07-10
- 상태: Accepted

## 결정

`submitBid`에 **`MAX_BIDS = 20` 상한**을 강제한다(초과 제출은 revert). finalize는 단일 트랜잭션 O(n) 루프를 유지한다. **chunked finalize(호출당 k건 처리, running minimum 상태 이월)는 기각이 아니라 보류** — 참가 수요가 상한을 넘는 시나리오가 실제로 필요해지면 적용한다. Phase enum의 `Closed` 상태와 tally 핸들의 storage 보관은 chunked 전환에 호환되도록 이미 설계돼 있다.

## 맥락

fhEVM은 tx당 HCU 순차 깊이 한도(5M)가 있고, 개찰 루프는 running minimum의 순차 의존 체인 때문에 깊이 +226k/건이 누적된다. 이론·실측 모두 **tx당 22건이 상한**(n=22 성공 depth 4,972,032, n=23 revert — 2026-07-10 목 HCULimit 실측, test/SealedProcurement.ts). 상한을 강제하지 않으면 23건 이상 접수 시 개찰이 불가능해져 전원 보증금이 잠기는 상태가 생긴다. 20은 경계(22)에서 안전 마진을 둔 값이며, 조달 입찰의 통상 참가 규모(한 자릿수~십수 건)를 충분히 수용한다.

## 기각·보류된 대안

| 대안 | 처리 |
|---|---|
| (b) chunked finalize | **보류** — 상한 없는 참가를 열어주지만 개찰 중 상태 노출 구간·부분 개찰 재진입 방지 등 상태 머신 복잡도가 커짐. v1 파일럿(입찰 3~5건)에 불필요. 필요 시 이 ADR을 Superseded 처리하고 적용 |
| 상한 미강제 (현상 유지) | 기각 — 23건 이상 접수 시 개찰 불능 + 보증금 잠김 |
| 상한을 공고 파라미터화 | 기각 — 상한의 근거가 프로토콜 한도(HCU)이지 비즈니스 규칙이 아님. 파라미터화하면 22 초과 설정 실수 여지만 생김 |

## 결과

- `SealedProcurement.sol`에 `MAX_BIDS = 20` 상수 + `TooManyBids` revert. 테스트: 20건 접수·개찰 성공, 21건째 revert.
- 참가 희망자가 20을 초과하는 조달은 v1 범위 밖 — README·논문 한계 절에 명시.
- HCU 한도가 프로토콜 업그레이드로 변하면 상수 재산정(근거: [open-questions 구 #7 실측](../thesis-notes.md) §6).
