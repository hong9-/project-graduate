# ADR-014: 공개 무기한 지연 시 타임아웃 abortReveal

- 날짜: 2026-07-10
- 상태: Accepted — **ADR-017로 일부 개정** (타임아웃 앵커를 bidDeadline → finalizedAt으로 변경)

## 결정

`RevealPending`에서 **`revealTimeout`**(공고 시 constructor 고정, 예: 마감 후 30일) 경과 시 **누구나 `abortReveal()` 호출 가능** — 유찰 처리(`Failed`)하고 전원 입찰보증금 + 발주자 대금(ADR-013)을 pendingReturns에 적립한다. abort 이후에는 뒤늦게 유효한 복호화 증명이 나타나도 reveal이 불가(phase가 이미 Failed — one-shot 정합성 유지).

## 맥락

v0.9+ 셀프 릴레잉 구조에서 "콜백 미도착" 실패 모드는 소멸했지만(publicDecrypt는 무권한·반복 가능), **Zama relayer/KMS가 장기 오프라인**이면 reveal 자체가 불가능해 전원 자금이 잠긴다(SLA 미문서화 — 작업 1 검증). ADR-013으로 발주자 대금까지 에스크로에 들어가므로 "최악의 경우에도 자금은 회수된다"는 안전 속성이 필수가 됐다(구 open-questions #12).

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| escape 없이 한계로만 문서화 | 가용성 장애가 자금 영구 잠김으로 전이 — 발주자 대금 예치 채택 후엔 수용 불가 |
| 복호화 재요청 허용 | v0.9+에서 무의미 — 재시도는 이미 누구나 자유롭게 가능 |

## 결과

- constructor에 `revealTimeout` 추가. `abortReveal()`: `phase == RevealPending && now >= bidDeadline + revealTimeout` 검사.
- 트레이드오프 명시: 타임아웃 직전 KMS 복구 시 abort와 reveal의 경합 — 먼저 채굴되는 쪽이 승리(둘 다 정당한 종결이므로 무해).
- threat-model 가용성 한계 문구를 "자금 잠김 없음(타임아웃 환불)"으로 갱신.
- [data-model.md](../data-model.md) §2·§3 갱신.
