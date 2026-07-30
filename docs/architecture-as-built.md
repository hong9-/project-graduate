# 아키텍처 (as-built — 소스 기준)

상태: **소스 검증 완료 (2026-07-22)** — [architecture.md](architecture.md)가 설계 시점의 확정 골격이라면, 이 문서는 현재 소스 코드에서 역으로 추출한 실제 구현 구조다. 두 문서가 어긋나는 지점은 [§6](#6-architecturemd와의-차이)에 명시했다.

다이어그램: [diagrams/sealed-procurement-as-built.html](diagrams/sealed-procurement-as-built.html) (archify, JSON 소스는 같은 폴더)

## 1. 컴포넌트 (소스 위치 포함)

| 컴포넌트 | 소스 | 역할 |
|---|---|---|
| `SealedProcurement.sol` | contracts/SealedProcurement.sol | 온체인 전체: 공고(전액 에스크로 constructor), FHE 입력 검증 포함 입찰 접수, 암호문 개찰, 셀프 릴레잉 reveal, 이행 에스크로(보증금/검수/정산), pull 환불. **공고 1건 = 컨트랙트 인스턴스 1개** |
| Dashboard Server | tasks/dashboard.ts | Node `http` 서버(:8787, **127.0.0.1 고정**). JSON API + React 빌드 서빙. **모든 tx를 hardhat 계정으로 서버가 서명**(signer 0=발주자, 1=검수인, 2+=입찰자 슬롯). 공고 레지스트리(`deployments/dashboard-registry.<network>.json`) 관리 — 온체인 레지스트리 아님 |
| React Webapp | webapp/src/ | `/buyer`(공고 생성·라이프사이클 관리), `/bidder/<addr>`(슬롯 선택·제안서 업로드·입찰). `/api/state` 4초 폴링. **가격·파일을 평문 JSON으로 서버에 전송** — 브라우저 지갑·클라이언트 암호화 없음 |
| client/ 모듈 | client/proposal.ts · ipfs.ts · reveal.ts | AES-256-GCM 제안서 암복호(keccak256 커밋), Pinata 업로드(`PINATA_JWT` 없으면 `local://` 폴백), `publicDecrypt` 개찰값+증명 취득. 대시보드·CLI·e2e 스크립트가 공유 |
| CLI · 스크립트 | tasks/procurement.ts · scripts/ | 단계별 hardhat task, measure-gas(HCU, mock 전용), e2e-sepolia(실측 타이밍) |
| `hre.fhevm` 런타임 | @fhevm/hardhat-plugin | `createEncryptedInput`·`publicDecrypt`의 단일 진입점. **relayer-sdk를 직접 import하는 코드는 없음** — Sepolia에서는 플러그인이 내부적으로 실제 릴레이어를 탄다 |
| fhEVM host 컨트랙트 | 체인상 (ZamaEthereumConfig) | ACL · InputVerifier(attestation 검증) · KMSVerifier(`checkSignatures`) — chainid로 주소 자동 분기 |
| Zama 오프체인 스택 | 외부 인프라 | Relayer(입력 중계·publicDecrypt), Coprocessor(ZKPoK 검증·FHE 실행), 임계값 KMS(MPC 복호화+서명 증명). **Sepolia에서만 실제로 동작** |
| IPFS (Pinata) | 외부 | AES 암호화된 제안서 PDF. 온체인에는 CID + keccak256만 |

## 2. Mock vs Sepolia — 분기 방식

분기는 **`network.name` 문자열**로만 이뤄진다 (`tasks/dashboard.ts:80` `isMock = localhost || hardhat`). 컨트랙트는 양쪽 동일 코드(`ZamaEthereumConfig`가 chainid로 host 주소 분기).

| 항목 | localhost / hardhat (mock) | Sepolia (실제) |
|---|---|---|
| FHE 암복호 | `@fhevm/mock-utils` 인메모리 (실제 암호화 없음) | 실제 relayer → coprocessor → **임계값 KMS** (`hre.fhevm` 경유) |
| 시간 제어 | `advance-time` 액션(`evm_setNextBlockTimestamp`) + UI 시간이동 버튼 | **차단** (dashboard.ts:429 throw). e2e는 실제 벽시계 대기 |
| reveal 증명 | 즉시 | KMS 증명 폴링(최대 40회/15s, e2e-sepolia.ts:139) — 실측 지연 데이터 |
| HCU 측정 | `fhevm.computeTransactionHCU` | 불가 |
| 레지스트리 | `dashboard-registry.localhost.json` (노드 재시작 시 `missing`) | `dashboard-registry.sepolia.json` 영속 |
| 이벤트 조회 | 전 범위 | RPC 제한 시 최근 ~45000블록 폴백 |
| 탐색기 링크 | 없음 | Etherscan |

## 3. 입찰 제출 경로 (실제 구현)

```
브라우저(/bidder) ──평문 {slot, priceGwei, fileBase64} JSON──▶ Dashboard Server
  서버: ① encryptProposal (AES-256-GCM, keccak256 커밋)
        ② uploadToIpfs (Pinata / local:// 폴백)
        ③ fhevm.createEncryptedInput(contract, bidderAddr).add64(price).encrypt()
           → mock: mock-utils / Sepolia: relayer ZKPoK → coprocessor attestation
        ④ submitBid(handle, inputProof, hash, CID) + fixedDeposit — signers[slot+1] 서명
  응답: {cid, hash, aesKey} → 브라우저 localStorage 보관 (AES 키는 체인에 안 올라감)
```

즉 **as-built는 신뢰 기반 데모 콘솔**이다: FHE 암호화·AES·IPFS·서명이 전부 서버 프로세스에서 일어나며, 설계 문서의 "입찰자 클라이언트가 로컬에서 relayer SDK로 암호화"와 다르다(§6-2).

## 4. 라이프사이클 (소스 기준)

`Open → RevealPending → Revealed → Contracted → Inspected → Settled | Failed` — **`Closed`는 enum에 예약만 되어 있고 진입하지 않음**(chunked finalize 보류 대비, SealedProcurement.sol:78).

1. **공고** — constructor에서 예산 전액 wei 에스크로(`WrongEscrow` 검증). buyer==arbiter 금지, buyer/arbiter 입찰 금지(2-of-3 표 독점 방지)
2. **입찰** — `FHE.fromExternal` → `le(price, maxBudget)`·선택적 `ge(floorPrice)` → **`allowThis` 필수** → 저장. `MAX_BIDS = 20`
3. **개찰** — `finalize()`: 암호문 running-min O(n) (`and`+`lt`+`select`, 동가는 선착순), `makePubliclyDecryptable(bestPrice, bestIdx)`, `RevealReady(priceHandle, idxHandle, n)` 발행
4. **공개** — 누구나 `publicDecrypt([price, idx])` → `reveal(clearPrice, clearIdx, proof)`. `FHE.checkSignatures(handles, abi.encode(clearPrice, clearIdx), proof)` — **인코딩 순서는 (price, idx)**. one-shot 재생 방지. `idx == uint32.max` 센티널 = 유찰. 패자 보증금+예산 잉여 즉시 pendingReturns. 타임아웃 시 `abortReveal()`(finalizedAt 기준)
5. **계약** — 낙찰자가 `performanceBond() - fixedDeposit` 추가 예치(보증금 전환, `max(낙찰가×요율, 보증금)` 하한). AES 키는 오프체인 전달
6. **검수** — 2-of-3 (발주자/낙찰자/검수인), deliveryWindow 내 표 철회 가능
7. **정산/몰수** — `settle()`: 낙찰가+보증금 → 낙찰자. `forfeit()`: 미이행/미계약 시 발주자에게 몰수. 전부 pull 패턴 `withdraw()`

## 5. 배포·환경

- 네트워크: `hardhat`(31337)·`anvil`·`sepolia`(`SEPOLIA_RPC_URL` > Infura). 자격증명: hardhat vars `MNEMONIC`/`INFURA_API_KEY`, env `PINATA_JWT`
- `deploy/deploy.ts`: 데모 공고 1건 (BUDGET_GWEI 등 env 조정). 대시보드는 npm script 없이 `npx hardhat --network <net> dashboard`

## 6. architecture.md와의 차이

소스와 대조해 확인된 불일치. **1번은 문서 오류**(수정 필요), 나머지는 설계 의도 vs 구현 현실의 간극이다.

1. **reveal 인코딩 순서**: architecture.md §3은 `abi.encode(idx, price)`로 기술하나 소스는 `abi.encode(clearPrice, clearIdx)` — **price 먼저** (SealedProcurement.sol:307, 핸들 순서 `[bestPrice, bestIdx]`와 일치). 문서 순서대로면 검증 실패한다
2. **클라이언트 암호화 위치**: 문서는 "Bidder Client가 relayer SDK로 로컬 암호화"라 하지만, 실제로는 대시보드 **서버**가 암호화·서명 전부 수행(§3). relayer-sdk 직접 import 코드 없음 — `hre.fhevm` 경유 간접 사용
3. **`Closed` 단계 미사용**: 문서 상태 머신의 `Open → Closed → RevealPending`은 실제로 `Open → RevealPending` 직행
4. **버전 드리프트**: 문서 relayer-sdk 0.4.4 vs package.json ^0.4.1
5. **KMS 7/13 임계값**: 문서의 실측 주장일 뿐 소스에서 검증되는 값 아님(컨트랙트는 `checkSignatures` 호출만)
6. **공고 레지스트리**: 문서에 없는 서버측 JSON 레지스트리(`dashboard-registry.<network>.json`)가 존재. 온체인 레지스트리는 없음
