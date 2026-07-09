# 핸드오프: FHE 기반 블록체인 경매/입찰 시스템과 경매용 ZKP 설계

작성일: 2026-07-08  
상태: Research / Architecture Handoff  
주제: NFT·일반토큰·하이브리드 토큰을 대상으로 하는 온체인 경매/입찰 시스템에서 FHE와 ZKP를 결합하는 알고리즘 탐구

> **아카이브 — 2026-07-09 리뷰 주석.** 범용 NFT 경매 리서치 원본. 본 조달 프로젝트에서 `deposit >= bid` 제약·nullifier 커스텀 회로·secondBid 기본 추적은 **채택되지 않았다** ([../decisions/](../decisions/), AGENTS.md 규칙 2). 추후 NFT 확장 시 아래 알려진 흠에 주의:
> 1. §5.2의 `deposit_i >= b_i`는 역방향(조달) 입찰과 모순 — §5.1에서 예산은 발주자가 에스크로하며, 공개 deposit은 입찰가 상한을 누설한다(§17.6에서만 인정).
> 2. §9.2의 nullifier 중복 입찰 방어는 과대 주장 — secret이 임의 생성이므로 멤버십 등록 없이는 `hasBid` 주소 검사 이상을 제공하지 못한다.
> 3. Vickrey 1인 입찰 시 secondBid=Enc(0)이라 낙찰가 0 — `price = max(secondBid, reservePrice)` 하한 규칙이 §18 힌트로만 존재한다.

---

## 1. 한 줄 요약

입찰값은 FHE로 암호화한 채 `최고가/최저가/2등가/낙찰자`를 계산하고, ZKP는 각 입찰이 유효한 암호문이며 정해진 범위·예치금·경매 ID에 바인딩되어 있음을 증명하는 레이어로 둔다. MVP에서는 “FHE로 ZKP 자체를 생성”하기보다 **입력 ZKPoK + FHE 계산 + 복호화 증명 + 온체인 정산** 구조가 현실적이다.

---

## 2. 배경 정리

### 2.1 토큰 유형별 경매 의미

| 구분 | 대표 표준 | 핵심 성질 | 경매/입찰 관점 |
|---|---|---|---|
| 일반 토큰 | ERC-20 | 완전 대체 가능. 1개 단위가 서로 동일 | 수량·가격 매칭, AMM, 주문장, 최저가 조달 입찰에 적합 |
| NFT | ERC-721 | 각 `tokenId`가 고유 | 개별 자산의 가치 발견. 최고가 경매, Vickrey 경매, 오퍼 기반 거래에 적합 |
| 하이브리드 / 반대체가능 토큰 | ERC-1155, ERC-7631 계열 | 같은 ID 안에서는 수량성, ID 간에는 고유성. 또는 FT/NFT 연동 | 묶음 경매, 수량 입찰, 에디션 판매, 부분 유동화, batch clearing에 적합 |

### 2.2 NFT의 핵심 특성

- 각 NFT는 `contract address + tokenId` 조합으로 특정 자산을 식별한다.
- 소유권은 `ownerOf(tokenId)`처럼 개별 ID 단위로 추적된다.
- 메타데이터는 보통 `tokenURI(tokenId)`가 가리키는 JSON에 저장된다.
- NFT 소유권과 저작권·상표권·사용권은 자동으로 동일하지 않다. 별도 약관/라이선스가 필요하다.
- 경매에서는 같은 컬렉션 안에서도 희귀도, 속성, 이력, 커뮤니티 가치에 따라 가격이 다르게 형성된다.

---

## 3. 목표 시스템

### 3.1 목표

온체인에서 다음 속성을 만족하는 경매/입찰 시스템을 설계한다.

1. 입찰값은 경매 종료 전 공개되지 않는다.
2. losing bid는 가능하면 경매 종료 후에도 공개하지 않는다.
3. 낙찰자와 낙찰가는 검증 가능해야 한다.
4. 악의적 입찰자는 무효 암호문, 범위 밖 입찰, 예치금 없는 입찰, 재사용 입찰을 넣을 수 없어야 한다.
5. 스마트컨트랙트는 NFT 또는 토큰을 escrow하고, 경매 종료 후 자동 정산한다.
6. 최고가 경매뿐 아니라 최저가 조달 입찰에도 같은 구조를 적용할 수 있어야 한다.

### 3.2 비목표

MVP에서 바로 풀지 않는 문제:

- 완전한 입찰자 익명성
- 입찰 존재 여부 은닉
- 퍼블릭 멤풀에서의 검열/프론트러닝 완전 방지
- FHE 내부에서 SNARK prover 전체 실행
- 모든 FHE evaluation trace에 대한 완전한 온체인 검증

---

## 4. 전체 아키텍처

```mermaid
flowchart TD
    Seller[Seller / NFT Owner] -->|Create Auction + Escrow NFT| AuctionContract
    Bidder[Bidder] -->|Encrypt bid with FHE pk| EncryptedBid
    Bidder -->|Generate ZKPoK for valid encrypted bid| BidProof
    EncryptedBid --> AuctionContract
    BidProof --> AuctionContract
    AuctionContract -->|Verify input proof| Verifier
    AuctionContract -->|FHE max/min/select| FHECompute[FHEVM / Coprocessor]
    FHECompute -->|Encrypted winner + price| AuctionContract
    AuctionContract -->|Request public decrypt after deadline| KMS[KMS / Threshold Decryption]
    KMS -->|cleartext + decryption proof/signature| AuctionContract
    AuctionContract -->|Verify decryption proof| Settlement
    Settlement -->|Transfer NFT / Payment / Refunds| Users[Seller + Winner + Losers]
```

### 4.1 주요 컴포넌트

| 컴포넌트 | 역할 |
|---|---|
| Auction Contract | 경매 생성, 입찰 접수, proof 검증, FHE 상태 업데이트, 종료·정산 |
| Bidder Client | 입찰값 암호화, ZKP 생성, 트랜잭션 제출 |
| ZK Verifier | 입찰 암호문 유효성·범위·예치금 조건 검증 |
| FHEVM / Coprocessor | 암호문 상태에서 비교, max/min, select 계산 |
| KMS / Threshold Decryption | 종료 후 낙찰자·가격만 복호화하고 증명/서명 제공 |
| Escrow Module | NFT, ERC-20 결제 토큰, 예치금 관리 |

---

## 5. 기본 프로토콜

### 5.1 경매 생성

판매자 또는 발주자가 다음 값을 고정한다.

```text
auctionId
auctionType          // FIRST_PRICE, VICKREY, REVERSE_FIRST_PRICE, REVERSE_VICKREY, BATCH 등
assetType            // ERC721, ERC1155, ERC20, HYBRID
assetAddress
assetId              // ERC721/1155인 경우
assetAmount          // ERC1155/20인 경우
paymentToken
reservePrice or maxBudget
minBid, maxBidCap
startTime, endTime
tieBreakRule
settlementRule
```

NFT 경매라면 판매자가 NFT를 컨트랙트에 escrow한다.  
최저가 조달 입찰이라면 발주자가 예산 또는 결제 토큰을 escrow한다.

### 5.2 입찰 제출

입찰자 `i`는 비밀 입찰값 `b_i`를 FHE 공개키로 암호화한다.

```text
c_i = FHE.Enc(pk, b_i; r_i)
```

그 후 다음 ZK proof를 생성한다.

```text
π_bid_i = ZK {
  b_i, r_i, s_i, bidderSecret_i :
    c_i = Enc(pk, b_i; r_i)
    AND minBid <= b_i <= maxBidCap
    AND deposit_i >= b_i
    AND commitment_i = H(auctionId || bidderSecret_i || b_i || s_i)
    AND nullifier_i = PRF(bidderSecret_i, auctionId)
}
```

공개 입력:

```text
auctionId
c_i
commitment_i
nullifier_i
deposit_i
minBid
maxBidCap
paymentToken
bidder address or relayer address
```

비밀 witness:

```text
b_i
r_i
s_i
bidderSecret_i
```

### 5.3 입찰 검증

스마트컨트랙트는 다음을 검사한다.

```text
endTime 이전인가?
nullifier_i가 이미 사용되지 않았는가?
π_bid_i가 유효한가?
deposit_i가 lock 되었는가?
입찰 ciphertext handle이 현재 auctionId에 바인딩되었는가?
```

검증에 성공하면 `c_i`를 경매의 암호화 상태에 반영한다.

---

## 6. FHE 계산 로직

### 6.1 최고가 First-Price 경매

공개 결과:

```text
winnerIndex
price = bestBid
```

암호문 계산:

```text
bestBid     = Enc(0)
secondBid   = Enc(0)
winnerIndex = Enc(NULL)

for each bid c_i:
    gtBest = FHE.gt(c_i, bestBid)

    secondBid = FHE.select(
        gtBest,
        bestBid,
        FHE.max(secondBid, c_i)
    )

    bestBid = FHE.select(gtBest, c_i, bestBid)
    winnerIndex = FHE.select(gtBest, Enc(i), winnerIndex)

price = bestBid
```

### 6.2 최고가 Vickrey 경매

공개 결과:

```text
winnerIndex
price = secondBid
```

계산은 위와 같지만 정산가는 1등 입찰가가 아니라 2등 입찰가를 사용한다.

### 6.3 최저가 조달 입찰 / Reverse Auction

공개 결과:

```text
winnerIndex
price = bestAsk
```

암호문 계산:

```text
bestAsk      = Enc(INF)
secondAsk    = Enc(INF)
winnerIndex  = Enc(NULL)

for each ask c_i:
    ltBest = FHE.lt(c_i, bestAsk)

    secondAsk = FHE.select(
        ltBest,
        bestAsk,
        FHE.min(secondAsk, c_i)
    )

    bestAsk = FHE.select(ltBest, c_i, bestAsk)
    winnerIndex = FHE.select(ltBest, Enc(i), winnerIndex)

price = bestAsk
```

### 6.4 Tie-break 규칙

동일 금액 입찰이 있을 수 있으므로 반드시 deterministic 규칙을 둔다.

후보:

1. 먼저 제출한 입찰 우선
2. 더 낮은 `commitmentHash` 우선
3. 더 낮은 bidder index 우선
4. VRF 기반 랜덤 tie-break

MVP 권장:

```text
금액이 같으면 먼저 제출한 유효 입찰을 우선한다.
```

단, 이 경우 제출 순서가 공개되므로 완전한 프라이버시는 아니다.

---

## 7. ZKP 설계

### 7.1 반드시 필요한 입력 증명

가장 중요한 증명은 각 입찰자의 입력 증명이다.

```text
π_bid = ZK {
  bid, randomness, salt, secret :
    ciphertext = Enc(pk, bid; randomness)
    AND minBid <= bid <= maxBidCap
    AND bid <= deposit
    AND auctionId binding is valid
    AND nullifier is correctly derived
}
```

이 증명이 막는 공격:

- 무효 ciphertext 삽입
- 음수 또는 overflow 유도
- 범위 밖 bid 제출
- 예치금보다 큰 bid 제출
- 다른 경매의 ciphertext 재사용
- 같은 경매에 중복 입찰

### 7.2 복호화 증명

경매 종료 후 공개되는 값은 다음 두 가지가 기본이다.

```text
winnerIndex
settlementPrice
```

필요한 검증:

```text
Dec(sk, encryptedWinnerIndex) = winnerIndex
Dec(sk, encryptedSettlementPrice) = settlementPrice
```

실무적으로는 zkSNARK보다 threshold KMS의 복호화 증명 또는 서명 검증을 사용하는 편이 현실적이다.

### 7.3 전체 결과 증명: 이상적 형태

이상적인 결과 ZKP는 다음 statement를 증명한다.

최고가 경매:

```text
π_result = ZK {
  b_1, ..., b_n, r_1, ..., r_n :
    for all i: c_i = Enc(pk, b_i; r_i)
    AND for all i: minBid <= b_i <= maxBidCap
    AND winner = argmax_i(b_i)
    AND price = pricingRule(b_1, ..., b_n)
}
```

최저가 입찰:

```text
π_result = ZK {
  a_1, ..., a_n, r_1, ..., r_n :
    for all i: c_i = Enc(pk, a_i; r_i)
    AND for all i: minAsk <= a_i <= maxAsk
    AND winner = argmin_i(a_i)
    AND price = pricingRule(a_1, ..., a_n)
}
```

문제점:

- 이 proof를 생성하려면 누군가 전체 plaintext bid를 알아야 한다.
- 단일 auctioneer가 witness를 알면 sealed-bid privacy가 깨진다.
- MPC 기반 공동 proof 생성은 가능하지만 구현 난도가 높다.
- FHE evaluation trace 자체를 SNARK로 증명하는 방식은 비용이 크다.

MVP에서는 전체 결과 증명보다 다음 조합을 우선한다.

```text
입력 ZKPoK + deterministic FHE contract logic + KMS 복호화 증명 + 온체인 settlement checks
```

---

## 8. “FHE로 ZKP 생성” 아이디어 평가

이론적으로 다음 구조를 생각할 수 있다.

```text
Enc(witness) = Enc(b_1, ..., b_n)
Enc(proof) = FHE.Eval(ZKProver, Enc(witness), publicInputs)
proof = Dec(Enc(proof))
```

장점:

- 누구도 전체 bid witness를 보지 않고 proof만 얻을 수 있다.
- losing bid privacy를 보존하면서 결과 정당성 proof를 만들 수 있다.

단점:

- SNARK prover는 FFT/NTT, polynomial commitment, elliptic curve 또는 finite field 연산, transcript hash 등 매우 무거운 계산을 포함한다.
- FHE 안에서 prover를 실행하는 것은 단순 max/min 경매 계산보다 훨씬 비싸다.
- MVP 구현 대상으로는 과하다.

결론:

```text
연구 주제로는 흥미롭지만, 제품 v1에서는 비권장.
현실적 v1은 FHE 계산과 ZKP 검증 역할을 분리한다.
```

---

## 9. 보안 속성 및 위협 모델

### 9.1 목표 보안 속성

| 속성 | 설명 | MVP 달성 방식 |
|---|---|---|
| Bid privacy | 종료 전 입찰값 비공개 | FHE encrypted bid |
| Losing bid privacy | 패자 입찰값 비공개 | winner/price만 복호화 |
| Input validity | 유효한 범위·예치금 내 입찰만 허용 | ZKPoK |
| Binding | 입찰이 특정 경매에만 유효 | `auctionId` 포함 commitment/nullifier |
| Non-replay | 같은 입찰 재사용 방지 | nullifier |
| Correct settlement | NFT/토큰 정산이 결과와 일치 | 온체인 settlement check |
| Verifiable decryption | 공개 결과가 암호문 복호화와 일치 | KMS proof/signature |

### 9.2 주요 공격과 완화

| 공격 | 설명 | 완화 |
|---|---|---|
| Invalid ciphertext | 계산을 깨는 이상한 암호문 제출 | 입력 ZKPoK, ciphertext format validation |
| Out-of-range bid | overflow 또는 음수성 유도 | range proof, `maxBidCap` |
| Unfunded bid | 낙찰 후 결제 불능 | deposit lock, `bid <= deposit` ZKP |
| Replay attack | 다른 경매 입찰 재사용 | `auctionId` binding |
| Duplicate bid | 한 계정/한 secret으로 중복 입찰 | nullifier |
| Last-minute censorship | 종료 직전 유리한 입찰 검열 | private mempool, commit phase, inclusion list는 v2+ |
| Bid existence leakage | 누가 언제 입찰했는지 노출 | relayer, account abstraction, batching은 v2+ |
| KMS collusion | threshold decryption 참여자 담합 | threshold committee, rotation, slashing, audit |
| Tie manipulation | 동률 상황에서 결과 조작 | deterministic tie-break rule |

---

## 10. MVP 범위

### 10.1 MVP 기능

1. ERC-721 NFT 최고가 sealed-bid 경매
2. 입찰값 FHE 암호화
3. 입찰별 ZKPoK 검증
4. 예치금 lock
5. FHE로 `bestBid`, `secondBid`, `winnerIndex` 업데이트
6. 종료 후 `winnerIndex`, `price` 공개 복호화
7. NFT와 결제 토큰 정산
8. losing bid refund

### 10.2 MVP에서 선택할 경매 방식

권장 1순위:

```text
Vickrey sealed-bid auction
```

이유:

- sealed-bid 구조와 잘 맞는다.
- 승자는 최고가 입찰자지만 지불 가격은 2등가라서 전략적으로 정직한 입찰을 유도하기 쉽다.
- winning bid 자체를 공개하지 않고 second price만 공개할 수 있다.

단, 구현 단순성은 first-price가 더 높다.

### 10.3 MVP 데이터 타입

권장:

```text
uint64 bid
uint64 price
uint32 bidderIndex
uint64 deposit
```

주의:

- 금액 계산은 CKKS 같은 근사형보다 정수 기반 FHE가 적합하다.
- `maxBidCap`을 작게 두어 overflow와 회로 비용을 제한한다.

---

## 11. 스마트컨트랙트 인터페이스 초안

```solidity
interface ISealedBidAuction {
    enum AuctionType {
        FIRST_PRICE,
        VICKREY,
        REVERSE_FIRST_PRICE,
        REVERSE_VICKREY
    }

    struct AuctionConfig {
        address seller;
        address assetAddress;
        uint256 assetId;
        uint256 assetAmount;
        address paymentToken;
        uint64 minBid;
        uint64 maxBidCap;
        uint64 reservePrice;
        uint64 startTime;
        uint64 endTime;
        AuctionType auctionType;
    }

    function createAuction(AuctionConfig calldata config) external returns (uint256 auctionId);

    function submitEncryptedBid(
        uint256 auctionId,
        bytes calldata encryptedBid,
        bytes32 commitment,
        bytes32 nullifier,
        uint256 depositAmount,
        bytes calldata zkProof
    ) external;

    function finalizeAuction(uint256 auctionId) external;

    function requestPublicDecryption(uint256 auctionId) external;

    function settleAuction(
        uint256 auctionId,
        uint32 winnerIndex,
        uint64 settlementPrice,
        bytes calldata decryptionProof
    ) external;

    function withdrawRefund(uint256 auctionId) external;
}
```

---

## 12. Bidder Client 흐름

```text
1. 경매 설정 조회
2. 입찰값 bid 입력
3. bid 범위 검증
4. deposit 준비
5. FHE public key 조회
6. ciphertext = FHE.encrypt(bid, auctionId)
7. commitment = H(auctionId || secret || bid || salt)
8. nullifier = PRF(secret, auctionId)
9. zkProof 생성
10. submitEncryptedBid 호출
11. 종료 후 결과 확인
12. 패자면 refund, 승자면 NFT 수령/정산 확인
```

---

## 13. 회로 설계 메모

### 13.1 입력 ZK 회로

필수 constraints:

```text
ciphertext == Enc(pk, bid; randomness)
minBid <= bid
bid <= maxBidCap
bid <= deposit
commitment == Poseidon(auctionId, secret, bid, salt)
nullifier == Poseidon(secret, auctionId)
```

권장 hash:

```text
Poseidon / Rescue / MiMC 등 SNARK-friendly hash
```

비고:

- 실제 FHE encryption relation을 ZK 회로에 완전히 넣는 것은 비용이 클 수 있다.
- 플랫폼이 encrypted input에 대한 자체 proof-of-plaintext / ZKPoK를 제공한다면 그것을 우선 활용한다.
- 별도 회로에서는 range, deposit, nullifier, auction binding 위주로 검증하는 설계도 가능하다.

### 13.2 결과 검증 회로

MVP에서는 optional.

가능한 statement:

```text
winner = argmax(bids)
price = secondMax(bids)
```

단, plaintext bids를 누가 witness로 보유하는지 문제가 있으므로 기본 경로에서는 제외한다.

---

## 14. 개발 로드맵

### Phase 0 — 리서치 고정

- 경매 유형 결정: first-price vs Vickrey vs reverse
- 대상 자산 결정: ERC-721 NFT 우선
- FHE 플랫폼 결정: FHEVM 계열, 자체 TFHE/BFV/BGV, 또는 offchain coprocessor
- ZK stack 결정: Groth16, Plonk, Halo2, Noir, Circom 등

### Phase 1 — 로컬 시뮬레이터

- Python/TypeScript로 plaintext auction logic 구현
- 동일 로직을 encrypted abstraction으로 mock
- edge case 테스트
  - 입찰자 0명
  - 입찰자 1명
  - 동률
  - reservePrice 미달
  - maxBidCap 초과
  - deposit 부족

### Phase 2 — ZK 입력 증명 PoC

- bid range proof
- deposit bound proof
- auctionId binding
- nullifier 중복 방지
- proof verification gas 측정

### Phase 3 — FHE 연산 PoC

- encrypted comparison
- encrypted select
- best/secondBest 업데이트
- winner index 업데이트
- 복호화 proof 또는 signature 검증

### Phase 4 — 스마트컨트랙트 통합

- NFT escrow
- ERC-20 payment escrow
- encrypted bid submission
- finalize/decrypt/settle
- refund flow

### Phase 5 — 보안 강화

- private mempool 또는 relayer 검토
- account abstraction 기반 bidder identity 완화
- batch submission
- KMS trust model 문서화
- external audit checklist 작성

---

## 15. 테스트 케이스

### 15.1 최고가 Vickrey 예시

입찰:

```text
A = 100
B = 150
C = 120
```

예상 결과:

```text
winner = B
settlementPrice = 120
losing bids remain hidden
```

### 15.2 최저가 조달 예시

입찰:

```text
A = 1000
B = 800
C = 900
```

예상 결과:

```text
winner = B
settlementPrice = 800
```

### 15.3 Reverse Vickrey 예시

입찰:

```text
A = 1000
B = 800
C = 900
```

예상 결과:

```text
winner = B
settlementPrice = 900
```

### 15.4 동률 예시

입찰:

```text
A = 100
B = 100
```

MVP tie-break:

```text
먼저 제출한 유효 입찰자가 winner
```

---

## 16. 주요 설계 결정

| 결정 | 현재 권장안 | 이유 |
|---|---|---|
| 초기 대상 | ERC-721 NFT | 개별 경매 모델이 명확함 |
| 초기 경매 | Vickrey 또는 first-price | FHE max/secondMax로 구현 가능 |
| 입찰 privacy | FHE | bid value를 종료 전후로 숨길 수 있음 |
| 입력 유효성 | ZKPoK | 범위·예치금·바인딩 검증 |
| 결과 검증 | KMS 복호화 증명 우선 | 전체 SNARK보다 현실적 |
| 결과 공개 | winner + settlement price | losing bid privacy 유지 |
| tie-break | 먼저 제출한 입찰 우선 | deterministic하고 구현 쉬움 |
| 금액 타입 | bounded integer | 경매 정산에 근사값 부적합 |

---

## 17. 남은 오픈 질문

1. FHE 플랫폼은 무엇을 사용할 것인가?
   - Zama FHEVM 계열
   - 자체 offchain FHE coprocessor
   - threshold FHE/MPC 혼합 구조

2. `c_i = Enc(pk, bid; r)` relation을 ZK 회로에서 직접 검증할 것인가?
   - 직접 검증하면 강하지만 회로가 커질 수 있다.
   - 플랫폼 제공 encrypted input proof를 신뢰하면 구현이 쉬워진다.

3. KMS 신뢰 모델은 어떻게 설계할 것인가?
   - threshold 몇-of-몇인가?
   - 참여자 slashing이 있는가?
   - decryption proof는 온체인에서 얼마나 검증 가능한가?

4. 입찰자 익명성이 필요한가?
   - 필요하다면 relayer, AA wallet, stealth address, private mempool이 추가로 필요하다.

5. 입찰 존재 여부도 숨길 것인가?
   - 숨기려면 batch submission, dummy bid, mixnet, encrypted mempool 등이 필요하다.

6. 예치금도 confidential해야 하는가?
   - public deposit이면 bid 상한이 일부 추론될 수 있다.
   - confidential ERC-20을 쓰면 복잡하지만 privacy가 좋아진다.

7. 결과 ZKP를 v2에 추가할 것인가?
   - MPC SNARK
   - FHE trace proof
   - committee attestation
   - optimistic fraud proof

---

## 18. 구현 시 주의사항

- 경매 ID, 체인 ID, 컨트랙트 주소를 commitment와 proof public input에 반드시 포함한다.
- bid range는 넉넉하게 두지 말고 business logic에 맞게 제한한다.
- reservePrice, minBid, maxBidCap은 경매 시작 후 변경하지 않는다.
- 경매 종료 직전 제출된 bid 처리 기준을 명확히 한다.
- 복호화 요청과 settlement 사이에서 재진입 공격을 막는다.
- refund는 pull payment 방식으로 설계하는 것이 안전하다.
- NFT escrow 실패, ERC-20 allowance 부족, fee-on-transfer token 등을 고려한다.
- ERC-1155 확장 시 `assetId + amount` 처리를 별도로 검증한다.
- first-price 경매에서는 winner의 bid가 공개될 수 있으므로 privacy 목표를 명확히 한다.
- Vickrey 경매에서는 second price만 공개하도록 설계할 수 있지만, reservePrice와 비교 로직을 주의한다.

---

## 19. 참고 키워드

표준/토큰:

- ERC-20 / EIP-20
- ERC-721 / EIP-721
- ERC-1155 / EIP-1155
- ERC-7631 Dual Nature Token 계열

암호 기술:

- Fully Homomorphic Encryption, FHE
- TFHE, BFV, BGV, CKKS
- Threshold decryption
- Zero-Knowledge Proof of Knowledge, ZKPoK
- Range proof
- Nullifier
- Commitment scheme
- Poseidon hash

경매 이론:

- Sealed-bid auction
- First-price auction
- Vickrey auction
- Reverse auction
- Batch auction
- Clearing price
- Tie-break rule

블록체인 공격면:

- MEV
- Front-running
- Censorship
- Private mempool
- Commit-reveal
- Relayer
- Account abstraction

---

## 20. 다음 액션

가장 작은 실험 단위는 다음이다.

```text
ERC-721 NFT 1개에 대해,
3명의 bidder가 encrypted bid를 제출하고,
컨트랙트/FHE mock이 bestBid와 secondBid를 계산한 뒤,
winner와 settlementPrice만 공개하여 정산하는 PoC를 만든다.
```

구체적 태스크:

1. plaintext auction simulator 작성
2. encrypted value mock 타입 작성
3. `max/secondMax/winnerIndex` 로직 테스트
4. bid range/deposit/nullifier ZK statement 명세 확정
5. Solidity interface skeleton 작성
6. FHEVM 또는 대체 FHE backend 조사
7. Vickrey 방식과 first-price 방식 중 MVP 선택
8. KMS/decryption proof 검증 모델 확정

---

## 21. 결론

이 시스템의 핵심 분리는 다음과 같다.

```text
FHE = 입찰값을 보지 않고 경매 결과를 계산하는 엔진
ZKP = 각 입찰과 공개 결과가 규칙을 만족한다는 검증 레이어
Smart Contract = 자산 escrow, 검증, 상태 전이, 정산 레이어
KMS/Threshold Decryption = 최종 공개값만 안전하게 복호화하는 레이어
```

따라서 현재 추천 아키텍처는 다음이다.

```text
Bidder-side encryption
+ per-bid ZKPoK
+ FHE max/min/second-price computation
+ threshold decryption proof
+ on-chain settlement
```

“FHE로 ZKP 자체를 생성하는 구조”는 장기 연구 주제로 남기고, MVP에서는 역할 분리형 설계로 진행하는 것이 가장 현실적이다.
