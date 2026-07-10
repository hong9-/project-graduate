# 위협 모델 및 알려진 한계

원본: [research/thinking-handoff.md](research/thinking-handoff.md) §7

## 1. 알려진 한계 (README·발표 자료·감사 시 명시할 것)

- 참여 **사실**과 참여자 **수**는 공개 — 참가자가 극소수면 그 자체가 정보다.
- **전원 무효 유찰의 구조적 누출**: 유효 입찰 0건 유찰이 공개되는 순간, 모든 참가자의 입찰가가 maxBudget 초과였다는 사실이 개인 단위로 드러난다(입찰자 1명이면 그 패자의 입찰가 정보가 그대로 공개). "어느 입찰이 무효였는지도 비공개" 보장의 유일한 예외 — 유찰 공개는 환불에 필수라 회피 불가.
- KMS 임계값 위원회·코프로세서 네트워크 **가용성 의존** — relayer/KMS가 멈추면 공개(reveal) 불가 (SLA 미문서화). 단 v0.9+ 셀프 릴레잉 구조라 "콜백 미도착" 모드는 없음 — 누구나 `publicDecrypt` 재시도·reveal 제출 가능하므로 순수 가용성 리스크만 남고, **장기 장애 시에도 자금 잠김은 없음** (revealTimeout 후 `abortReveal` 유찰·전원 환불, [ADR-014](decisions/014-abort-reveal-timeout.md) — 남는 피해는 절차 지연·재공고 비용). 신뢰 모델: 13노드 중 임계값 미만 담합 가정.
- FHE 연산 비용 → 저빈도·고가치(조달)에 적합, 고빈도 경매엔 부적합. 참가 규모도 **MAX_BIDS = 20으로 제한**([ADR-011](decisions/011-max-bids-cap.md) — HCU 깊이 한도) — 초대형 공개 입찰은 chunked finalize(보류 옵션) 적용 전까지 범위 밖.
- fhEVM은 메인넷 반년 차(2025-12-30 가동) 신기술 → Sepolia 파일럿 필수, 버전 간 API 변동 가능.
- `block.timestamp` 조작 여지(수 초) → 마감은 분 단위 이상 여유. 마감 경계는 strict 상보 분할로 확정([ADR-009](decisions/009-deadline-boundary-strict.md)).
- 실물 인도는 오프체인 사건 — 온체인은 검수 서명 **이후의 정산 무결성**만 보장한다.

## 2. 공격과 완화

| 공격 | 완화 |
|---|---|
| 예산 초과·허수 입찰 | 제출 시 `FHE.le(price, maxBudget)` ebool 플래그 → 개찰에서 자동 배제 (무효 여부도 비공개) |
| 무효 암호문 삽입 | `FHE.fromExternal` + inputProof (플랫폼 ZK 입력 검증) |
| 보증금으로 입찰가 추론 | 전원 동일 고정액 보증금 |
| 중복 입찰 | 주소당 1회 (`hasBid`) |
| 환불 단계 DoS | pull 패턴 (push 송금 금지) |
| 공개~정산 사이 재진입 | 상태 머신으로 reveal 전 finalize 재호출·정산 진입 차단, reveal은 one-shot 플래그 |
| 동률 조작 | strict `FHE.lt` — 먼저 제출한 유효 입찰이 자연 우선, 규칙 명문화 |
| 파라미터 변조 | maxBudget·마감·보증금액은 공고 후 변경 불가 |
| KMS·코프로세서 위원회 담합 | 복호화(KMS)뿐 아니라 **입력 검증도 위원회 신뢰에 의존** — ZKPoK는 오프체인 검증되고 온체인은 코프로세서 attestation 서명만 확인([data-model.md](data-model.md) §1). **확정 수치 (2026-07-09, 작업 1)**: KMS 13노드 MPC(2/3 다수결, AWS Nitro Enclave 내 실행 — litepaper), 공개 복호화의 온체인 검증은 KMSVerifier가 **등록 서명자 13명 중 ≥7명의 EIP-712 서명** 요구 (Sepolia KMSVerifier `0xbE0E…311A` eth_call 실측: getKmsSigners()=13, getThreshold()=7). rotation/slashing은 프로토콜 계층 사안, 한계로 문서화 |
| finalize 지연 후 abortReveal 그리핑 | 타임아웃 앵커를 finalize 시각으로 고정([ADR-017](decisions/017-relative-windows.md)) — finalize를 미뤄도 abort 가능 시점이 함께 밀리므로 유찰 강제 불가 (2026-07-10 검수에서 발견·해소) |
| 계약 후 포기 페널티 역전 | 이행보증금 하한 = 입찰보증금([ADR-018](decisions/018-bond-floor-deposit.md)) — 계약 진입이 페널티를 줄이는 경로 차단 (2026-07-10 검수에서 발견·해소) |
| 위조 복호화 결과 제출 | reveal이 누구나 호출 가능하므로 위조 평문 제출 시도 가능 → `FHE.checkSignatures`가 핸들 순서·평문 ABI에 EIP-712로 바인딩된 KMS 서명(≥7/13)을 검증, 불일치 시 revert. 재제출(재생)은 one-shot `revealed` 플래그로 차단 — **재생 방지는 dApp 책임** (플랫폼 미제공) |

## 3. 구현 시 체크리스트

- [ ] 유효 입찰 0건 경로: clearIdx=`uint32.max` reveal 시 유찰 분기 + 전원 환불
- [ ] 입찰자 0명 / 1명 경로
- [ ] reveal 재생 방지: one-shot `revealed` 플래그 + 상태 머신 (콜백 아님 — 셀프 릴레잉, [architecture.md](architecture.md) §3)
- [ ] `FHE.makePubliclyDecryptable`은 비가역 — bestPrice·bestIdx 최종 핸들 2개 외 절대 호출 금지 (특히 개별 입찰 핸들)
- [ ] submitBid에서 `FHE.allowThis(price)`·`FHE.allowThis(valid)` 필수 — 누락 시 finalize가 `SenderNotAllowed` revert
- [x] finalize 루프 HCU 깊이: n=22 성공/n=23 revert 실측(2026-07-10), `MAX_BIDS = 20` 상한 + 21건째 revert 테스트로 커버 (ADR-011)
- [ ] NFT/토큰이 아닌 ETH 보증금이므로 `msg.value == FIXED_DEPOSIT` 정확 일치 검사
- [ ] 마감 경계: `now < bidDeadline` 제출 / `now >= bidDeadline` 개찰 상보 분할 (ADR-009), 경계 블록 테스트
- [ ] floorPrice > 0일 때만 하한 검사 활성 (ADR-008), 미달 입찰 무효 배제 테스트
- [ ] fee-on-transfer 등 비표준 토큰 이슈: 결제 토큰 도입 시점에 검토
