# ADR-007: 개찰 승자 추적은 암호문 인덱스(euint32)

- 날짜: 2026-07-09
- 상태: Accepted

## 결정

finalize의 running winner를 `eaddress`가 아니라 **`euint32` 인덱스**로 추적한다. 복호화 콜백에서 `bids[decryptedIdx].bidder`로 주소를 복원한다. 유찰 sentinel은 `type(uint32).max` (bestPrice의 `type(uint64).max`와 병행 판정).

## 맥락

`bids` 배열과 입찰자 주소는 평문 공개(spec §3)이므로, 인덱스 복호화는 주소 복호화와 **정보량이 동일**하다. 반면 비용은 다르다: select가 160비트(eaddress) 대신 32비트 연산이 되어 개찰 루프의 HCU가 절감되고(finalize O(n) 루프의 tx당 HCU 한도 문제 — open-questions #7 — 완화), 스켈레톤이 자체 표기했던 `FHE.asEaddress` 변환 API 지원 불확실성도 회피한다.

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| eaddress 추적 (스켈레톤 초안) | select가 160비트 연산으로 비쌈, asEaddress 변환 API 검증 부담. 정보량 이득 없음 |
| 두 방식 모두 프로덕션 구현 | 불필요한 복잡도 — 비교는 벤치 스크립트로 충분 |

## 결과

- eaddress 방식과의 HCU·가스 비교는 **별도 벤치 스크립트로 측정해 논문 평가 절(C5) 데이터로 사용한다** ([thesis-notes.md](../thesis-notes.md) §6, 2026-07-09 사용자 확정).
- [open-questions.md](../open-questions.md) #7의 후보 (c)가 이 ADR로 확정되어, #7에는 (a) 입찰 수 상한 vs (b) chunked finalize만 남는다.
- [data-model.md](../data-model.md) §2의 tally 구조가 이 결정을 반영한다.
