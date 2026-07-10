# 연구 노트 — 선행 사례 조사: FHE 봉인입찰 조달 시스템

작성일: 2026-07-09 (웹 검색 스냅샷)
조사 질문: "fhEVM 기반 봉인입찰 **조달**(최저가 역경매) + 실물 인도·검수·정산 에스크로" 조합이 기존에 존재하는가?

## 요약

- **FHE 봉인입찰 자체는 확립된 선례가 다수** — Zama 공식 예제, 프로덕션 토큰 세일(11,000+ 입찰자), 커뮤니티 데모들. "FHE로 봉인입찰"만으로는 신규성이 없다.
- **조달 방향(최저가) FHE 사례는 커뮤니티 데모 1건(Cipherbid)이 가장 근접** — 단, 입찰~개찰 단계만 다루고 조달 라이프사이클이 없다.
- **조달 전체 라이프사이클(보증금 → 개찰 → 계약 → 인도·검수 → 정산/몰수) 온체인 통합 + 제안서 기밀 + 위협모델 분석까지 묶은 사례는 미발견** → 본 프로젝트의 주 차별점.
- 학술 최근접은 MPC 기반 조달(CBT 2020)과 FHE+오라클 경매(JBFT 2024). 각각 "전원 온라인 상호작용"과 "단일 오라클 신뢰"라는 구조적 약점이 있어, fhEVM(위원회+attestation) 채택 정당화에 오히려 활용 가능.

## 사례 지도

### A. Zama 생태계 (fhEVM) — 직접 선례

| 사례 | 성격 | 우리와의 차이 |
|---|---|---|
| [BlindAuction.sol 공식 예제](https://github.com/zama-ai/fhevm/blob/main/examples/BlindAuction.sol) | 정방향 최고가 경매, 암호문 최고가·winning ticket 추적, 기밀 ERC20 결제 | 정방향, 데모 성격, 조달 라이프사이클 없음 |
| [Zama Public Auction](https://docs.zama.org/auction/how-it-works) (2026-01) | 봉인입찰 더치 경매 토큰 세일. 11,000+ 입찰자, 개별 입찰 규모 비공개로 봇 스나이핑·프론트러닝 방지 — **프로덕션 규모 실증** | 토큰 판매(정방향), 실물 인도 없음 |
| [Cipherbid](https://community.zama.org/t/introducing-cipherbid-sealed-bid-auctions-on-zama-fhe/4497) (Builder Track S3) | **가장 근접.** 봉인입찰, 패자 입찰 영구 암호화, 낙찰만 복호화, Sepolia 배포 데모 | 보증금·에스크로·인도·검수·정산 없음. ⚠ 역경매(조달) 방향인지는 포럼 원문 1차 확인 후 논문 인용할 것 |
| [steveraka/SealedAuction](https://github.com/steveraka/SealedAuction) | NFT 봉인 경매 (fhEVM v0.9) | 정방향 NFT, 조달 무관 |

### B. 학술 — 봉인입찰/조달 프로토콜

| 논문 | 기법 | 우리와의 차이 |
|---|---|---|
| [Blockchain Based Full Privacy Preserving Public Procurement](https://link.springer.com/chapter/10.1007/978-3-030-59638-5_1) (ESORICS CBT 2020 워크숍) | **조달 도메인 직접 선행.** MPC bidder-resolved(입찰자들이 공동 계산), 제3자 제거, 완전 입찰 기밀, malicious 입찰자 대응 | 입찰자 전원 온라인·상호작용 필요 — [collaborative-zkp-note.md](collaborative-zkp-note.md)의 기각 경로 2와 동일한 구조적 약점. 인도·검수·정산 없음 |
| [Towards trustworthy and privacy-preserving decentralized auctions](https://link.springer.com/article/10.1007/s42786-024-00051-0) (J. Banking & Financial Technology, 2024) | FHE + 계산 오라클 + RSA/AES 하이브리드, 오라클-입찰자 담합 방지 고려, 프로토타입 구현 | fhEVM 이전 세대 구조(별도 오라클 신뢰). 조달 아님 |
| 기타 계열 | [SBRAC](https://www.sciencedirect.com/science/article/abs/pii/S2214212621002635)(ZK+커밋), [timed-commitment 경매 아웃소싱](https://arxiv.org/pdf/2410.10607)(2024), [TEE/confidential-compute 크로스체인](https://arxiv.org/html/2510.19491v1)(2025, SUAVE), [SEAL](https://eprint.iacr.org/2019/1332)(경매인 無·전원 온라인), [Trustee](https://arxiv.org/abs/1905.06280)(TEE) | commit-reveal→ZK→MPC→TEE 계보. 각자 잠수/신뢰점/온라인성 약점 — ADR-001 기각 사유와 대응 |
| [SoK: FHE in smart contracts](https://eprint.iacr.org/2025/527.pdf) (2025) | FHE 스마트컨트랙트 서베이 | 관련연구 프레이밍용으로 정독 권장 |

### C. 국내 조달 맥락

- 나라장터 차세대 재구축('21–'24)이 AI·블록체인 등(ABCD+M) 기반 언급, 자체 전자조달 28개 단계 통합('24–'25) — [조달청 업무계획](https://www.pps.go.kr/kor/content.do?key=00647). **입찰가를 암호문 상태로 개찰하거나 패자 가격을 영구 비공개하는 개념은 미발견.**
- 한계: 미국 중심 웹 검색이라 국내 문헌 커버리지 낮음 — 논문 작성 시 RISS/KCI에서 "전자조달 블록체인", "봉인입찰 암호화" 별도 조사 권장.

## 차별점 정리 (novelty 후보)

1. 최저가 역경매를 fhEVM로 — 데모 선례 존재 가능성(Cipherbid) → **단독 신규성 약함**
2. 패자 영구 비공개 + 낙찰자·낙찰가 2값만 복호화 — Zama 계열 공통 패턴 → **단독 신규성 없음**
3. **조달 라이프사이클 온체인 통합** — 고정 보증금(입찰가 힌트 차단 근거 포함), 제안서 AES+IPFS 기밀, 2-of-3 검수, 정산/몰수, 유찰·재공고 경로 → **미발견 조합, 주 차별점**
4. 위협모델 정밀화 — 전원 무효 유찰의 구조적 누출, 입력 검증 신뢰 앵커(코프로세서 위원회), finalize HCU 스케일 한계 → **부 차별점**

논문 관련연구 배치 제안: ① 암호 프리미티브별 봉인입찰 계보(commit-reveal → ZK → MPC → TEE → FHE, 각 계보의 실패 모드), ② 조달 도메인 적용(CBT 2020 → 본 연구), 2축 구성.

## 후속 조사 항목

- [ ] Cipherbid 포럼 원문·컨트랙트 정독 (역경매 여부, 공개 범위 확정)
- [ ] SoK eprint 2025/527 정독
- [ ] Inco/Fhenix 등 타 FHE 체인의 경매 예제 유무
- [ ] RISS/KCI 국내 선행 연구
