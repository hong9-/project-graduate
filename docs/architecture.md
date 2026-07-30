# 아키텍처

상태: 확정된 골격 (fhEVM API 환경 검증 완료 — 2026-07-09, @fhevm/solidity 0.11.1 기준)
원본: [research/thinking-handoff.md](research/thinking-handoff.md) §4–5

## 1. 전체 플로우

```
공고 → 입찰(PDF AES 암호화→IPFS, 가격 FHE 암호화 + 고정 보증금 제출)
  → 개찰(finalize: 암호문 상태로 running minimum 탐색)
  → 공개(낙찰 인덱스·낙찰가 핸들 2개만 공개복호화 마킹 + 이벤트 발행
        → 오프체인에서 누구나 relayer publicDecrypt로 평문+KMS 증명 획득
        → 누구나 reveal tx 제출, 온체인 FHE.checkSignatures로 검증)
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
| fhEVM Coprocessor | 입력 ZKPoK 오프체인 검증·attestation 서명, 암호문 비교(`FHE.lt`), 선택(`FHE.select`), running minimum 유지 |
| KMS (임계값 복호화) | 공개복호화 마킹된 낙찰 인덱스·낙찰가만 임계값 복호화 — **13노드 MPC, 온체인 검증 임계값 7/13** (Sepolia KMSVerifier 실측). 결과는 릴레이어 경유 오프체인 반환 — **온체인 푸시(오라클 콜백) 없음** |
| Zama Relayer | 입력 ZKPoK를 Gateway로 중계, `publicDecrypt` 공개 복호화 중개 (Sepolia는 API 키 불요) |
| IPFS | 암호화된 제안서 PDF 저장 (온체인엔 keccak256 해시 + CID만) |

## 3. 컨트랙트 설계 요점

- **입력 검증 (2단계)**: 입찰가 ZKPoK는 **오프체인에서** 검증된다 — 클라이언트가 relayer SDK로 암호문+ZKPoK 생성 → Gateway 경유 코프로세서들이 검증·핸들 도출·서명. 온체인 `FHE.fromExternal(encPrice, inputProof)`의 `inputProof`는 ZKPoK 원문이 아니라 **코프로세서 attestation(서명 묶음)**이며, InputVerifier가 서명과 (contract, user) 바인딩을 검사한다. 커스텀 회로 없음. 상세: [data-model.md](data-model.md) §1 (2026-07-09 공식 문서 검증 완료)
- **유효 플래그**: 제출 시 `FHE.le(price, maxBudget)`을 ebool로 저장. 스칼라 오버로드(`FHE.le(euint64, uint64)`)가 있어 평문 비교값의 `asEuint64` 감싸기 불필요. floorPrice > 0이면 `FHE.ge(price, floorPrice)` AND ([ADR-008](decisions/008-floorprice-optional-param.md)).
- **ACL**: FHE 연산 결과 핸들은 transient(트랜잭션 한정) 권한만 자동 부여되므로, **storage에 저장하는 price/valid 핸들은 submitBid에서 `FHE.allowThis` 필수** — 누락 시 finalize가 `SenderNotAllowed`로 revert (호스트 컨트랙트 소스 검증 완료).
- **개찰**: O(n) 루프. `better = FHE.and(valid, FHE.lt(price, best))` → `FHE.select`로 best/winner 갱신. 승자는 euint32 인덱스로 추적([ADR-007](decisions/007-winner-index-euint32.md)). 전 과정 암호문 유지. HCU 순차 깊이 한도(5M/tx)로 tx당 약 22건이 상한 — **`MAX_BIDS = 20` 상한으로 대응 확정, chunked finalize는 보류 옵션** ([ADR-011](decisions/011-max-bids-cap.md)).
- **공개(reveal) — 셀프 릴레잉**: v0.9에서 오라클 콜백(`FHE.requestDecryption` + requestId)이 **제거**되어 현재는 ① 개찰 종료 시 `FHE.makePubliclyDecryptable(bestPrice, bestIdx)` + 핸들 이벤트 발행 → ② 오프체인에서 누구나 `publicDecrypt([핸들 2개])`로 평문+`decryptionProof` 획득 → ③ 누구나 호출 가능한 reveal 함수가 `FHE.checkSignatures(handles, abi.encode(price, idx), proof)`로 검증(실패 시 revert) 후 결과 확정 — 인코딩 순서는 핸들 배열 `[bestPrice, bestIdx]`와 동일하게 **price 먼저** (구현 SealedProcurement.sol:307과 일치, 2026-07-22 정정). **재생 방지 플래그는 dApp이 직접 구현**해야 하며, 핸들 배열 순서와 평문 ABI 인코딩 순서가 증명에 바인딩되므로 정확히 일치해야 한다. `makePubliclyDecryptable`은 비가역 — 최종 결과 핸들 2개 외에는 절대 호출 금지.
- **상태 머신**: `Open → Closed → RevealPending → Revealed → (Contracted → Inspected → Settled | Failed/유찰)`. RevealPending(구 DecryptionRequested)은 "핸들 공개 마킹 완료, 증명 제출 대기" 의미. reveal 함수의 one-shot 플래그가 재생·재진입을 차단.
- **보증금액**: 공고마다 다르므로 constructor에서 immutable로 설정 — 스켈레톤의 `constant FIXED_DEPOSIT` 표기는 자리표시자.

합의된 스켈레톤 코드는 [research/thinking-handoff.md](research/thinking-handoff.md) §5 참조 — 단, 스켈레톤의 복호화 부분(requestDecryption 콜백)은 위 셀프 릴레잉 플로우로 대체됐고, `SepoliaConfig`도 제거됨(아래 §4).

## 4. 확정 스택 (2026-07-09 검증)

- Solidity ^0.8.24 + `@fhevm/solidity` **0.11.1** ([ADR-002](decisions/002-zama-fhevm.md)) — import: `@fhevm/solidity/lib/FHE.sol` (타입은 `encrypted-types` 패키지에서 re-export), 설정: **`ZamaEthereumConfig`** 상속 (`@fhevm/solidity/config/ZamaConfig.sol` — chainid로 메인넷 1/Sepolia 11155111/로컬 31337 자동 분기. 구 `SepoliaConfig`는 v0.9에서 제거됨)
- `euint64`·`euint32`·`ebool`·`eaddress`·`externalEuint64`, `FHE.fromExternal`·`lt/le/ge`(스칼라 오버로드 포함)·`and`·`select`(eaddress 포함)·`asEuint64/32`·`allowThis/allow/allowTransient`·`makePubliclyDecryptable`·`checkSignatures` — 전부 0.11.1 소스에서 확인
- Hardhat 템플릿: `@fhevm/hardhat-plugin` 0.4.2 + `@fhevm/mock-utils` 0.4.2 — 목 모드에서 실제 HCULimit 컨트랙트가 배포되고 `hre.fhevm.computeTransactionHCU(receipt)`로 tx별 HCU·깊이 측정 가능(논문 측정에 사용)
- 클라이언트: `@zama-fhe/relayer-sdk` 0.4.4 — `createInstance({...SepoliaConfig, network})` 시 FHE 공개키·CRS 자동 다운로드, `createEncryptedInput(계약, 사용자).add64(v).encrypt()` → `{handles: Uint8Array[], inputProof: Uint8Array}`. Sepolia relayer는 API 키 불요
- Sepolia 주소 (0.11.1 config): ACL `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D`, Coprocessor `0x92C920834Ec8941d2C77D188936E1f7A6f49c127`, KMSVerifier `0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A`
- 배포: Sepolia 테스트넷 파일럿 (Sepolia도 프로덕션급 임계값 KMS 사용 — 13서명자/임계값 7, 중앙화 목은 로컬 전용) → 졸업프로젝트 범위에서는 메인넷 불필요
