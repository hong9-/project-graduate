# 데이터 모델 — ZKP 입력 구조·온체인 상태·트랜잭션 페이로드

상태: **구현 기준안** (2026-07-09 작업 1 환경 검증 완료 — 구 `⚠` 항목 전부 @fhevm/solidity 0.11.1·relayer-sdk 0.4.4 기준으로 확정. 복호화는 오라클 콜백이 아니라 **셀프 릴레잉 공개 플로우**로 전면 교체됨, [architecture.md](architecture.md) §3 참조)
근거: [architecture.md](architecture.md), [spec.md](spec.md), ADR-001~007, ZKP 구조 검증(2026-07-09, [status.md](status.md) 완료 항목)

## 1. ZKP 입력 데이터 구조 (2단계 검증)

### 1.1 클라이언트 산출물

```text
@zama-fhe/relayer-sdk 0.4.4 (확정):
  instance = await createInstance({...SepoliaConfig, network: rpcUrl})  // FHE 공개키+CRS 자동 다운로드
  input = instance.createEncryptedInput(sealedProcurementAddr, bidderAddr)
  input.add64(BigInt(priceWei))                                     // 입찰가 1개 (확장 시 같은 input에 패킹 → 증명 1개)
  { handles, inputProof } = await input.encrypt()

handles[0]  : Uint8Array(32)  — externalEuint64 핸들
inputProof  : Uint8Array      — 주의: ZKPoK 원문이 아니라 코프로세서 attestation(서명 묶음)
```

- ZKPoK 본체: TFHE compact PKE에 대한 평문 지식 증명 (Libert 2023 계열, ZKV2 기본). CRS는 `createInstance`가 relayer `/v1/keyurl`에서 **자동 다운로드·캐시** (수동 공급도 가능하나 불필요 — 확정)
- 검증 경로: 클라이언트 생성 → relayer → Gateway(Arbitrum 롤업) `InputVerification.verifyProofRequest` → 코프로세서들이 ZKPoK 검증·핸들 도출·서명 → SDK가 `{handles, inputProof}` 수신
- 바인딩: **(컨트랙트 주소, 사용자 주소)** — 타인·타 컨트랙트 암호문 재사용 불가. 공고 1건 = 컨트랙트 1배포 구조이므로 별도 auctionId 바인딩 불필요
- 측정 항목(논문): inputProof 크기, 클라이언트 생성 시간 → [thesis-notes.md](thesis-notes.md) §6

### 1.2 온체인 검증

```solidity
euint64 price = FHE.fromExternal(encPrice, inputProof);  // 확정 (FHE.sol 0.11.1)
// InputVerifier가 코프로세서 서명 + (contract, user) 바인딩 검사. ZKPoK 재검증 아님.
// → 입력 유효성의 신뢰 앵커 = 코프로세서 위원회 (threat-model.md 참조)
// 입력 검증은 HCU 0 (일반 EVM 가스로만 과금 — HCULimit에 미계량)
```

## 2. 온체인 상태 (storage)

```solidity
// ---- notice parameters: fixed at deployment (immutable) ----
address public immutable buyer;            // procuring entity
address public immutable arbiter;          // 2-of-3 third signer (ADR-005)
uint64  public immutable maxBudget;        // plaintext by procurement convention
uint256 public immutable bidDeadline;      // submit: now < deadline / finalize: now >= deadline (ADR-009)
uint256 public immutable deliveryDeadline; // performance window; miss => forfeit + re-tender (ADR-006)
uint256 public immutable fixedDeposit;     // equal for all bidders (ADR-004); immutable, not constant
uint64  public immutable floorPrice;       // anti-dumping lower bound; 0 = disabled (ADR-008)

// ---- state machine (re-entrancy / replay guard) ----
uint256 public constant MAX_BIDS = 20;     // HCU depth limit ~22 bids/tx; margin included (ADR-011)
enum Phase { Open, Closed, RevealPending, Revealed,
             Contracted, Inspected, Settled, Failed }
Phase public phase;                        // Closed kept separate: compatible with deferred chunked finalize (ADR-011)
// RevealPending (구 DecryptionRequested): 핸들 공개 마킹 + 이벤트 발행 완료, 증명 제출 대기

// ---- bids ----
struct Bid {
    address bidder;
    euint64 price;          // handle; FHE.allowThis at submit REQUIRED (확정 — transient 권한은 tx 종료 시 소멸)
    ebool   valid;          // FHE.le(price, maxBudget); if floorPrice > 0 also AND FHE.ge(price, floorPrice) — plaintext branch (ADR-008)
    bytes32 proposalHash;   // keccak256 of ORIGINAL pdf bytes (swap prevention, ADR-003)
    string  proposalCID;    // IPFS CID of AES-encrypted pdf
}
Bid[] public bids;
mapping(address => bool) public hasBid;    // one bid per address (nullifier rejected, ADR-002)

// ---- tally (ciphertext -> plaintext after callback) ----
euint64 private bestPrice;                 // running minimum; init FHE.asEuint64(type(uint64).max)
euint32 private bestIdx;                   // winner as encrypted INDEX (ADR-007); init Enc(type(uint32).max) = sentinel
bool    public revealed;                   // one-shot replay guard for reveal() — dApp 자체 구현 필수 (확정)
address public winner;                     // bids[clearIdx].bidder after reveal
uint64  public winningPrice;
// (구 decryptionRequestId는 삭제 — v0.9+에 requestId 개념 없음, 증명은 핸들 순서에 EIP-712 바인딩)

// ---- refunds & settlement ----
mapping(address => uint256) public pendingReturns;  // pull pattern only
uint256 public performanceBond;            // amount rule: open-questions #8
mapping(address => bool) public inspectionOk;       // buyer / winner / arbiter, 2-of-3
```

유찰 판정: reveal에서 `clearIdx == type(uint32).max` (그리고 `clearPrice == type(uint64).max`) → `Failed`, 전원 환불 적립. 이 경로의 정보 누출은 [threat-model.md](threat-model.md) §1 참조.

## 3. 트랜잭션별 페이로드와 효과

| # | 함수 (caller) | phase 게이트 | 페이로드 | 효과 |
|---|---|---|---|---|
| 1 | `constructor` (발주자) | — | buyer, arbiter, maxBudget, floorPrice(0=비활성), bidDeadline, deliveryDeadline, fixedDeposit | 공고 고정 (변경 불가, spec §4) |
| 2 | `submitBid` (입찰자) | Open, `now < bidDeadline`(ADR-009) | `externalEuint64 encPrice, bytes inputProof, bytes32 proposalHash, string proposalCID` + `msg.value == fixedDeposit` | fromExternal → valid 플래그 계산 → ⚠allowThis(price, valid) → bids.push, hasBid 설정 |
| 3 | `finalize` (누구나) | Open→Closed→RevealPending, `now >= bidDeadline` | — | O(n) 루프: `better = and(valid, lt(price, best))` → select(best, 64bit)·select(idx, 32bit) → `FHE.makePubliclyDecryptable(bestPrice)`·`(bestIdx)` (비가역 — 이 2개 핸들 외 호출 금지) + `RevealReady(핸들 2개)` 이벤트 발행. HCU 깊이 한도는 MAX_BIDS=20 상한으로 담보([ADR-011](decisions/011-max-bids-cap.md)) |
| 4 | `reveal` (누구나 — 셀프 릴레잉) | RevealPending→Revealed 또는 Failed | `uint32 clearIdx, uint64 clearPrice, bytes decryptionProof` (오프체인 `publicDecrypt([priceHandle, idxHandle])` 결과) | `require(!revealed)` (재생 방지) → `FHE.checkSignatures([toBytes32(bestPrice), toBytes32(bestIdx)], abi.encode(clearPrice, clearIdx), proof)` — 핸들 순서와 ABI 인코딩 순서가 증명에 바인딩, 정확히 일치 필수 → 유찰 분기 or winner=bids[clearIdx].bidder 확정 → 패자 전원 pendingReturns 적립 (낙찰자 보증금 처리: #8과 연동) |
| 5 | `withdraw` (각자) | any | — | pendingReturns pull 인출 |
| 6 | `depositPerformanceBond` (낙찰자) | Revealed→Contracted | `msg.value` (액수 규칙 #8) | 이행보증금 예치. 제안서 AES 키 전달은 오프체인(#9: 온체인 ack 여부 미결) |
| 7 | `submitInspection` (buyer/winner/arbiter) | Contracted→Inspected | `bool approve` | 2-of-3 충족 시 Inspected. `now > deliveryDeadline` && 미충족 → forfeit 경로 |
| 8 | `settle` / `forfeit` (누구나, 조건 충족 시) | Inspected→Settled / Contracted→Failed | — | 대금+보증금 반환 or 몰수(buyer에 적립). 전부 pendingReturns 경유 |

## 4. 이벤트 (논문 E2E 로그 재료)

```solidity
event BidSubmitted(address indexed bidder, bytes32 proposalHash, string proposalCID);
event RevealReady(bytes32 priceHandle, bytes32 idxHandle, uint256 bidCount); // 오프체인 publicDecrypt 입력
event Revealed(address indexed winner, uint64 winningPrice);
event NoValidBid();                        // 유찰
event PerformanceBondDeposited(address indexed winner, uint256 amount);
event InspectionSigned(address indexed signer, bool approve);
event Settled(address indexed winner, uint256 payment);
event Forfeited(address indexed winner, uint256 amount);
event RefundWithdrawn(address indexed to, uint256 amount);
```

## 5. 오프체인 데이터

| 항목 | 포맷 | 온체인 대응물 |
|---|---|---|
| 제안서 원본 | PDF bytes | `proposalHash = keccak256(원본)` — 낙찰 후 바꿔치기 방지 |
| 제안서 암호문 | AES-256-GCM: `iv(12B) ‖ ciphertext ‖ tag(16B)` | IPFS 업로드 → `proposalCID` |
| AES 키 | 32B, 낙찰자→발주자 오프체인 전달 | 없음 (ack/커밋 여부는 #9) |
| CRS | relayer `/v1/keyurl`에서 SDK가 자동 다운로드·캐시 (확정) | 없음 |
| 복호화 결과 | `publicDecrypt` 반환 `{clearValues, abiEncodedClearValues, decryptionProof}` — 누구나 획득·제출 가능 | reveal tx → winner, winningPrice |

## 6. 미결 사항 연동표

| 미결 | 이 문서에서 잠정 처리 | 확정 시 바뀌는 곳 |
|---|---|---|
| [#8 이행보증금 규칙](open-questions.md) (신규) | `performanceBond` 액수 미정 | depositPerformanceBond·콜백의 낙찰자 보증금 처리 |
| [#9 키 전달 확인](open-questions.md) (신규) | 순수 오프체인 잠정 | Contracted 전이 조건·이벤트 추가 여부 |
| [#10 발주자 대금 예치](open-questions.md) | **§3에 대금 예치 함수 부재** (settle의 대금 재원 미정) | constructor 또는 신규 함수 + Phase 전이 조건, settle |
| [#11 검수 거부·기한](open-questions.md) | forfeit 조건이 "기한 초과 && 미충족"만 | submitInspection의 거부 처리, forfeit 조건식 |
| [#12 KMS escape hatch](open-questions.md) | RevealPending에서 무한 대기 가능 (콜백 미도착 모드는 소멸 — 남은 리스크는 relayer/KMS 가용성) | abortReveal 타임아웃 함수·Phase 전이 추가 여부 |
