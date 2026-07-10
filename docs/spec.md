# 스펙 — FHE 봉인입찰 조달 시스템

상태: 확정 (2026-07-08 사용자 확인 완료)
원본: [research/thinking-handoff.md](research/thinking-handoff.md)

## 1. 목표

블록체인 기반 **조달형 입찰 시스템** (최저가 낙찰, 방향 반전 시 최고가 경매로 전환 가능):

1. 입찰자는 **제안서(PDF) + 입찰가 + 보증금**을 제출한다.
2. 입찰가는 개찰까지, 패자의 입찰가는 영원히 **아무에게도 공개되지 않는다** — 담합·프론트러닝·잠수 문제를 구조적으로 제거.
3. 낙찰자와 낙찰가는 검증 가능하게 공개된다 (KMS 임계값 복호화).
4. 낙찰 후 **실물 인도 → 검수 → 대금/보증금 정산**까지 온체인 에스크로로 처리한다.

## 2. 비목표 (v1에서 풀지 않는 문제)

- 입찰자 익명성 — 참여 사실·주소는 평문 공개 (조달 관행과 일치)
- 참여자 수 은닉
- 범용 NFT 최고가/Vickrey 경매 — 보류, [research/fhe_auction_zkp_handoff.md](research/fhe_auction_zkp_handoff.md) 참조
- 최고가 경매 모드 — v1 코드 미반영. 비교 연산자·초기값·유효 조건 치환만으로 전환 가능함을 설계 문서로만 서술 ([ADR-010](decisions/010-reverse-mode-docs-only.md))
- 차순위 낙찰 — 1위 미이행 시 재공고 ([ADR-006](decisions/006-no-second-place-v1.md))
- 퍼블릭 멤풀 검열/프론트러닝 완전 방지

## 3. 공개/비공개 경계 (핵심 설계 원칙)

| 층 | 데이터 |
|---|---|
| **암호문 (FHE)** | 입찰 가격, 유효 플래그, 개찰 중간값(잠정 최저가·잠정 승자) |
| **평문 온체인** | 입찰자 주소, 제안서 해시/CID, 타임스탬프, 보증금 납부 사실, **최종 낙찰자·낙찰가 2개만** |
| **오프체인** | 제안서 PDF 원문(AES 암호화, IPFS), 실물 인도, 검수 판단 |

## 4. 확정 프로토콜 규칙

| 규칙 | 내용 | 근거 |
|---|---|---|
| 보증금 | 전원 동일 고정액 (예: 추정가격의 5%) | 예치액이 입찰가 힌트가 되는 것을 차단 ([ADR-004](decisions/004-fixed-deposit.md)) |
| 환불 | pull 패턴 (pendingReturns + withdraw) | push 송금은 DoS 벡터 |
| 허수 입찰 필터 | 제출 시 `FHE.le(price, maxBudget)` → ebool 유효 플래그로 보관, 개찰에서 자동 배제. 어느 입찰이 무효였는지도 비공개 — 예외: 전원 무효 유찰 시 전원 초과 사실이 드러남([threat-model.md](threat-model.md) §1) | 무효 여부 자체가 정보 누출 |
| 덤핑 하한 | 공고 파라미터 `floorPrice` (0이면 비활성). `floorPrice > 0`이면 유효 플래그에 `FHE.ge(price, floorPrice)` AND — 하한 미달도 무효 사실 비공개로 배제 | [ADR-008](decisions/008-floorprice-optional-param.md) |
| 마감 경계 | 제출은 `now < bidDeadline`, 개찰은 `now >= bidDeadline` — 상보 분할로 동시 가능 블록 없음 | [ADR-009](decisions/009-deadline-boundary-strict.md) |
| 동률 처리 | 먼저 제출한 유효 입찰 우선 — strict `FHE.lt` 비교로 자연 성립 | deterministic, 구현 비용 0. VRF·commitmentHash 방식 기각 |
| 중복 입찰 | 주소당 1회 (`hasBid` 매핑) | |
| 입찰 수 상한 | `MAX_BIDS = 20` — 초과 제출 revert. 개찰 HCU 순차 깊이 한도(tx당 ~22건 실측) 대응, chunked finalize는 보류 옵션 | [ADR-011](decisions/011-max-bids-cap.md) |
| 공고 파라미터 | maxBudget·마감 시각·보증금액은 공고 후 변경 불가 | |
| 검수 | 2-of-3 다중서명 (발주자+낙찰자+중재자 — buyer/arbiter는 입찰 불가). 승인 2표 → 통과, **거부 2표 → 조기 몰수**, 인도·검수 윈도(계약 후 deliveryWindow) 종료까지 미충족 → 몰수. 윈도 내 표 번복 허용 | [ADR-005](decisions/005-inspection-2of3.md), [ADR-015](decisions/015-inspection-early-forfeit-single-deadline.md)·[017](decisions/017-relative-windows.md) |
| 이행보증금 | **max(낙찰가 × rate, 입찰보증금)** — 계약 후 포기가 미계약보다 저렴해지는 역전 차단. 입찰보증금 자동 전환 + 차액 납부 | [ADR-012](decisions/012-performance-bond-rate-conversion.md)·[018](decisions/018-bond-floor-deposit.md) |
| 대금 에스크로 | 발주자가 **공고 시 maxBudget 전액 예치**, 낙찰 확정 시 차액 즉시 환급 — 발주자 신뢰 불요 | [ADR-013](decisions/013-buyer-escrow-at-notice.md) |
| 공개 타임아웃 | **finalize + revealTimeout** 경과 시 누구나 `abortReveal` → 유찰·전원 환불 (finalize 앵커 — 지연 악용 불가). 최악에도 자금 잠김 없음 | [ADR-014](decisions/014-abort-reveal-timeout.md)·[017](decisions/017-relative-windows.md) |
| 제안서 키 전달 | 순수 오프체인 (이행보증금 예치와 동시 이행 관례). 분쟁은 검수 거부로 흡수 | [ADR-016](decisions/016-key-delivery-offchain.md) |
| 상대 윈도 | 개찰 이후 기한은 직전 단계 앵커 + 윈도(revealTimeout/contractingWindow/deliveryWindow). 지연이 다음 단계의 시간을 잠식하지 못함. 미계약 시 contractingWindow 경과 후 입찰보증금 몰수 | [ADR-017](decisions/017-relative-windows.md) |
| 가격 단위 | 입찰가·예산·낙찰가는 uint64 **gwei** (상한 ~1.8e10 ETH), ETH 이동은 ×1 gwei 환산 | [ADR-019](decisions/019-price-unit-gwei.md) |

## 5. 필수 엣지 케이스 (테스트 시나리오)

1. 입찰자 0명 → 유찰
2. 입찰자 1명 → 정상 낙찰
3. 동률 입찰 → 먼저 제출한 쪽이 낙찰
4. 유효 입찰 0건 (전원 maxBudget 초과) → winner가 `address(0)`, best가 `uint64.max`로 복호화됨 → 유찰 처리 + 전원 보증금 환불
5. 중복 입찰 시도 → revert
6. 보증금 불일치 → revert
7. 마감 후 제출 → revert (경계: `timestamp == bidDeadline` 블록에서 제출 revert + finalize 성공, ADR-009)
8. floorPrice 미달 입찰 → 무효로 개찰에서 배제 (사실 비공개) / `floorPrice == 0`이면 하한 검사 생략 (ADR-008)

### 검증 예시 (최저가 조달)

입찰 A=1000, B=800, C=900 → winner=B, price=800, A·C의 입찰가는 영구 비공개.
