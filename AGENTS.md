# AGENTS.md — AI 에이전트 작업 기준

## 프로젝트 한 줄 요약

Zama fhEVM 기반 **봉인입찰 조달 시스템** (졸업프로젝트). 입찰가는 FHE 암호문으로 제출되어 개찰까지(패자는 영원히) 비공개이며, 낙찰자·낙찰가 2개 값만 KMS 임계값 복호화로 공개된다. 실물 인도 → 검수 → 정산까지 온체인 에스크로로 처리한다.

## 문서 지도

| 문서 | 내용 | 신뢰 수준 |
|---|---|---|
| [docs/spec.md](docs/spec.md) | 목표/비목표, 공개·비공개 경계, 확정 프로토콜 규칙, 필수 테스트 케이스 | **확정** |
| [docs/architecture.md](docs/architecture.md) | 전체 플로우, 컴포넌트, 컨트랙트 구조 | **확정된 골격** |
| [docs/data-model.md](docs/data-model.md) | ZKP 입력 구조, storage, 트랜잭션 페이로드, 이벤트, 오프체인 포맷 | **구현 기준안** (⚠ 표시 API명은 작업 1 검증 대상) |
| [docs/threat-model.md](docs/threat-model.md) | 알려진 한계·리스크, 구현 시 체크리스트 | **확정** |
| [docs/decisions/](docs/decisions/) | ADR — 확정된 설계 결정과 기각 사유 | **확정** |
| [docs/open-questions.md](docs/open-questions.md) | 미결 사항과 후보안 | **미결** |
| [docs/status.md](docs/status.md) | 현재 진행 단계, 다음 작업 | 수시 갱신 |
| [docs/thesis-notes.md](docs/thesis-notes.md) | 논문 대비 자료 수집 — 기여 주장, 기존 사례 비교표, 측정 체크리스트. 구현 중 논문감 데이터가 나오면 여기에 기록 | 수시 갱신 |
| [docs/research/](docs/research/) | 원본 사고실험·리서치 문서 (아카이브) | 참고용 |

## 반드시 지킬 규칙

1. **open-questions.md에 있는 항목은 임의로 확정하지 마라.** 구현 중 해당 결정이 필요해지면 작업을 멈추고 사용자에게 물어라.
2. **docs/research/ 문서는 배경 지식이지 스펙이 아니다.** 특히 `research/fhe_auction_zkp_handoff.md`(범용 NFT 경매 리서치)의 `deposit >= bid` 제약, nullifier 커스텀 회로, secondBid 기본 추적은 **채택되지 않았다**. 확정 문서와 충돌하면 항상 spec/architecture/decisions가 우선한다.
3. **fhEVM API를 기억에 의존해 쓰지 마라.** 컨트랙트 스켈레톤은 대화 시점 지식 기반이라 import 경로·타입명·복호화 콜백 패턴이 실제와 다를 수 있다. 코드 작성 전 공식 문서(https://docs.zama.org, https://github.com/zama-ai/fhevm)로 검증한다.
4. **설계 결정을 변경하면 ADR을 남겨라.** `docs/decisions/000-template.md` 형식으로 기록하고, 기존 ADR과 충돌하면 기존 문서에 Superseded 표시를 한다.
5. **세션 종료 시 status.md를 갱신하라.** 이 프로젝트는 Claude와 Codex를 혼용하므로, 다음 세션(어느 도구든)이 status.md만 읽고 이어서 작업할 수 있어야 한다.
6. 배포는 **Sepolia 테스트넷 우선**. 메인넷 배포는 절대 임의로 하지 않는다.

## 명령어

Hardhat + fhevm-hardhat-template 기반 (2026-07-09 스캐폴딩, @fhevm/solidity ^0.11.1 · @fhevm/hardhat-plugin ^0.4.2).

```bash
npm run compile          # Solidity 컴파일 + TypeChain 타입 생성
npm test                 # 로컬 목 테스트 (인메모리 hardhat, 실제 암호화 없음)
npm run test:sepolia     # Sepolia 실제 FHE 스택 테스트 (MNEMONIC·INFURA_API_KEY hardhat vars 필요)
npm run lint             # solhint + eslint + prettier 검사
npm run coverage         # 커버리지
npm run deploy:sepolia   # Sepolia 배포 (hardhat-deploy)
npx hardhat node         # 로컬 노드 (목 모드, 상태 유지)
```

- Sepolia 자격증명은 `npx hardhat vars set MNEMONIC` / `INFURA_API_KEY` (커밋되지 않음). IPFS 핀닝은 `PINATA_JWT` 환경변수 (없으면 dev 플레이스홀더 CID)
- 목 테스트에서 HCU 측정: `hre.fhevm.computeTransactionHCU(txReceipt)`
- `npm run deploy:sepolia`(deploy/deploy.ts)는 데모 공고 1건을 hardhat-deploy로 배포(BUDGET_GWEI 등 env로 조정). 평소 공고는 `procurement:notice` 사용

### 라이프사이클 CLI (tasks/procurement.ts — localhost 목/Sepolia 공용)

```bash
npx hardhat node   # 별도 터미널 (로컬 목)
npx hardhat --network localhost procurement:notice --budget 10000        # 공고 (대금 전액 예치)
npx hardhat --network localhost procurement:bid --contract 0x.. --price 800 --proposal ./p.pdf --signer 2
npx hardhat --network localhost procurement:finalize --contract 0x..    # 암호문 개찰
npx hardhat --network localhost procurement:reveal   --contract 0x..    # publicDecrypt + 검증 제출
npx hardhat --network localhost procurement:bond     --contract 0x.. --signer 2  # 낙찰자 이행보증금
npx hardhat --network localhost procurement:inspect  --contract 0x.. --approve true --signer 0
npx hardhat --network localhost procurement:settle   --contract 0x..
npx hardhat --network localhost procurement:withdraw --contract 0x.. --signer 3
npx hardhat --network localhost procurement:status   --contract 0x..
# 실패 경로: procurement:abort(공개 타임아웃) / procurement:forfeit(미이행 몰수)
```

### 웹 대시보드 (tasks/dashboard.ts + webapp/ React 앱, web/dashboard.html은 legacy)

```bash
cd webapp && npm install && npm run build   # 최초 1회 (React 빌드 → webapp/dist)
npx hardhat --network localhost dashboard   # http://127.0.0.1:8787 (목 — 시간 이동 버튼 지원)
SEPOLIA_RPC_URL=... npx hardhat --network sepolia dashboard
```

- `/` = React 앱(webapp/dist, Vite + React 19 + Tailwind v4 + shadcn 스타일, 다크/라이트 토글). `/legacy` = 기존 단일 HTML 콘솔(React 검증 완료까지 유지). dist가 없으면 `/`도 legacy로 폴백
- **발주자 페이지** `/buyer`: 공고 생성(예산·최저가·기간·보증금·요율 + **입찰자 슬롯 수 1~18 설정**), 기존 공고 연결, 라이프사이클 관리(개찰/공개/검수 2-of-3/정산/실패 경로, mock 시간 이동)
- **입찰자 페이지** `/bidder/<컨트랙트주소>`: 공고 ID로 접속, 제안서 드래그앤드랍 업로드, 입찰가 천 단위 콤마 자동 입력, 제출 후 CID·해시·AES 키 표시(localStorage 보관)
- 프론트 개발은 `cd webapp && npm run dev`(Vite dev 서버, /api를 8787로 프록시). 타입체크 `npm run typecheck` — 루트 eslint/prettier에서 webapp은 제외
- 서버가 hardhat 계정으로 서명하는 데모 콘솔(JSON API는 세션당 공고 1건)이므로 127.0.0.1 바인딩 고정(외부 공개 금지). bid API는 `slot`(1-based)·`fileBase64` 수용, legacy 페이지의 `signer` 파라미터도 호환

가격·예산은 **gwei 단위**(ADR-019). 제안서는 AES-256-GCM 암호화 후 IPFS 업로드되고 키는 출력됨(낙찰 시 발주자에게 오프체인 전달, ADR-016). 클라이언트 순수 모듈은 [client/](client/) (proposal.ts / ipfs.ts / reveal.ts).

## 컨벤션

- 문서는 한국어, 코드·주석·커밋 메시지는 영어.
- Solidity ^0.8.24, 환불은 pull 패턴(pendingReturns + withdraw) 고정.
