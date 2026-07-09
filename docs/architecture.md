# 아키텍처

상태: 확정된 골격 (세부 API는 fhEVM 최신 문서로 검증 필요)
원본: [research/thinking-handoff.md](research/thinking-handoff.md) §4–5

## 1. 전체 플로우

```
공고 → 입찰(PDF AES 암호화→IPFS, 가격 FHE 암호화 + 고정 보증금 제출)
  → 개찰(finalize: 암호문 상태로 running minimum 탐색)
  → 공개(KMS 임계값 복호화 — 낙찰자·낙찰가 2개 값만, 비동기 콜백)
  → 탈락 보증금 환불(pull)
  → 계약(이행보증금 예치 + 낙찰자가 발주자에게 제안서 복호화 키 전달)
  → 이행·검수(실물 인도, 2-of-3 다중서명)
  → 정산(대금 + 보증금 반환 / 몰수)
```

## 2. 컴포넌트

| 컴포넌트 | 역할 |
|---|---|
| `SealedProcurement.sol` | 공고, 입찰 접수(FHE 입력 검증 포함), 개찰, 복호화 요청, 환불, 이행 에스크로, 정산 |
| Bidder Client | 입찰가 암호화(relayer SDK, inputProof 생성), PDF AES 암호화 → IPFS 업로드 |
| fhEVM Coprocessor | 암호문 비교(`FHE.lt`), 선택(`FHE.select`), running minimum 유지 |
| KMS (임계값 복호화) | 개찰 후 낙찰자·낙찰가만 복호화, 비동기 콜백으로 전달 |
| IPFS | 암호화된 제안서 PDF 저장 (온체인엔 keccak256 해시 + CID만) |

## 3. 컨트랙트 설계 요점

- **입력 검증**: `FHE.fromExternal(encPrice, inputProof)` — 플랫폼 제공 ZK 입력 증명 사용. 커스텀 회로 없음.
- **유효 플래그**: 제출 시 `FHE.le(price, maxBudget)`을 ebool로 저장. (+선택: `floorPrice` 덤핑 하한 — 미결, [open-questions.md](open-questions.md) 참조)
- **개찰**: O(n) 루프. `better = FHE.and(valid, FHE.lt(price, best))` → `FHE.select`로 best/winner 갱신. 전 과정 암호문 유지.
- **복호화**: `FHE.allowThis(best/winner)` 후 KMS에 요청. **콜백 수신 전 finalize 재호출·중복 요청·정산 진입을 상태 머신으로 차단** (재진입 방지).
- **상태 머신**: `Open → Closed → DecryptionRequested → Revealed → (Contracted → Inspected → Settled | Failed/유찰)` 형태로 명시적 관리.
- **보증금액**: 공고마다 다르므로 constructor에서 immutable로 설정 — 스켈레톤의 `constant FIXED_DEPOSIT` 표기는 자리표시자.

합의된 스켈레톤 코드는 [research/thinking-handoff.md](research/thinking-handoff.md) §5 참조.
**주의: 스켈레톤의 import 경로·타입명(euint64, eaddress, externalEuint64)·복호화 콜백(Gateway/Oracle) 패턴·저장 핸들의 ACL 허가 시점(`FHE.allowThis`)·tx당 HCU 한도는 대화 시점 지식이므로, 구현 전 https://docs.zama.org 에서 최신 API를 확인하고 이 문서를 갱신할 것.**

## 4. 예정 스택

- Solidity ^0.8.24 + Zama fhEVM ([ADR-002](decisions/002-zama-fhevm.md))
- Hardhat + Zama 공식 hardhat 템플릿
- 배포: Sepolia 테스트넷 파일럿 → (졸업프로젝트 범위에서는 메인넷 불필요)
