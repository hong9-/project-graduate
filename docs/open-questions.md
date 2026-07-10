# 미결 사항

> **AI 에이전트 규칙: 아래 항목은 임의로 확정하지 말 것.** 구현 중 결정이 필요해지면 사용자에게 물어라. 확정되면 ADR로 옮기고 여기서 삭제한다.
>
> 번호는 참조 안정성을 위해 재부여하지 않는다. 확정되어 이동된 항목:
> - 구 #2 → [ADR-008](decisions/008-floorprice-optional-param.md), 구 #5 → [ADR-009](decisions/009-deadline-boundary-strict.md), 구 #6 → [ADR-010](decisions/010-reverse-mode-docs-only.md) (2026-07-09)
> - 구 #4(KMS 신뢰 파라미터) → 작업 1에서 온체인 실측(13서명자/임계값 7)으로 확정, [threat-model.md](threat-model.md) §2에 기재 (2026-07-09)
> - 구 #7(HCU 대응) → [ADR-011](decisions/011-max-bids-cap.md) MAX_BIDS=20, chunked는 보류 옵션 (2026-07-10)
> - 구 #8 → [ADR-012](decisions/012-performance-bond-rate-conversion.md) 낙찰가 비율 + 입찰보증금 전환, 구 #9 → [ADR-016](decisions/016-key-delivery-offchain.md) 순수 오프체인, 구 #10 → [ADR-013](decisions/013-buyer-escrow-at-notice.md) 공고 시 maxBudget 전액 예치, 구 #11 → [ADR-015](decisions/015-inspection-early-forfeit-single-deadline.md) 거부 2표 조기 forfeit + 단일 기한, 구 #12 → [ADR-014](decisions/014-abort-reveal-timeout.md) 타임아웃 abortReveal (2026-07-10)

## 1. 보증금의 기밀 토큰(ERC-7984) 전환

- 현행: 평문 ETH 고정액 ([ADR-004](decisions/004-fixed-deposit.md))
- 쟁점: public deposit은 납부 사실이 공개됨 (금액은 전원 동일이라 입찰가 누출은 없음)
- 조건: 1·2단계 파일럿 검증 후 재검토. 인터페이스에만 전환 가능성 반영

## 3. 차순위 낙찰 재도입 시점

- 현행: v1 미포함, 재공고 ([ADR-006](decisions/006-no-second-place-v1.md))
- 설계는 합의됨: 1·2위 동시 암호문 추적 + "1위 미이행" 조건부 복호화
- 조건: Sepolia 파일럿에서 finalize 가스·복호화 플로우 검증 후
