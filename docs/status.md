# 진행 상황

최종 갱신: 2026-07-22

## 현재 단계

**설계 확정 완료, 구현 착수 전.** Claude.ai 대화에서 아키텍처·핵심 결정을 확정하고 문서 체계를 구축한 상태. 코드 스캐폴딩은 아직 없음.

## 완료된 것

- [x] 설계 리서치 (범용 경매 → 조달형 봉인입찰로 범위 확정) — [research/](research/)
- [x] 핵심 설계 결정 6건 확정 — [decisions/](decisions/)
- [x] AI 문서 체계 구축 (AGENTS.md + docs/)
- [x] docs/research 리뷰 지적 반영 (2026-07-09) — 아카이브 배너·경로 수정, threat-model에 전원 무효 유찰 누출 명시, open-questions #7(HCU 한도) 신설, ADR-002에 nullifier 기각 사유 보강. 베이스라인 커밋: `a110ea4`
- [x] 입력 ZKP(inputProof) 구조 검증 (2026-07-09) — 실체는 "클라이언트 ZKPoK → 코프로세서 오프체인 검증·서명 → 온체인은 attestation 서명 검증" 2단계. KMS는 litepaper 기준 13노드 2/3 다수결(open-questions #4 후보값, 미확정)
- [x] 공동 ZKP(collaborative zk-SNARK) 방식 검토 후 기각 — [research/collaborative-zkp-note.md](research/collaborative-zkp-note.md)
- [x] 선행 사례 조사 — [research/prior-art-survey.md](research/prior-art-survey.md). 최근접: Cipherbid(데모, 라이프사이클 없음)·CBT 2020 MPC 조달. 차별점: 조달 라이프사이클 온체인 통합
- [x] 논문 대비 노트 신설 — [thesis-notes.md](thesis-notes.md) (기여 주장·비교표·측정 체크리스트, 수시 갱신 문서로 문서 지도 등록)
- [x] 데이터 모델 기준안 (2026-07-09) — [data-model.md](data-model.md): ZKP 입력 2단계 구조, storage, 트랜잭션 페이로드, 이벤트, 오프체인 포맷. 승자 추적 euint32 인덱스 확정([ADR-007](decisions/007-winner-index-euint32.md)). architecture(입력 검증 2단계)·threat-model(위원회 신뢰 앵커) 반영. KMS 수치는 후보값 기재, 작업 1 재확인(#4). 미결 신규: #8(이행보증금), #9(키 전달 확인)

- [x] 설계 결정 3건 확정 (2026-07-09) — floorPrice 공고 파라미터 채택([ADR-008](decisions/008-floorprice-optional-param.md)), 마감 경계 strict 상보 분할([ADR-009](decisions/009-deadline-boundary-strict.md)), 방향 반전은 문서 서술만([ADR-010](decisions/010-reverse-mode-docs-only.md)). open-questions 구 #2·#5·#6 삭제(번호 재부여 없음), spec §4·§5, data-model, threat-model 반영 완료

- [x] **작업 1: fhEVM 환경 검증 완료 (2026-07-09)** — 리서치 에이전트 3개 병렬 조사(Solidity API/ACL, 복호화/KMS, HCU/SDK), 전부 공식 소스(0.11.1 npm 타볼·GitHub 소스·docs.zama.org·Sepolia 온체인 eth_call) 검증. 핵심 발견:
  - `@fhevm/solidity` 0.11.1 / pragma ^0.8.24. 타입·연산 전부 존재(select eaddress 포함, 비교는 스칼라 오버로드 있음). **`SepoliaConfig` 제거됨 → `ZamaEthereumConfig` 상속** (chainid 자동 분기)
  - **`FHE.allowThis`는 submitBid에서 필수** (연산 결과는 transient 권한만 자동 부여 — 누락 시 finalize revert)
  - **오라클 콜백(requestDecryption+requestId) v0.9에서 제거 → 셀프 릴레잉 공개 플로우로 데이터 모델 §3·상태 머신 교체** (makePubliclyDecryptable+이벤트 → 오프체인 publicDecrypt → 무권한 reveal + checkSignatures + one-shot 플래그). #12 쟁점 재정의(콜백 미도착 모드 소멸, 가용성 리스크만 잔존)
  - **HCU: 깊이 한도(5M/tx)가 지배 → finalize tx당 ~22건 상한** (루프당 글로벌 281k·깊이 226k). #7에 수치 기재, 결정 대기
  - **구 #4 확정**: KMS 13노드 2/3 MPC, 온체인 검증 임계값 7/13 (Sepolia KMSVerifier 실측) → threat-model §2 기재, open-questions에서 삭제
  - 반영: architecture.md(§1·2·3·4 전면), data-model.md(⚠ 전부 해소), threat-model.md, thesis-notes.md(§5·6·7)

- [x] **작업 2: 스캐폴딩 완료 (2026-07-09)** — fhevm-hardhat-template을 리포 루트에 이식(@fhevm/solidity ^0.11.1, @fhevm/hardhat-plugin ^0.4.2, solc 0.8.27/cancun). `npm run compile` + `npm test` 통과(FHECounter 목 테스트 3건). package.json 프로젝트 정보 교체, README 프로젝트용 교체, AGENTS.md 명령어 섹션 기록. 템플릿 예제(FHECounter.sol, 관련 test/tasks/deploy)는 SealedProcurement 구현 후 제거 예정. 커밋은 미실행(사용자 요청 시)

- [x] **작업 3~4: SealedProcurement.sol 입찰·개찰·reveal·환불 구현 완료 (2026-07-10)** — `contracts/SealedProcurement.sol` + `test/SealedProcurement.ts` (15케이스 전부 통과, lint 클린)
  - submitBid(fromExternal → valid 플래그: 스칼라 le + optional floorPrice ge → allowThis), finalize(암호문 running minimum, strict lt, euint32 인덱스), 셀프 릴레잉 reveal(checkSignatures + phase one-shot), withdraw(pull)
  - spec §5 엣지 케이스 8종 전부 테스트: 0명/1명/동률/전원무효(sentinel 유찰+환불)/중복/보증금 불일치/마감 경계(ADR-009)/floorPrice(ADR-008). 추가: reveal 재생 방지, 위조 평문 거부, 무효입찰 조용한 배제
  - **HCU 실측(#7 근거)**: n=5 → global 1,405,224·깊이 1,130,032 (이론치 일치). **경계: n=22 성공(깊이 4,972,032), n=23 revert** — 목 HCULimit에서 "tx당 22건" 그대로 재현. 낙찰자 보증금은 #8 확정까지 보류
  - 이행 단계(5+) 함수는 미결 #8~#11 확정 전이라 의도적 미구현 (Phase enum에 예약). solhint: immutable SNAKE_CASE·gas 힌트 2종 규칙 off(.solhint.json — getter명을 data-model과 일치 유지), prettier는 한국어 docs 제외(.prettierignore)

- [x] **구 #7 확정 (2026-07-10)**: HCU 대응은 **`MAX_BIDS = 20` 입찰 수 상한**([ADR-011](decisions/011-max-bids-cap.md)) — submitBid에 `TooManyBids` 가드, 테스트(20건 개찰 성공 depth 4,520,032 + 21건째 revert). **chunked finalize는 기각 아닌 보류** — 상한 초과 수요가 실제로 생기면 적용(Phase.Closed·storage tally가 호환 유지). spec §4, architecture §3, data-model, threat-model 반영

- [x] **이행 단계 설계 결정 5건 확정 (2026-07-10)** — 구 #8~#12 전부 해소, open-questions에는 파일럿 후 항목(#1, #3)만 남음:
  - [ADR-012](decisions/012-performance-bond-rate-conversion.md) 이행보증금 = 낙찰가 × rate(공고 고정) + 입찰보증금 자동 전환
  - [ADR-013](decisions/013-buyer-escrow-at-notice.md) 발주자 대금은 공고 시 maxBudget 전액 예치(constructor payable), 낙찰 시 차액 환급
  - [ADR-014](decisions/014-abort-reveal-timeout.md) revealTimeout 후 누구나 abortReveal → 유찰·전원 환불
  - [ADR-015](decisions/015-inspection-early-forfeit-single-deadline.md) 거부 2표 조기 forfeit + deliveryDeadline 단일 기한 + 표 번복 허용
  - [ADR-016](decisions/016-key-delivery-offchain.md) AES 키 전달 순수 오프체인 (이행보증금 예치와 동시 이행 관례)
  - data-model §2·§3 갱신 (constructor payable·performanceBondRate·revealTimeout·inspectionVotes·settle/forfeit/abortReveal 행), spec §4, threat-model 가용성 문구

- [x] **작업 5: 이행 에스크로 구현 완료 (2026-07-10)** — constructor payable(대금 전액 예치)·reveal 차액 적립·depositPerformanceBond·submitInspection(2표·번복)·settle·forfeit·abortReveal·`_failTender` 헬퍼. 테스트 26케이스(자금 보존 drain-to-zero 4경로 포함) 전부 통과
- [x] **전체 검수 (2026-07-10, /code-review high — 파인더 8각도 × 후보 38건 → 검증 통과 10건)** 및 수정 반영:
  - **CONFIRMED 수정 3건 (사용자 결정)**: ① abortReveal 그리핑(finalize 지연 악용) + reveal 지연 시 계약 윈도 0 + 검수 윈도 압축 → **상대 윈도 재구조화** ([ADR-017](decisions/017-relative-windows.md), ADR-014·015 개정), ② 계약 후 포기 페널티 역전·bond 0 라운딩 → **bond 하한 = fixedDeposit** ([ADR-018](decisions/018-bond-floor-deposit.md), ADR-012 개정, performanceBond는 유도 view로 전환), ③ uint64 wei 예산 상한 18.4 ETH → **가격 단위 gwei** ([ADR-019](decisions/019-price-unit-gwei.md))
  - 기계적 수정: fixedDeposit>0 검증, buyer/arbiter 입찰 차단(표 집계 보호), `_failTender` 중복 제거, forfeit 공통 tail, 경계 규약 strict 통일, data-model 동기화(reveal 파라미터 순서·revealed 플래그 삭제·RevealAborted 이벤트), 테스트 보강(그리핑 회귀·경계 블록·drain-to-zero·settle 이중 호출)
  - 잔여 (수정 안 함): deploy/deploy.ts가 여전히 FHECounter만 배포 — 작업 7(Sepolia)에서 SealedProcurement 배포 스크립트 작성 시 해소 예정

- [x] **작업 6: 클라이언트 유틸 + 라이프사이클 CLI 완료 (2026-07-10)** — `client/`(proposal.ts AES-256-GCM+keccak 커밋·ipfs.ts Pinata 핀닝(JWT 없으면 dev CID)·reveal.ts 셀프 릴레잉 헬퍼) + `tasks/procurement.ts`(notice/bid/finalize/reveal/abort/bond/inspect/settle/forfeit/withdraw/status — 목/Sepolia 공용). 제안서 유닛 테스트 6건 추가(총 35 passing), 기존 테스트의 복호화 헬퍼를 client/reveal로 통합. **localhost 노드에서 전 라이프사이클 CLI 스모크 완주**(공고→입찰 2건→개찰→공개(800 gwei 낙찰)→보증금→검수 2표→정산→인출, 금액 검증 일치). AGENTS.md 명령어 갱신

- [x] **테스트 강화 2차 (2026-07-13, 시나리오 공간 기반)** — 커버리지와 별개로 시나리오 축 점검 후 5건 추가 (총 45 passing):
  - **공격 실증**: 타인 inputProof 도용 제출 거부 + 타 컨트랙트 바인딩 암호문 거부 — threat-model "(contract, user) 바인딩" 완화를 목에서 실증
  - **도메인 규칙 명문화**: 0원 입찰은 floor 미설정 시 유효·낙찰 (ADR-008이 존재하는 이유를 테스트로 고정)
  - **동일 블록 경합**: 타임아웃 시점의 reveal vs abortReveal — 정확히 하나만 성공, RevealPending에 고착되지 않음 (ADR-014 트레이드오프 실증)
  - **무작위 불변식**: 고정 시드 PRNG로 8라운드 × (입찰 0~5건·예산 초과 혼합·종결 경로 5종 무작위) — 모든 조합에서 escrow drain-to-zero + 종결 phase 보장
- [x] **테스트 강화 (2026-07-13, 커버리지 기반)** — SealedProcurement **구문 100% (82/82), 브랜치 95/96**. 추가: constructor 검증 매트릭스 8종, phase 가드 매트릭스(NotOpen·WrongPhase 4종), FHE 포함 경계(가격==maxBudget·==floorPrice 유효), winner+arbiter 2표 조합(발주자 거부권 없음 입증), **pull 패턴 DoS 격리 실증**(ETH 수신 거부 계약 `contracts/test/RejectingBuyer.sol` — EthTransferFailed 후에도 청구권 보존·타인 무영향), 기한 forfeit 경로 drain 검사. 총 40 passing. 유일한 미커버 브랜치는 reveal의 `BadWinnerIndex`(정직한 KMS 증명으로는 도달 불가한 심층 방어 — 의도된 미커버)

- [x] **코드리뷰(max) 후속 수정 (2026-07-13, /code-review max — 파인더 10각도 → 확정 13건 반영, 총 45 passing 유지)**:
  - **공격 실증 강화**: 두 도용 테스트의 bare `.to.be.reverted`를 InputVerifier의 `InvalidSigner` 커스텀 에러 단언으로 고정(WrongDeposit 등 무관한 revert로 통과하는 vacuous-pass 차단), 타 컨트랙트 바인딩 테스트에 positive control(동일 암호문을 바인딩된 컨트랙트에 제출 → 성공) 추가, `bidWithEncrypted`가 `fixedDeposit()`을 체인에서 읽도록 수정
  - **무작위 불변식 수정 (2차 항목 정정)**: 시드 0xc0ffee가 expireForfeit 경로를 한 번도 안 뽑는 문제(“5종 무작위” 주장은 실제 4종이었음) → 경로를 라운드로빈 큐에서 실행된 라운드만 소비하는 방식으로 교체 + **5종 전부 실행 단언** + 라운드별 정확한 종결 phase 단언(범위 [6,7] 폐기)
  - **pull 패턴 격리 실증 정정**: 기존 테스트는 청구인이 1명이라 '타인 무영향'이 미검증이었음 → 예산 초과 입찰자(제2 청구인)를 추가해 EthTransferFailed 후 타인 인출 성공 + 잔액 일치를 실제 단언
  - **경합 테스트 강화**: hardhat FIFO로 결과가 결정적임을 실측 확인(reveal 승리·abort revert·phase==3 정확 단언, 기존 status-sum 헤지 폐기), 제목이 약속하던 자금 검증 추가(정산까지 완주 후 drain-to-zero), finally에서 evm_mine으로 고정 타임스탬프/pending tx 누수 차단
  - **타입/도구**: 커밋에 포함됐던 tsc 에러 2건(TS2322/TS2554) + 기존 1건을 `CtorArgs` 튜플 타입으로 해소(`npx tsc --noEmit` 클린), tsconfig include에 `scripts/**/*` 추가(`npm run lint`가 measure-gas.ts 존재 시 실패하던 문제 해소)
  - **scripts/measure-gas.ts (신규 기록)**: 로컬 목 가스 실측 스크립트 — **localhost 전용 가드**(기본 네트워크는 initializeCLIApi에서, Sepolia는 evm_setNextBlockTimestamp에서 죽는 문제를 명확한 에러로 차단), 단일 샘플 외삽 폐기(14개 tx 전부 실측 합산: 첫 입찰 341,574 vs 이후 324,462·결정 검수표 60,014 vs 첫 표 56,765), 유찰 sentinel 가드, 낙찰자 하드코딩 제거(clearIdx로 유도), 입찰금 `fixedDeposit()` 체인 읽기, typed factory. **실측: happy path 합계 4,507,320 gas (mock, n=3)** — FHE tx는 mock 수치이므로 Sepolia 수치는 작업 7에서
  - 반영 안 한 경미 항목(리뷰 기록): bidWithEncrypted↔bid 헬퍼 통합, hardhat-gas-reporter 중복, status.md 중복 카운트 등

- [x] **작업 7: Sepolia 배포 + E2E 완료 (2026-07-14)** — 실제 FHE 스택(코프로세서·relayer·KMS)에서 전 라이프사이클 2개 시나리오 완주. 실행 스크립트 `scripts/e2e-sepolia.ts`(SCENARIO=happy/failed, 전 tx 가스·수수료·지연 JSON 기록 → `scripts/e2e-sepolia-result-*.json`)
  - **happy path** (컨트랙트 `0x6f22FABA32d5C0Fb21bE0B06a5611A2Ea0Bb0d70`): 입찰 3건(800·950 낙찰 + 12,000 gwei 예산 초과 무효) → 개찰 → reveal(800 gwei, idx 0) → 보증금 → 검수 2표 → 정산 → 인출 4건 → 에스크로 0. **14 tx, 5,080,644 gas ≈ 0.0057 ETH**
  - **유찰 경로** (컨트랙트 `0x986de618eCe1796870175cC0265241bAf6433E9F`): 전원 예산 초과 → sentinel 공개 → 전원 환불·에스크로 0. 무효 입찰가는 어디에도 공개 안 됨 (8 tx, 4,293,921 gas)
  - **핵심 실측 (thesis-notes §6 기록)**: KMS publicDecrypt 지연 **5.6초/3.6초**(개찰→공개 총 ~12초), 클라이언트 ZKPoK 암호화 입력당 **9.2~9.6초**, submitBid 목 대비 **+22~23%**(417,249/400,165), **무효 입찰 가스가 유효와 동일**(조용한 배제의 사이드채널 부재 실증)
  - 부수 작업: FHECounter 템플릿 완전 제거(컨트랙트·테스트·태스크·config), deploy/deploy.ts를 SealedProcurement 데모 공고용으로 교체(env 파라미터), hardhat.config에 `SEPOLIA_RPC_URL` 오버라이드 추가(저장된 INFURA_API_KEY가 무효라 publicnode 공개 RPC 사용), 테스트 42 passing 유지
  - 자금: pk910 PoW faucet으로 2.5 ETH 채굴(signer0), signer1~4에 0.1~0.15씩 분배. 잔여 ~2.3 ETH — 추가 측정에 충분

- [x] **웹 대시보드 추가 (2026-07-14, 사용자 요청)** — `tasks/dashboard.ts`(hardhat task + JSON API, 127.0.0.1 전용) + `web/dashboard.html`(단일 파일, 다크/라이트). 버튼으로 전 라이프사이클 실행, 단계 스테퍼·참여자 잔액/미인출·tx 가스 로그·KMS 복호화 지연 타일 표시. 목 모드에서는 마감/타임아웃 시간 이동 버튼 지원. 로컬 목에서 happy path(14 tx, 에스크로 0)와 유찰 분기 모두 API로 검증 완료. 용도: 작업 7 수동 재연, 논문 시연·스크린샷(thesis-notes §6 "E2E 로그·스크린샷" 재료)

- [x] **논문 초안 v0.1 작성 (2026-07-15, 사용자 요청)** — [thesis-draft.md](thesis-draft.md): 학부 졸업논문 형식(국문 + 영문 초록), 서론~결론 9개 장 + 참고문헌 + 재현 부록. thesis-notes의 기여 주장(C1~C5)·비교표·측정치, spec/threat-model/ADR 19건, Sepolia 실측 전부 반영. **미해결**: 저자·소속 플레이스홀더, ⚠ 문헌 7건 원문 검증 전(인용 확정 금지), 국내 선행(RISS/KCI) 미조사 — thesis-notes §7 체크리스트와 연동

- [x] **아키텍처 다이어그램 v2 + 미결 #4 등재 (2026-07-15~16)** — archify로 [diagrams/sealed-procurement-v2.html](diagrams/sealed-procurement-v2.html) 신규 작성(코드베이스 기준 재구성, 수정용 JSON 소스 동봉; v1도 보존). 설계 논의로 [open-questions.md](open-questions.md) **#4**(사전 적격심사/2단계 입찰 — 부실 제안서 저가 낙찰 경로와 방어 3겹 정리) + **#4-a**(심사↔입찰 비연결화 5안 비교표 — 블라인드 서명·Semaphore ZK 집합 소속·신원 봉인 역전 등; MAX_BIDS=20 전제에서 ③ Semaphore식이 유력, 최소 승인 인원 규칙 필요) 등재

- [x] **React 대시보드 v1 (2026-07-16, 사용자 요청)** — `webapp/`(Vite + React 19 + Tailwind v4 + shadcn 스타일 수제 컴포넌트, react-router, sonner) 신설. `web/dashboard.html`은 React 검증 완료까지 `/legacy`로 유지
  - **발주자 페이지** `/buyer`: 공고 생성 폼(예산·최저가·접수기간·보증금·요율·타임아웃 3종 + **입찰자 슬롯 수 1~18 선택**), 기존 공고 연결, 관리 탭(단계 스테퍼·스탯 그리드·접수 입찰 테이블(가격 비표시)·참여자/환불 테이블·검수 2-of-3 UI(발주자/중재자/낙찰자 선택)·tx 로그·mock 시간 이동 버튼·입찰자 접속 링크 복사)
  - **입찰자 페이지** `/bidder/<주소>`: 공고 ID 입력 입장, 슬롯 선택(제출 여부 표시), **제안서 드래그앤드랍 업로드**(5MB 제한, base64 전송), **입찰가 콤마 자동 포맷 입력**(예산/최저가 클라이언트 검증), 제출 결과(CID·proposalHash·AES 키)를 localStorage 보관, 개찰 후 낙찰/패자 분기(보증금 예치·환불 인출)
  - **서버 확장** (tasks/dashboard.ts): notice/attach가 `bidderCount` 수용(세션 슬롯 수, hardhat 계정 배정, 최대 18), bid가 `slot`+`fileName`+`fileBase64` 수용(legacy `signer`도 호환)·중복/범위 가드·세션 bids 기록, state에 bidderCount/maxBidderSlots/bids 노출, webapp/dist 정적 서빙 + SPA 폴백 + `/legacy` 라우트
  - 검증: 로컬 목에서 슬롯 5명 공고 → 파일 입찰 2건 → 중복/범위 에러 확인 → 시간 이동 → 개찰 → 공개(700 gwei 낙찰) → 보증금 → 검수 2표 → 정산 → 인출 완주. `tsc --noEmit`·`vite build`·루트 `npm run lint` 클린(webapp은 루트 eslint/prettier에서 제외, 자체 typecheck 사용)
  - 미결/후속: 웹앱 자체 eslint 미구성, 브라우저 실사용 QA(드래그앤드랍·다크모드 토글) 후 legacy 제거 판단

- [x] **온체인 내역 타임라인 + 컬러 시스템 개편 (2026-07-16, 사용자 요청)**:
  - **`/api/events`** (tasks/dashboard.ts): 컨트랙트 이벤트 전체를 `queryFilter("*")`로 조회(공개 RPC의 getLogs 범위 제한 대비 최근 45k 블록 폴백), 이벤트명·명명된 인자·블록·타임스탬프 반환. 세션 로그와 달리 **서버 재시작·attach 후에도 체인에서 전체 이력 복원** — 실측 확인(정산 완료 공고 attach → 11건 전부 재구성)
  - **OnchainLog 컴포넌트**: 발주자 관리 탭(전체) + 입찰자 페이지(최근 8건) 타임라인. 이벤트별 한국어 서술로 공개·비공개 경계를 명시(BidSubmitted="입찰가는 암호문 봉인, 해시·CID만 공개", Revealed="공개된 값은 낙찰자·낙찰가 2개가 전부"). sepolia면 Etherscan tx 링크. 목 모드에서 `PublicDecryptionVerified`(KMS 검증)도 컨트랙트 주소로 잡힘 → 라벨 매핑 포함
  - **컬러 시스템**: 다크 = 네이비 계열(oklch hue 262 표면·보더·프라이머리), 라이트 = 쿨톤. Card에 `tint` prop 신설(파스텔 bg + 동일 색상 진한 border, 라이트/다크 모두 정의) — 공고 생성=blue, 관리 현황=indigo, 접수 입찰=violet, 참여자·환불=teal, 온체인 내역=cyan, 세션 tx 로그=slate, 내 입찰(봉인)=emerald, 개찰 결과=amber, 유찰/실패=rose
  - 검증: tsc·vite build·루트 lint 클린. 논문 시연 포인트: 온체인 내역 화면 자체가 "패자 입찰가 영구 비공개" 실증 스크린샷 재료 (thesis-notes §6)

- [x] **공고 목록·다중 공고 관리 (2026-07-16, 사용자 요청)** — 세션이 공고 1건만 기억하던 한계 해소:
  - **서버** (tasks/dashboard.ts): 공고 레지스트리를 `deployments/dashboard-registry.<network>.json`에 영속 저장(생성·연결 시 자동 등록, 재시작에도 유지). 세션 상태(tx 로그·입찰 기록·슬롯 수·KMS 지연)를 **컨트랙트별 Map으로 분리** — 공고 전환이 다른 공고의 기록을 지우지 않음(전환 A→B→A에서 A의 bids/log 보존 검증). `GET /api/notices`가 레지스트리 + 체인 실시간 상태(phase·bidCount·마감·에스크로) 반환, 코드 없는 주소는 `missing` 플래그(목 노드 재시작 대비). `forget` 액션으로 목록 제거(체인 데이터는 불변)
  - **UI**: 발주자 페이지에 **"공고 목록" 탭** 신설 — 공고별 카드(단계 배지 색상 매핑·예산·입찰 n/슬롯·마감·에스크로·현재 연결 링 표시)에서 관리 전환 / 입찰자 링크 복사 / 목록에서 제거. typechain queryFilter("\*") 타입 거부는 BaseContract 캐스팅으로 해소(루트 tsc 클린)
  - 남은 한계(의도): active 공고는 서버 전역 1개라 발주자·입찰자 페이지가 **동시에 서로 다른 공고를 조작하면 세션이 전환**됨(입찰자 페이지에 전환 확인 카드 있음). 완전 해결은 전 API의 contract 파라미터화(stateless) — 필요해지면 후속 작업

- [x] **as-built 아키텍처 문서 + 다이어그램 (2026-07-22, 사용자 요청)** — "Sepolia가 mock으로 표기된 것 아닌가" 지적을 계기로 소스 전수 확인 후 [architecture-as-built.md](architecture-as-built.md) 신설(컴포넌트 소스 매핑, mock vs Sepolia 분기표 — mock은 localhost 전용·Sepolia는 실제 relayer/coprocessor/임계값 KMS, 서버측 암호화 실태, 라이프사이클). archify 다이어그램 [diagrams/sealed-procurement-as-built.html](diagrams/sealed-procurement-as-built.html) 신규 + 기존 v2는 React 대시보드 반영 갱신
  - **문서-소스 불일치 6건 발견** (as-built §6): ⚠ **architecture.md §3의 reveal 인코딩 순서가 반대로 기술됨** — 소스는 `abi.encode(clearPrice, clearIdx)` (price 먼저, SealedProcurement.sol:307). 그 외: 클라이언트 암호화 위치(문서=클라이언트 로컬 vs 실제=대시보드 서버), Closed 단계 미사용(Open→RevealPending 직행), relayer-sdk 버전 표기 드리프트(0.4.4 vs ^0.4.1), KMS 7/13은 소스 비검증 주장, 서버측 공고 레지스트리 미기재. ①은 사용자 승인 후 architecture.md §3에 정정 반영(2026-07-22), 나머지는 as-built §6에 기록만 유지

- [x] **졸업작품 발표자료 제작 (2026-07-24, 사용자 요청)** — [presentation/sealed-procurement-defense.html](presentation/sealed-procurement-defense.html) (오프라인 단일 HTML 덱 22장, 15~20분 심사용) + 발표자 노트 + sources.json. build-html-slides 스킬 Full Validation 완주: Chromium 22장×3프로파일 렌더 → 독립 리뷰어 2명 전수 시각 검수(결함 발견: 한국어 단어 중간 줄바꿈 6장·하단 여백 과다 2장 → keep-all 전역 적용·14/18 재구성 후 재검증 통과) → 크로스리뷰 5장 + 품질 점수 **22/24**. 내용: 문제→선행 한계→C1 주장→경계/아키텍처/개찰/셀프릴레잉→에스크로→공격 2건→신뢰모델 lemma→HCU 22건 실측→Sepolia happy/유찰 실측→대시보드 데모→비교표→기여·한계. 에셋: 대시보드 카드 캡처 3장(WebP)·Pretendard/JetBrains Mono 로컬 번들(OFL). 발표자 이름·소속은 의도적으로 미기재(커버 하단에 필요 시 추가). 검증 워크스페이스: `~/.claude/build-html-slides/workspaces/sealed-procurement-defense-*` (증분 수정용 유지). 후속 수정: 사용자가 7장 다이어그램의 대시보드→릴레이어 점선이 SealedProcurement 노드를 관통하는 결함 발견 → 릴레이어를 Zama 박스 하단으로 재배치·하단 거터 우회 라우팅(부수 효과로 KMS→릴레이어 반환 엣지가 as-built 문서와 더 일치), 증분 재렌더·재검수·크로스리뷰·재점수(22/24 유지)까지 재완주

## 다음 작업 (순서대로)

8. **측정 마무리 (선택, 논문 평가 절 보강)** — finalize 가스 스케일 곡선(n=1,5,10,20 Sepolia 실측: 회당 공고 배포+n건 입찰 필요), inputProof 크기 기록, 평문 commit-reveal 베이스라인 대비 submitBid 오버헤드 %, eaddress vs euint32 벤치(ADR-007 정당화)
9. **논문 집필 준비** — thesis-notes §7 미결 해소(Cipherbid 원문, ⚠ 학술 사례 검증, RISS/KCI 국내 조사, SoK eprint 정독) 후 §4 구성안대로 초안 착수

## 블로커 / 메모

- 블로커 없음. [open-questions.md](open-questions.md)에는 파일럿 후 재검토 항목(#1 기밀 토큰, #3 차순위)과 v2/논문 향후 과제 항목(#4 사전 적격심사·#4-a 비연결화)만 남음.
- Sepolia 실행 시 `SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com` 필요 (hardhat vars의 INFURA_API_KEY가 무효 — 유효 키 재발급 시 생략 가능). PINATA_JWT 미설정이라 IPFS는 dev CID (실핀닝 원하면 설정)
