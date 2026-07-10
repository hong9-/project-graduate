# FHE 봉인입찰 조달 시스템 (fhe-sealed-procurement)

Zama fhEVM 기반 봉인입찰 조달 시스템 — 졸업프로젝트.

입찰가는 FHE 암호문으로 제출되어 개찰까지(패자는 영원히) 비공개이며, 공개되는 것은 낙찰자·낙찰가 2개 값뿐이다(KMS 임계값 복호화, 온체인 서명 검증). 낙찰 후 실물 인도 → 검수(2-of-3) → 정산까지 온체인 에스크로로 처리한다.

## 문서

설계 문서는 [docs/](docs/) 참조 — 시작점: [docs/spec.md](docs/spec.md) (확정 스펙), [docs/architecture.md](docs/architecture.md) (아키텍처), [docs/status.md](docs/status.md) (진행 상황). AI 에이전트 작업 기준은 [AGENTS.md](AGENTS.md).

## 개발

Hardhat + [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) 기반 (`@fhevm/solidity` ^0.11.1).

```bash
npm install
npm run compile     # 컴파일 + TypeChain
npm test            # 로컬 목 테스트
npm run lint
```

Sepolia 테스트: `npx hardhat vars set MNEMONIC` / `INFURA_API_KEY` 설정 후 `npm run test:sepolia`.

## 알려진 한계

[docs/threat-model.md](docs/threat-model.md) 참조 — 참여 사실·참여자 수 공개, 전원 무효 유찰 시 정보 누출, KMS/relayer 가용성 의존 등.
