# 논문 대비 노트 — 기여 주장·기존 사례 차이·수집 체크리스트

상태: **수시 갱신** (졸업작품 → 논문 전환 대비 자료 수집처)
원천: [research/prior-art-survey.md](research/prior-art-survey.md), [research/collaborative-zkp-note.md](research/collaborative-zkp-note.md), [spec.md](spec.md), [threat-model.md](threat-model.md)
규칙: 구현·측정 중 논문감 데이터(가스, HCU, 지연 시간, 테스트 결과)가 나오면 §6 체크리스트에 즉시 기록한다.

## 1. 핵심 기여 주장 (thesis statement)

> 봉인입찰의 가격 기밀화는 FHE로 이미 실증되었다(Zama, 11,000+ 입찰자). 그러나 **조달은 개찰이 끝이 아니라 계약 이행까지가 프로토콜이다.** 본 연구는 개찰 이후 구간(보증금 → 계약 → 제안서 키 전달 → 인도·검수 → 정산/몰수/유찰·재공고)까지 온체인으로 닫은 최초의 FHE 봉인입찰 조달 설계다.

한 문장 요약(초록용): "입찰가는 영구 비공개, 공개되는 것은 낙찰자·낙찰가 2개 값뿐이며, 낙찰 이후의 이행·정산까지 동일 컨트랙트의 신뢰 모델 안에서 처리된다."

## 2. 기존 사례와의 차이 (비교표 — 관련연구 표의 원형)

| 사례 (연도) | 기밀 기법 | 방향 | 패자 영구 비공개 | 무효입찰 비공개 | 라이프사이클¹ | 신뢰 모델 | 성숙도 |
|---|---|---|---|---|---|---|---|
| commit-reveal 계열 | 해시 커밋 | 양방향 | ✗ (reveal 필수) | ✗ | ✗ | 없음(잠수 인센티브) | 관행 |
| SEAL (2019) | 익명 상호작용 프로토콜 | 정방향 | ✓ | — | ✗ | **전원 온라인** 상호작용 | 학술 |
| Trustee (2019) | TEE(SGX) | 정방향 Vickrey | ✓ | — | ✗ | 하드웨어 신뢰 | 프로토타입 |
| CBT 2020 조달 ⚠ | MPC (bidder-resolved) | **조달** | ✓ | — | ✗ | 입찰자 **전원 온라인**·담합 제한 | 학술 |
| SBRAC (2021) ⚠ | 커밋+ZK | 정방향 | 부분 | ✗ | ✗ | 경매인 협조 | 학술 |
| timed-commitment 계열 (2023–24) ⚠ | 시한 커밋(VDF류) | 정방향 | ✗ (시간 경과 후 강제 개봉) | ✗ | ✗ | 지연 가정 | 학술 |
| JBFT 2024 ⚠ | FHE+계산 오라클 | 정방향 | ✓ | — | ✗ | **단일 오라클** (+담합 방지 보강) | 프로토타입 |
| BlindAuction.sol (Zama 예제) | FHE(fhEVM) | 정방향 최고가 | ✓ | — | ✗ | KMS·코프로세서 위원회 | 공식 예제 |
| Zama Public Auction (2026-01) | FHE(fhEVM) | 정방향 더치 | ✓ | — | ✗ (토큰 정산만) | 동일 | **프로덕션 (11k+)** |
| Cipherbid (2026) ⚠ | FHE(fhEVM) | 확인 필요 | ✓ | 확인 필요 | ✗ | 동일 | 테스트넷 데모 |
| **본 연구** | FHE(fhEVM) | **역방향 최저가 (조달)** | ✓ | **✓** (`FHE.le` 유효 플래그, 예외 1건 분석²) | **✓ 전 구간** | KMS 2/3 + 코프로세서 다수 (명시 분석) | Sepolia 파일럿 (예정) |

¹ 라이프사이클 = 보증금 설계 + 제안서 기밀 + 인도·검수 + 정산/몰수 + 유찰·재공고의 온체인 처리
² "전원 무효 유찰" 시 전원 예산 초과 사실 노출 — [threat-model.md](threat-model.md) §1. 이 예외를 정리(lemma) 형태로 명시하는 것 자체가 기여 요소
⚠ = 초록·2차 자료 기반 1차 조사 — **논문 인용 전 원문 검증 필수** ([prior-art-survey.md](research/prior-art-survey.md) 후속 조사 항목)

차이의 서술 구조(관련연구 2축):
- **축 1 — 기법 계보와 실패 모드**: commit-reveal(잠수) → ZK 패턴 A(낙찰가 공개+패자 협조) → 경매인 복호화 B(단일 신뢰점) → MPC/공동 SNARK(전원 온라인·담합) → TEE(하드웨어 신뢰) → FHE 오라클(단일 오라클) → **fhEVM(스테이킹 위원회+attestation)**. 각 기각 사유는 [ADR-001](decisions/001-bid-privacy-pattern-c-fhe.md)·[collaborative-zkp-note](research/collaborative-zkp-note.md)와 대응
- **축 2 — 도메인**: 범용 경매(NFT 최고가·토큰 세일) vs **조달** — 조달 고유 요구(최저가·허수 입찰 필터·제안서 기밀·이행 담보·검수 분쟁)가 설계를 어떻게 바꾸는지

## 3. 기여(Contributions) 후보 — 우선순위순

1. **C1. 조달 라이프사이클 온체인 통합** (주 기여) — §1 문장
2. **C2. 조달 특화 설계 결정과 근거의 체계화** — 고정 보증금(예치액=입찰가 힌트 차단, [ADR-004](decisions/004-fixed-deposit.md)) · 무효 여부까지 비공개인 허수 입찰 필터 · strict `FHE.lt`로 동률 규칙 자연 성립 · 패자 제안서 영구 미공개(AES+IPFS, [ADR-003](decisions/003-proposal-aes-ipfs.md)) · 2-of-3 검수([ADR-005](decisions/005-inspection-2of3.md))
3. **C3. 위협모델 정밀화** — 전원 무효 유찰 누출 정리 · 입력 검증의 실제 신뢰 앵커(ZKPoK는 오프체인, 온체인은 코프로세서 attestation 서명 검증) · finalize O(n) HCU 스케일 한계 실측과 MAX_BIDS 대응([ADR-011](decisions/011-max-bids-cap.md))
4. **C4. 설계 공간 기각 매트릭스** — 단일 prover/입찰자 MPC/위원회 위임/FHE-내-prover 전 칸 닫힘, FHE 위원회 모델이 유일 실용해임을 논증
5. **C5. Sepolia 실증과 측정** (구현 후) — §6의 데이터

## 4. 논문 뼈대 (제안)

- 제목 후보: ① "개찰 이후까지 비밀이 유지되는 온체인 조달: fhEVM 기반 봉인입찰 조달 시스템의 설계와 구현" ② "FHE 봉인입찰 조달 시스템: 패자 프라이버시와 계약 이행의 온체인 통합"
- 구성: 서론(조달 담합·정보 노출 문제) → 배경(FHE/fhEVM, ZKPoK-attestation 구조) → 관련연구(§2의 2축) → 시스템 모델·위협 모델 → 프로토콜 설계(상태 머신·공개/비공개 경계) → 보안 분석(§5) → 구현·평가(§6) → 한계·향후 연구(차순위 [ADR-006](decisions/006-no-second-place-v1.md), ERC-7984 [open-questions #1](open-questions.md)) → 결론
- 초록 뼈대: 문제 → 기존 한계(개찰까지만 다룸 + 잠수/신뢰점/온라인성) → 제안(§1) → 실증(Sepolia, n건 입찰, 측정치) → 기여 3줄

## 5. 보안 분석 절 재료 (본문에 그대로 승격할 것들)

- 공개/비공개 경계 표 — [spec.md](spec.md) §3
- 속성별 보장 방식 표 — bid privacy(FHE) / losing-bid privacy(2값만 복호화) / input validity(플랫폼 ZKPoK+attestation) / 무효입찰 비공개(ebool 플래그) / settlement correctness(상태 머신+2-of-3) / DoS 내성(pull 환불)
- 신뢰 가정 표 — **KMS 13노드 2/3 다수결 MPC, 공개 복호화 온체인 검증 임계값 7/13 (2026-07-09 확정 — litepaper + Sepolia KMSVerifier eth_call 실측, [threat-model.md](threat-model.md) §2)** · 코프로세서 >50% 정직+스테이킹/슬래싱 · Gateway(Arbitrum 롤업) 가용성
- 공개 무결성 서술 (구현 절 재료): v0.9+ 셀프 릴레잉 — reveal은 무권한 함수이며 위조 제출은 EIP-712 KMS 서명 검증(`FHE.checkSignatures`)으로 차단, 재생 방지는 dApp 책임. "오라클 없는 검증 가능 공개"로 프레이밍 가능
- **다각도 검수에서 발견·해소한 공격 2건 (2026-07-10 — 보안 분석 절 재료)**: ① finalize 지연 후 abortReveal로 유찰 강제(그리핑) → 타임아웃 앵커를 finalize 시각으로 이동([ADR-017](decisions/017-relative-windows.md)), ② 계약 후 포기가 미계약보다 저렴한 페널티 역전 → bond 하한 = 입찰보증금([ADR-018](decisions/018-bond-floor-deposit.md)). "셀프 릴레잉 공개 플로우의 타임아웃 설계는 반드시 핸들 공개 시점을 앵커로 해야 한다"는 일반 교훈으로 서술 가능
- 알려진 한계 전체 — [threat-model.md](threat-model.md) §1 (참여 사실 공개, 유찰 누출, 가용성 의존, 타임스탬프 여유)
- 정리 후보: "전원 무효 유찰을 제외한 어떤 실행 경로에서도 패자 입찰가에 대한 1비트 이상의 정보가 공개되지 않는다" — 비형식 논증으로라도 명문화

## 6. 측정·수집 체크리스트 (구현 중 채울 것)

- [x] **HCU 이론치 (2026-07-09, 공식 비용표 기반 — C3 재료)**: 개찰 루프 1회 = 글로벌 281k HCU(lt 146k + and 25k + select64 55k + select32 55k), 순차 깊이 +226k/건. 한도 글로벌 20M·깊이 5M/tx → **깊이 한도가 지배, tx당 22건 상한** (글로벌로는 71건 — 병렬성 대비 순차 체인이 3.2배 먼저 소진). 입력 검증은 HCU 0. 출처: docs.zama.org HCU 페이지 + HCULimit.sol 상수 대조
- [x] **HCU 목 실측 (2026-07-10, `computeTransactionHCU` — C3/C5 재료)**: finalize n=5 → global 1,405,224·depth 1,130,032 (이론 1,405,000/1,130,000 + trivialEncrypt 오차 ≤224 — 사실상 정확 일치). **경계 실측: n=22 성공(depth 4,972,032 ≤ 5M), n=23 revert(HCUTransactionDepthLimitExceeded)** — "순차 깊이가 지배, tx당 22건" 명제가 실행 환경에서 그대로 재현됨. 테스트: test/SealedProcurement.ts
- [x] **Sepolia 실측 — happy path 전 라이프사이클 (2026-07-14, `scripts/e2e-sepolia.ts`, 컨트랙트 [`0x6f22FABA32d5C0Fb21bE0B06a5611A2Ea0Bb0d70`](https://sepolia.etherscan.io/address/0x6f22FABA32d5C0Fb21bE0B06a5611A2Ea0Bb0d70), 원본 tx 해시·수수료는 `scripts/e2e-sepolia-result-happy.json`)**: 입찰 3건(800·950 + 예산초과 12,000 gwei 무효 1건), 총 **5,080,644 gas / 0.00566 ETH (14 tx, ~1.1 gwei 시세)**
  - deploy(notice) 2,559,626 · submitBid 첫 417,249/이후 400,165 · finalize(n=3) 476,924 · reveal 481,181 · bond 55,096 · 검수표 56,765/60,014(결정) · settle 53,455 · withdraw 30,001×4
  - **무효 입찰도 정확히 동일 가스(400,165)로 수리됨** — 유효/무효가 가스 사이드채널로도 구분 불가(조용한 배제의 실측 근거, 보안 분석 절 재료)
  - 목 대비: submitBid **+22~23%** (목 341,574/324,462 → Sepolia 417,249/400,165 — 실제 InputVerifier attestation 검증 비용). 평문 단계(bond·검수·settle·withdraw)는 목과 사실상 동일 — FHE 구간만 차이. 항목별 전체 대조는 `scripts/measure-gas.ts`(목) vs `e2e-sepolia-result-happy.json`
- [ ] submitBid 가스 평문 대비 오버헤드 % — Sepolia 실측치(417k/400k)는 확보, 평문 봉인입찰(commit-reveal) 베이스라인 측정만 남음
- [ ] finalize **가스** 스케일 곡선 (n = 1, 3, 5, 10, 20) — n=3 Sepolia 실측 476,924, 나머지 스케일 포인트 미측정
- [ ] eaddress vs euint32 인덱스 추적 HCU·가스 비교 벤치 — **구현은 euint32 인덱스로 확정([ADR-007](decisions/007-winner-index-euint32.md), 2026-07-09)**, 벤치는 별도 스크립트로 측정해 평가 절(C5)과 설계 선택 정당화에 사용
- [x] **공개(reveal) 지연 실측 (2026-07-14, Sepolia)**: finalize tx 확정 → KMS publicDecrypt 증명 수신 **5.6초(5,581ms, 첫 폴링에 성공)** → reveal tx 확정까지 추가 6.7초 — **개찰 확정→낙찰 공개 총 ~12초**. threat-model의 가용성 리스크(KMS 무응답) 대비 상시 운영 상태에서는 사실상 즉답
- [x] **클라이언트 암호화+ZKPoK 생성 시간 (2026-07-14, Sepolia relayer)**: 입력당 **9.2~9.6초** (3건: 9,190/9,412/9,615ms). inputProof 크기는 미기록(후속 실행 시 수집)
- [ ] E2E 시나리오 로그·스크린샷 — happy path(무효 입찰 혼합) 완료, 나머지 §5 엣지 케이스 결과표는 목 테스트 45건으로 갈음할지 결정 필요
- [x] **유찰 경로 실측 (2026-07-14, Sepolia SCENARIO=failed, 컨트랙트 [`0x986de618eCe1796870175cC0265241bAf6433E9F`](https://sepolia.etherscan.io/address/0x986de618eCe1796870175cC0265241bAf6433E9F))**: 입찰 2건 전원 예산 초과 → KMS가 sentinel(가격 uint64.max·인덱스 uint32.max)만 복호화 → reveal 433,814 gas로 유찰 처리 → 전원 환불·에스크로 0 (총 8 tx, 4,293,921 gas). **무효 입찰가(12,000·15,000)는 어디에도 공개되지 않음** — "전원 무효 유찰 시 유찰 사실 1비트만 누출"(threat-model §1)의 실측 실증. KMS 지연 3.6초
- [x] 배포 주소·트랜잭션 해시 (재현성 절) — `scripts/e2e-sepolia-result-*.json` (컨트랙트 주소·전체 tx 해시·가스·수수료·소요 시간)

## 7. 미결·검증 대기 (논문 전 반드시 해소)

- [ ] Cipherbid 원문 정독 — 방향(역경매 여부)·공개 범위 확정 후 §2 표 갱신
- [ ] ⚠ 표시 학술 사례 원문 검증 (SEAL·Trustee·CBT 2020·SBRAC·JBFT 2024·timed-commitment)
- [x] KMS threshold 수치 공식 확정 — 13서명자/온체인 임계값 7, Sepolia KMSVerifier 실측 (2026-07-09)
- [ ] RISS/KCI 국내 선행 연구 조사 ("전자조달 블록체인", "봉인입찰 암호화")
- [ ] SoK eprint 2025/527 정독 — 관련연구 프레이밍 보강
