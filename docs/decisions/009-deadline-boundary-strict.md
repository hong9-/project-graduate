# ADR-009: 마감 경계는 strict 부등호로 상보 분할

- 날짜: 2026-07-09
- 상태: Accepted

## 결정

입찰 제출은 `block.timestamp < bidDeadline`에서만 허용하고, 개찰(finalize)은 `block.timestamp >= bidDeadline`부터 허용한다. 두 조건이 정확히 상보적이므로 어떤 블록에서도 "제출과 개찰이 동시에 가능한" 시각이 존재하지 않는다.

## 맥락

`block.timestamp == bidDeadline`인 블록의 입찰을 받을지의 경계 규칙이 미결이었다(open-questions 구 #5). submitBid와 finalize의 게이트 연산자가 상보적이지 않으면 같은 블록에서 입찰과 개찰이 모두 가능한 모순 구간이 생긴다. 검증자의 수 초 timestamp 조작 여지는 "마감은 분 단위 이상 여유" 규칙(threat-model §1)으로 이미 흡수돼 있다.

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| `<=` 제출 / `>` 개찰 | 마감 정각 블록까지 받는 실익이 없고, 잠정 구현·문서가 이미 strict 기준 |

## 결과

- [data-model.md](../data-model.md) §2 bidDeadline 주석과 §3 submitBid/finalize 게이트에서 미결 표시 제거.
- 테스트 케이스: `timestamp == bidDeadline` 블록에서 제출 revert + finalize 성공.
