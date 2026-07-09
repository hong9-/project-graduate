# 미결 사항

> **AI 에이전트 규칙: 아래 항목은 임의로 확정하지 말 것.** 구현 중 결정이 필요해지면 사용자에게 물어라. 확정되면 ADR로 옮기고 여기서 삭제한다.

## 1. 보증금의 기밀 토큰(ERC-7984) 전환

- 현행: 평문 ETH 고정액 ([ADR-004](decisions/004-fixed-deposit.md))
- 쟁점: public deposit은 납부 사실이 공개됨 (금액은 전원 동일이라 입찰가 누출은 없음)
- 조건: 1·2단계 파일럿 검증 후 재검토. 인터페이스에만 전환 가능성 반영

## 2. floorPrice 덤핑 하한 사용 여부

- 후보: `FHE.ge(price, floorPrice)`를 유효 플래그에 AND — 스켈레톤에 선택 사항으로 표기됨
- 결정 기준: 조달 시나리오에서 덤핑 방지가 요구사항인지, floorPrice 공개가 입찰 전략에 미치는 영향

## 3. 차순위 낙찰 재도입 시점

- 현행: v1 미포함, 재공고 ([ADR-006](decisions/006-no-second-place-v1.md))
- 설계는 합의됨: 1·2위 동시 암호문 추적 + "1위 미이행" 조건부 복호화
- 조건: Sepolia 파일럿에서 finalize 가스·복호화 플로우 검증 후

## 4. KMS 신뢰 파라미터

- threshold 몇-of-몇 가정으로 문서화할 것인가 (fhEVM이 제공하는 값 확인 필요)
- decryption proof를 온체인에서 어디까지 검증 가능한가 — 환경 검증(status.md 작업 1)에서 확인

## 5. 마감 경계 처리 기준

- 마감 시각과 같은 블록에 포함된 입찰의 유효 판정 기준 (`<` vs `<=`, 블록 경계 정의)
- `block.timestamp` 수 초 조작 여지 → 분 단위 여유는 확정, 경계 규칙만 미결

## 6. 방향 반전(최고가 경매 모드) 지원 범위

- 목표에 "방향 반전 시 최고가 경매로 전환 가능"이 있음 — v1 컨트랙트에 방향 플래그를 넣을지, 별도 컨트랙트로 할지, 문서상 확장 가능성만 언급할지

## 7. finalize의 tx당 FHE 연산량(HCU) 한도 대응

- 쟁점: finalize는 입찰당 `and + lt + select×2`를 한 tx에서 도는 O(n) 루프 — fhEVM의 tx당 HCU 상한을 넘으면 개찰 자체가 불가. 특히 eaddress select는 160비트 연산이라 비쌈
- 후보: (a) 공고 시 입찰 수 상한, (b) chunked finalize — 호출당 k건 처리하고 running minimum 상태 저장, (c) eaddress 대신 암호문 인덱스(euint32) 추적 — bids 배열이 공개라 정보량 동일, `FHE.asEaddress` 지원 불확실성도 우회
- 선행: 정확한 HCU 한도와 연산별 비용을 환경 검증([status.md](status.md) 작업 1)에서 확인 후 결정
