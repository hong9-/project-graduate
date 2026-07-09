# HANDOFF — FHE 기반 봉인입찰 조달 시스템 (패턴 C)

> **아카이브 (2026-07-09)** — Claude.ai 대화에서 작성된 원본 핸드오프 기록. 내용은 [../spec.md](../spec.md) · [../architecture.md](../architecture.md) · [../decisions/](../decisions/)로 이관 확정되었다.
> 진행 상황·다음 작업은 [../status.md](../status.md)가 기준이다. 새 세션은 이 문서가 아니라 status.md에서 시작할 것.
> 최종 업데이트: 2026-07-08

---

## 1. 프로젝트 목표

블록체인 기반 **조달형 입찰 시스템** (최저가 낙찰, 방향 반전 시 최고가 경매로 전환 가능):

- 입찰자는 **제안서(PDF) + 입찰가 + 보증금**을 제출
- 입찰가는 개찰까지(패자는 영원히) **아무에게도 공개되지 않음** — 담합·프론트러닝·잠수 문제를 구조적으로 제거
- 낙찰 후 **실물 인도 → 검수 → 대금/보증금 정산**까지 온체인 에스크로로 처리

## 2. 확정된 아키텍처 결정 (변경 시 사유 기록할 것)

| 결정 | 선택 | 기각된 대안과 사유 |
|---|---|---|
| 비밀 입찰 방식 | **패턴 C: FHE(fhEVM)** — 암호문 상태로 대소 비교·승자 계산 | commit-reveal(잠수/미공개 인센티브 문제), ZK 패턴 A(낙찰가 공개 + 패자 협조 의존), 경매인 복호화 패턴 B(단일 신뢰점) |
| 기술 스택 | **Zama fhEVM** (Solidity, euint64/eaddress/ebool, FHE.lt/select, KMS 임계값 복호화). 2025-12-30 메인넷 가동, 개발은 Sepolia 테스트넷부터 | 순수 MPC 프로토콜(온체인 통합 미성숙), Bulletproofs(온체인 검증 가스 과다) |
| 제안서 기밀 | PDF를 **AES 대칭키로 암호화 → IPFS 업로드**, keccak256 해시 + CID만 온체인. 낙찰자만 발주자에게 키 전달 (패자 제안서는 영구 미공개) | FHE로 문서 처리(FHE는 수치 연산용, 문서 기밀 도구 아님) |
| 입찰보증금 | **전원 동일 고정액** (예: 추정가격의 5%) — 예치액이 입찰가 힌트가 되는 것을 차단 | 입찰가 비례(정보 누출), 기밀 토큰 ERC-7984(가능하나 복잡도↑, 미해결 결정 #1로 보류) |
| 환불 | **pull 패턴** (pendingReturns + withdraw) — push 송금은 DoS 벡터 | |
| 허수 입찰 필터 | 제출 시 `FHE.le(price, maxBudget)` (+선택: `FHE.ge(price, floorPrice)` 덤핑 하한) → **ebool 유효 플래그**로 보관, 개찰에서 자동 배제. 어느 입찰이 무효였는지도 비공개 | |
| 개찰 | O(n) 루프로 running minimum을 **전부 암호문으로** 유지. 복호화는 낙찰자·낙찰가 **2개 값만** ACL 허가 → KMS 임계값 복호화 (비동기 콜백) | |
| 참여 사실 | 입찰자 주소·참여 여부는 **평문 공개** (조달 관행과 일치, 완전 익명화는 복잡도 대비 실익 낮음) | |
| 동률 처리 | **먼저 제출한 유효 입찰 우선** — finalize의 strict `FHE.lt` 비교로 자연 성립(동률이면 running minimum이 교체되지 않음). 규칙으로 명문화 | VRF 랜덤 tie-break(복잡도↑), commitmentHash 순(자의적) |

## 3. 공개/비공개 경계 (핵심 설계 원칙)

- **암호문(FHE)**: 입찰 가격, 유효 플래그, 개찰 중간값(잠정 최저가·잠정 승자)
- **평문 온체인**: 입찰자 주소, 제안서 해시/CID, 타임스탬프, 보증금 납부 사실, **최종 낙찰자·낙찰가 2개만**
- **오프체인**: 제안서 PDF 원문(암호화, IPFS), 실물 인도(물리적 사건), 검수 판단

## 4. 전체 플로우

```
공고 → 입찰(PDF 암호화→IPFS, 가격 FHE 암호화 + 고정 보증금 제출)
  → 개찰(finalize: 암호문 최저가 탐색) → 공개(KMS가 낙찰자·낙찰가만 복호화)
  → 탈락 보증금 환불(pull) → 계약(이행보증금 예치 + 제안서 키 전달)
  → 이행·검수(실물 인도, 2-of-3 서명 또는 NFC 칩) → 정산(대금 + 보증금 반환 / 몰수)
```

## 5. 컨트랙트 스켈레톤 (대화에서 합의된 초안)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
// import "@fhevm/solidity/lib/FHE.sol";  // + ZamaConfig — 실제 import 경로/버전은 최신 fhEVM 문서로 검증할 것

contract SealedProcurement {
    struct Bid {
        address bidder;
        euint64 price;        // 암호문 입찰가
        ebool   valid;        // 암호문 유효 플래그
        bytes32 proposalHash; // 제안서 PDF 원본의 keccak256
        string  proposalCID;  // 암호화된 PDF의 IPFS CID
    }

    uint256 public constant FIXED_DEPOSIT = /* 추정가격의 5% */ 0;
    uint64  public maxBudget;      // 예산 상한 (평문 공개)
    uint256 public bidDeadline;
    Bid[]   public bids;
    mapping(address => bool) public hasBid;
    mapping(address => uint256) public pendingReturns; // pull 환불

    // ── 1단계: 입찰 제출 ──
    function submitBid(
        externalEuint64 encPrice, bytes calldata inputProof,
        bytes32 proposalHash, string calldata proposalCID
    ) external payable {
        require(block.timestamp < bidDeadline, "closed");
        require(msg.value == FIXED_DEPOSIT, "deposit");
        require(!hasBid[msg.sender], "duplicate");

        euint64 price = FHE.fromExternal(encPrice, inputProof); // ZK 입력 검증 포함
        ebool valid = FHE.le(price, FHE.asEuint64(maxBudget));
        // 선택: valid = FHE.and(valid, FHE.ge(price, FHE.asEuint64(floorPrice)));

        bids.push(Bid(msg.sender, price, valid, proposalHash, proposalCID));
        hasBid[msg.sender] = true;
    }

    // ── 2단계: 개찰 (암호문 최저가 탐색) ──
    function finalize() external {
        require(block.timestamp >= bidDeadline, "not yet");
        euint64 best = FHE.asEuint64(type(uint64).max);
        eaddress winner = FHE.asEaddress(address(0));

        for (uint i = 0; i < bids.length; i++) {
            ebool better = FHE.and(bids[i].valid, FHE.lt(bids[i].price, best));
            best   = FHE.select(better, bids[i].price, best);
            winner = FHE.select(better, FHE.asEaddress(bids[i].bidder), winner);
        }
        FHE.allowThis(best);
        FHE.allowThis(winner);
        // requestDecryption(best, winner); → KMS 비동기 콜백에서
        //   winnerAddress / winningPrice 평문 확정 + 탈락자 pendingReturns 적립
    }

    // ── 3단계: 이행 (평문 에스크로) — 미구현 ──
    // depositPerformanceBond() / submitInspection(2-of-3) / settle() / forfeit()
}
```

**미구현 확장 (설계 합의됨)**: 차순위 낙찰 — finalize에서 1위·2위를 **함께 암호문 추적**하고, 2위 복호화는 "1위 기한 내 미이행" 온체인 조건 충족 시에만 요청 가능하게 잠금(조건부 공개).

## 6. 설계 결정 확정 (2026-07-08 사용자 확인 완료)

1. **보증금**: **일단 고정액으로 구현, 추후 재검토** — 1·2단계는 평문 ETH 고정액으로 진행하되, 기밀 토큰(ERC-7984) 전환 가능성을 인터페이스에만 반영해 둠
2. **검수 방식**: **2-of-3 다중서명** (발주자+낙찰자+중재자) — 일반 조달에 적합, 분쟁 조정 가능, 구현 표준적
3. **차순위 낙찰 규칙**: **미포함** — 1위 미이행 시 재공고. finalize 단순화로 첫 파일럿(Sepolia) 검증에 유리. 설계는 합의돼 있으므로 추후 추가 가능

## 7. 알려진 한계 / 리스크 (README·감사 시 명시)

- 참여 **사실**과 참여자 **수**는 공개 — 참가자가 극소수면 그 자체가 정보
- KMS 임계값 위원회·코프로세서 네트워크 **가용성 의존** (멈추면 개찰 불가). 신뢰 모델: "N명 중 임계값 미만 담합" 가정
- FHE 연산 비용 → 저빈도·고가치(조달)에 적합, 고빈도 경매 부적합
- fhEVM은 메인넷 반년 차 신기술 → **Sepolia 파일럿 필수**, API가 버전 간 변동 가능(아래 검증 항목 참조)
- `block.timestamp` 조작 여지(수 초) → 마감은 분 단위 이상 여유. **마감 직전 제출 입찰의 처리 기준**(같은 블록 내 마감 경계)을 명확히 정의할 것
- 실물 인도는 오프체인 사건 — 온체인은 검수 서명 **이후의 정산 무결성**만 보장

**구현 시 주의 체크리스트** (fhe_auction_zkp_handoff.md에서 차용):

- **복호화 요청 ~ 정산 사이 재진입 방지**: KMS 콜백이 비동기이므로, 콜백 수신 전 finalize 재호출·중복 복호화 요청·정산 함수 진입을 상태 머신으로 차단
- **유효 입찰 0건 경로**: 전원 예산 초과(또는 입찰 0건)이면 winner가 `address(0)`, best가 `uint64.max`로 복호화됨 — 이 경우 유찰 처리 + 전원 보증금 환불 분기 필수
- reservePrice/maxBudget/마감 시각은 공고 후 변경 불가로 고정

## 8. Claude Code에서의 첫 작업 순서 (제안)

1. **환경 검증**: 최신 fhEVM 버전·import 경로·타입명(euint64, eaddress, externalEuint64), `FHE.select`의 eaddress 지원 여부, 복호화 요청/콜백(Gateway/Oracle) 최신 패턴을 **공식 문서와 GitHub에서 확인** — 위 스켈레톤은 대화 시점 지식 기반이라 API가 다를 수 있음
   - https://docs.zama.org / https://github.com/zama-ai/fhevm
2. Hardhat + fhEVM 템플릿으로 프로젝트 스캐폴딩 (Zama 공식 hardhat 템플릿 존재)
3. `SealedProcurement.sol` 1·2단계 구현 → fhEVM 목/로컬 테스트
4. KMS 복호화 콜백 + pull 환불 구현
5. 3단계 이행 에스크로 (미해결 결정 #2 확정 후)
6. 클라이언트 측: relayer SDK로 입찰가 암호화 + inputProof 생성, PDF AES 암호화 → IPFS 업로드 유틸
7. Sepolia 배포 및 E2E 시나리오 테스트 (입찰 3~5건, 무효 입찰 포함)

**필수 엣지 케이스 테스트** (fhe_auction_zkp_handoff.md Phase 1에서 차용):

- 입찰자 0명 / 1명
- 동률 입찰 (먼저 제출한 쪽이 낙찰되는지)
- 유효 입찰 0건 — 전원 maxBudget 초과 → 유찰 + 전원 환불
- 중복 입찰 시도, 보증금 불일치, 마감 후 제출

## 9. 대화에서 다룬 배경 지식 (참고)

- 비교 ZK의 원리: `a > b ⟺ (a−b−1) ∈ [0, 2ⁿ)` 범위 증명 환원, Pedersen 커밋 가법 준동형성
- 기각 패턴들: 패턴 A(낙찰가 공개 후 패자가 "내 가격 > 낙찰가" ZK 증명), 패턴 B(경매인 복호화 + 정당성 SNARK)
- 선례: 덴마크 사탕무 MPC 경매(2008, 최초 대규모 실전 MPC), Zama 토큰 세일 자체가 FHE 봉인입찰 더치 경매(2026-01)로 진행됨
- NFT 방식: ERC-721 + payable 에스크로, burn-to-redeem — **보류 (추후 고려, 2026-07-08)**. 양도 가능한 낙찰권 또는 NFT 자산 경매로 확장 시 재검토. 범용 경매(NFT 최고가/Vickrey 포함) 설계 리서치는 `docs/research/fhe_auction_zkp_handoff.md` 참조 — 단, 해당 문서의 `deposit >= bid` 제약·nullifier 커스텀 회로·secondBid 기본 추적은 본 문서의 확정 결정과 충돌하므로 채택하지 않음