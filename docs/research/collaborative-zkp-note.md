# 연구 노트 — "회로는 발주자가, witness는 입찰자가 부분부분" 공동 ZKP 방식 검토 (기각)

작성일: 2026-07-09
상태: 검토 완료 (설계 변경 없음 — ADR-001 기각 매트릭스를 닫는 배경 자료)
질문: 발주자(또는 어느 한쪽)가 ZKP 회로를 만들어 두고, 입찰자들이 각자 자기 입찰가를 부분 witness로 넣어 하나의 결과 증명(`winner = argmin(b₁..bₙ)`)을 만드는 방식이 가능한가?

## 결론

이론적으로 가능하다 — **collaborative zk-SNARK**라는 실존 연구 분야다. 그러나 봉인입찰 조달의 3속성(비동기 제출·이탈 내성·상호 적대 참가자)과 정면충돌하여 **본 프로젝트에는 부적합**. 모든 실용형 변형이 결국 현 설계(입력 ZKPoK + FHE 계산 + KMS 임계값 복호화)와 동형의 신뢰 모델로 수렴한다.

## 질문의 분해

1. **회로를 누가 만드는가 — 문제가 아니다.** 회로·CRS는 공개 산출물이라 작성 주체는 보안과 무관하다. "정해진 statement에 입찰자가 각자 증명을 붙이는" 구조는 이미 시스템에 있다(플랫폼 입력 ZKPoK). 각자 **자기** 입찰가에 대한 증명은 지금도 부분부분 만들어진다.
2. **witness가 흩어져 있는 것이 진짜 문제다.** 교차-입찰 statement의 witness(전체 입찰가)는 어느 한 주체도 갖고 있지 않으며, 가져서도 안 된다(그게 요구사항이다).

## 성립 경로 3가지와 기각 사유

| 경로 | 내용 | 기각 사유 |
|---|---|---|
| 단일 prover에 witness 집결 | 누군가 전체 입찰가를 보고 증명 생성 | 패턴 B(경매인 복호화 + SNARK)와 동일 — 단일 신뢰점, [ADR-001](../decisions/001-bid-privacy-pattern-c-fhe.md)에서 기각됨 |
| 입찰자 간 MPC 공동 증명 (collaborative zk-SNARK) | Ozdemir–Boneh(USENIX Sec '22)이 개척, HyperPlonk 기반 확장(USENIX Sec '25)으로 성능은 실용권 진입 | ① 전원 동시 온라인 + 다회 상호작용 필요 — 봉인입찰의 비동기 제출 파괴, 중도 이탈 시 개찰 불가(commit-reveal 기각 사유였던 잠수 문제가 악화 재등장). ② 프라이버시가 "입찰자 다수 정직" 가정에 의존 — 입찰자는 상호 적대자이며 담합이야말로 차단 대상 위협. 담합 시 타인 입찰가 노출. malicious 세팅의 어려움은 eprint 2025/1026이 별도 지적 |
| 위원회 위임 (proof delegation, 입찰자는 share만 제출) | 입찰자 liveness 문제 해소 | "임계값 위원회 비담합" 신뢰로 회귀 — KMS 임계값 복호화와 동형의 모델. Zama 스택이 이를 프로덕션급(스테이킹 위원회 + 서명 attestation)으로 이미 제공하므로 자체 구축의 실익 없음 |

보조 논증 — "부분부분"을 재귀/folding(IVC)으로 읽어도 마찬가지: folding step의 누적 상태(running minimum)가 비밀값이라 step 수행자가 부분 순서 정보를 얻는다. 이를 감추려면 다시 MPC/FHE 안으로 들어가야 하므로 문제의 재배치일 뿐이다.

## 설계 매트릭스 최종 상태

- 단일 prover — 기각 (패턴 B, ADR-001)
- 입찰자 MPC 공동 증명 — 기각 (본 노트: liveness·담합)
- 위원회 MPC 위임 — 채택안과 동형 (KMS 임계값 모델)
- FHE 내부에서 SNARK prover 실행 — 기각 (비용, ADR-001 / [fhe_auction_zkp_handoff.md](fhe_auction_zkp_handoff.md) §8)

→ 남는 칸 없음. 현 설계가 이 매트릭스의 유일한 실용해.

## 논문 활용

관련 연구 섹션에서 SEAL(경매인 없는 봉인입찰, 전원 온라인 상호작용 한계) · Trustee(TEE 기반) · collaborative zk-SNARK 계열과 비교하면 FHE 선택의 정당화가 강화된다.

## 출처

- Ozdemir, Boneh — Experimenting with Collaborative zk-SNARKs (USENIX Security 2022): https://eprint.iacr.org/2021/1530
- Scalable Collaborative zk-SNARK / Fully Distributed Proof Delegation (USENIX Security 2025): https://eprint.iacr.org/2024/940
- Malicious Security in Collaborative zk-SNARKs: More than Meets the Eye (2025): https://eprint.iacr.org/2025/1026
- SEAL: Sealed-Bid Auction without Auctioneers: https://eprint.iacr.org/2019/1332
- Trustee: Full Privacy Preserving Vickrey Auction on top of Ethereum: https://arxiv.org/abs/1905.06280
