# ADR-002: 기술 스택은 Zama fhEVM

- 날짜: 2026-07-08
- 상태: Accepted

## 결정

Zama fhEVM (Solidity, euint64/eaddress/ebool, FHE.lt/select, KMS 임계값 복호화)을 사용한다. 개발·파일럿은 Sepolia 테스트넷.

## 맥락

패턴 C(ADR-001)를 실제로 돌릴 수 있는 온체인 FHE 플랫폼이 필요. fhEVM은 2025-12-30 메인넷 가동, 입력 ZK 증명(`fromExternal` + inputProof)과 임계값 복호화가 플랫폼에 내장되어 커스텀 회로가 불필요.

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| 순수 MPC 프로토콜 | 온체인 통합 미성숙 |
| Bulletproofs 기반 range proof 조합 | 온체인 검증 가스 과다 |
| 자체 TFHE/BFV 코프로세서 | 졸업프로젝트 범위 대비 구현량 과다 |

## 결과

- 메인넷 반년 차 신기술 → API가 버전 간 변동 가능. **구현 전 공식 문서로 타입명·import 경로·콜백 패턴 검증 필수.**
- KMS 위원회 가용성·신뢰 가정에 의존 (threat-model.md 참조).
