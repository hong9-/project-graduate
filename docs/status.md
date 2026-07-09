# 진행 상황

최종 갱신: 2026-07-09

## 현재 단계

**설계 확정 완료, 구현 착수 전.** Claude.ai 대화에서 아키텍처·핵심 결정을 확정하고 문서 체계를 구축한 상태. 코드 스캐폴딩은 아직 없음.

## 완료된 것

- [x] 설계 리서치 (범용 경매 → 조달형 봉인입찰로 범위 확정) — [research/](research/)
- [x] 핵심 설계 결정 6건 확정 — [decisions/](decisions/)
- [x] AI 문서 체계 구축 (AGENTS.md + docs/)
- [x] docs/research 리뷰 지적 반영 (2026-07-09) — 아카이브 배너·경로 수정, threat-model에 전원 무효 유찰 누출 명시, open-questions #7(HCU 한도) 신설, ADR-002에 nullifier 기각 사유 보강. 베이스라인 커밋: `a110ea4`

## 다음 작업 (순서대로)

1. **fhEVM 환경 검증** — 최신 버전·import 경로·타입명(euint64, eaddress, externalEuint64), `FHE.select`의 eaddress 지원 여부, 복호화 요청/콜백(Gateway/Oracle) 최신 패턴, tx당 HCU 한도 수치와 연산별 비용([open-questions.md](open-questions.md) #7), 제출 시 저장하는 price/valid 핸들의 `FHE.allowThis` 필요 여부(스켈레톤은 finalize에서만 호출)를 공식 문서·GitHub에서 확인. 결과로 architecture.md 갱신
   - https://docs.zama.org / https://github.com/zama-ai/fhevm
2. Hardhat + fhEVM 공식 템플릿으로 스캐폴딩 → AGENTS.md 명령어 섹션 기록
3. `SealedProcurement.sol` 1·2단계(입찰·개찰) 구현 + 로컬/목 테스트
4. KMS 복호화 콜백 + pull 환불 구현
5. 3단계 이행 에스크로 (2-of-3 검수, ADR-005)
6. 클라이언트 유틸: relayer SDK 입찰가 암호화 + inputProof, PDF AES 암호화 → IPFS 업로드
7. Sepolia 배포 + E2E 시나리오 (입찰 3~5건, 무효 입찰 포함, spec.md §5 엣지 케이스 전부)

## 블로커 / 메모

- 없음. 단, 작업 3 진행 중 [open-questions.md](open-questions.md) #2(floorPrice), #5(마감 경계), #7(HCU 대응)이 필요해지면 사용자 확인 필요.
