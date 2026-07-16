# 개찰 이후까지 비밀이 유지되는 온체인 조달: fhEVM 기반 봉인입찰 조달 시스템의 설계와 구현

> **상태: 초안 v0.1 (2026-07-15)** — 확정 문서(spec·architecture·threat-model·ADR 19건)와 Sepolia 실측(2026-07-14)을 기반으로 작성.
> ⚠ 표시 문헌은 초록·2차 자료 기반이므로 **인용 전 원문 검증 필수** (thesis-notes §7 체크리스트).
> 저자·소속·지도교수는 플레이스홀더.

---

**[학위논문 표제부 플레이스홀더]**
저자: ___ / 소속: ___대학교 ___학과 / 지도교수: ___ / 제출: 2026년 __월

---

## 국문 초록

공공·민간 조달의 봉인입찰(sealed-bid tendering)은 입찰가 기밀성이 공정성의 전제이지만, 기존 전자조달 시스템은 개찰 기관에 대한 신뢰에 의존하며, 블록체인 기반 대안의 관행인 commit-reveal 방식은 패자의 입찰가가 공개 단계에서 노출되고 불리한 입찰자가 공개를 거부하는 잠수(abandonment) 문제를 갖는다. 완전동형암호(FHE)를 이용한 봉인입찰은 프로덕션 규모로 실증되었으나, 기존 사례는 모두 개찰(낙찰자 결정)에서 프로토콜이 끝난다. 그러나 조달은 개찰이 끝이 아니라 계약 이행까지가 프로토콜이다.

본 논문은 fhEVM(Zama) 위에서 입찰가를 암호문 상태로 제출·집계하고, 낙찰자와 낙찰가 단 2개 값만 임계값 복호화로 공개하며, 이후 이행보증금 예치 → 제안서 복호화 키 전달 → 실물 인도·검수(2-of-3) → 대금 정산/보증금 몰수/유찰·환불까지를 단일 컨트랙트의 신뢰 모델 안에서 처리하는 봉인입찰 조달 시스템을 설계·구현한다. 패자의 입찰가는 영원히 공개되지 않으며, 예산 초과·하한 미달 입찰은 무효 여부 자체도 비공개인 채 개찰에서 배제된다. 설계 과정에서 셀프 릴레잉 공개 플로우의 타임아웃 앵커 오류(finalize 지연 그리핑)와 이행보증금 페널티 역전이라는 두 가지 공격을 발견하고 해소하였으며, "전원 무효 유찰 시 전원의 예산 초과 사실이 드러난다"는 구조적 누출을 유일한 예외 정리로 명시한다.

Sepolia 테스트넷의 실제 FHE 스택(코프로세서·relayer·13노드 임계값 KMS)에서 전 라이프사이클을 실증하였다. 정상 경로는 14개 트랜잭션, 총 5,080,644 gas(약 0.0057 ETH)로 완주되었고, 개찰 확정에서 KMS 복호화 증명 수신까지 5.6초, 클라이언트의 암호화·영지식 증명 생성은 입력당 9.2~9.6초였다. 무효 입찰이 유효 입찰과 동일한 가스(400,165)로 수리됨을 실측하여 가스 사이드채널 부재를 확인하였고, 전원 무효 유찰 경로에서도 무효 입찰가가 공개되지 않음을 검증하였다. 목 환경 테스트 42건(구문 커버리지 100%)과 함께, 개찰 루프의 HCU 순차 깊이 한도(트랜잭션당 22건)를 실측하고 입찰 수 상한(MAX_BIDS=20)으로 대응하였다.

**주요어**: 봉인입찰, 조달, 완전동형암호, fhEVM, 블록체인, 스마트 컨트랙트, 임계값 복호화, 에스크로

## Abstract

Sealed-bid tendering presumes bid confidentiality as a prerequisite for fairness, yet conventional e-procurement relies on trusting the tender authority, and the customary blockchain alternative — commit-reveal — exposes losing bids at the reveal phase and suffers from abandonment by bidders unwilling to open losing commitments. Fully homomorphic encryption (FHE) has made sealed bidding practical at production scale, but every prior deployment ends at bid opening. Procurement, however, does not end at opening: the protocol extends to contract fulfillment.

This thesis designs and implements a sealed-bid procurement system on fhEVM (Zama) in which bids are submitted and tallied as ciphertexts, only two values — the winner and the winning price — are ever disclosed via threshold decryption, and the subsequent lifecycle (performance-bond escrow, off-chain proposal-key handover, delivery and 2-of-3 inspection, settlement/forfeiture/failed-tender refunds) is enforced within the trust model of a single contract. Losing bids remain encrypted forever; over-budget or below-floor bids are excluded from the tally without even their invalidity being revealed. During design review we identified and fixed two attacks — a griefing vector caused by anchoring the reveal timeout to the bid deadline rather than to finalization, and a penalty inversion in performance bonding — and we state the one structural leak (an all-invalid failed tender reveals that every bid exceeded the budget) as an explicit exception lemma.

We demonstrate the full lifecycle on Sepolia against the production FHE stack (coprocessors, relayer, 13-node threshold KMS). The happy path completes in 14 transactions and 5,080,644 gas (~0.0057 ETH); KMS decryption proofs arrive 5.6 s after finalization; client-side encryption with zero-knowledge proof-of-knowledge generation takes 9.2–9.6 s per input. Invalid bids consume exactly the same gas as valid ones (400,165), confirming the absence of a gas side channel, and the failed-tender path discloses no bid values. A mock-mode suite of 42 tests (100 % statement coverage) accompanies measured HCU sequential-depth limits of the tally loop (22 bids per transaction), addressed by a MAX_BIDS = 20 cap.

**Keywords**: sealed-bid auction, procurement, fully homomorphic encryption, fhEVM, blockchain, smart contract, threshold decryption, escrow

---

## 목차

1. [서론](#1-서론)
2. [배경](#2-배경)
3. [관련 연구](#3-관련-연구)
4. [시스템 모델 및 위협 모델](#4-시스템-모델-및-위협-모델)
5. [프로토콜 설계](#5-프로토콜-설계)
6. [보안 분석](#6-보안-분석)
7. [구현 및 평가](#7-구현-및-평가)
8. [한계 및 향후 연구](#8-한계-및-향후-연구)
9. [결론](#9-결론)
- [참고문헌](#참고문헌)
- [부록 A. 재현 정보](#부록-a-재현-정보)

---

## 1. 서론

### 1.1 문제 제기

조달(procurement)은 발주자가 예산 상한을 공고하고 다수의 공급자가 가격을 봉인 제출하여 최저가(또는 최적가) 입찰자가 낙찰되는, 경제적으로 가장 오래되고 규모가 큰 경매 형식 중 하나다. 봉인입찰의 공정성은 두 가지 기밀성에 의존한다. 첫째, **개찰 전 기밀성**: 마감 전에 타인의 입찰가를 알 수 있다면 근소한 차이로 이기는 저격(sniping)과 담합이 가능해진다. 둘째, **패자의 영구 기밀성**: 개찰 후에도 패자의 입찰가가 공개되면 반복 입찰에서 각 공급자의 원가 구조와 입찰 전략이 노출되어 장기적 담합(가격 신호 교환)의 재료가 된다.

전통적 전자조달 시스템은 이 기밀성을 **개찰 기관에 대한 신뢰**로 달성한다. 기관이 정직하고 침해되지 않는다는 가정이 무너지면 — 내부자 유출, 서버 침해, 기관과 특정 입찰자의 유착 — 봉인은 무력화되며, 이를 시스템 바깥에서 검증할 방법이 없다.

블록체인은 실행의 투명성과 검증 가능성을 제공하지만, 모든 상태가 공개되는 원장 위에서 "비밀 입찰"을 구현하는 것은 그 자체로 모순적 요구다. 관행적 해법인 commit-reveal(해시 커밋 후 공개)은 세 가지 구조적 결함을 갖는다: ① 공개 단계에서 **모든** 입찰가가 드러난다(패자 포함), ② 자신이 진 것을 안 입찰자가 공개를 거부하는 **잠수**가 가능하며 보증금 몰수는 불완전한 억지책이다, ③ 공개 트랜잭션이 멤풀에 노출되는 동안 프론트러닝이 가능하다.

### 1.2 접근과 남은 문제

완전동형암호(FHE)는 이 모순을 구조적으로 해소한다. 입찰가를 암호문으로 제출하고, 개찰(최저가 탐색)을 **복호화 없이 암호문 상태로** 수행하며, 최종 결과만 선택적으로 복호화하면 패자의 입찰가는 처음부터 끝까지 평문으로 존재하지 않는다. EVM 호환 FHE 실행 환경인 fhEVM(Zama)이 2025년 말 메인넷에 가동되었고, 봉인입찰 토큰 세일이 11,000명 이상의 입찰자 규모로 운영되어 이 접근의 실용성은 이미 실증되었다 [7].

그러나 기존의 모든 FHE 봉인입찰 사례 — 공식 예제 BlindAuction [6], 프로덕션 토큰 세일 [7], 커뮤니티 데모 Cipherbid [8]⚠ — 는 **개찰에서 프로토콜이 끝난다**. 조달은 다르다. 낙찰자가 결정된 뒤에도 ① 낙찰자가 계약을 이행하도록 담보하는 이행보증금, ② 패자에게는 영원히 비공개여야 하는 기술 제안서의 조건부 전달, ③ 실물 인도에 대한 검수와 분쟁 처리, ④ 검수 결과에 따른 대금 정산 또는 보증금 몰수, ⑤ 유찰 시 전원 환불과 재공고가 남아 있다. 이 구간을 오프체인 계약으로 처리하면 "검증 가능한 조달"이라는 목표의 절반을 포기하는 것이다.

### 1.3 기여

본 논문의 기여는 다음과 같다.

- **C1. 조달 라이프사이클의 온체인 통합** (주 기여): 봉인입찰 개찰 이후 구간 — 이행보증금 전환·예치, 제안서 키 전달 관례, 인도·검수(2-of-3), 정산/몰수/유찰·환불 — 을 개찰과 동일한 컨트랙트·동일한 신뢰 모델 안에서 처리하는 최초의 FHE 봉인입찰 조달 설계. 모든 종결 경로에서 에스크로 잔액이 0으로 청산됨을 보인다.
- **C2. 조달 특화 설계 결정의 체계화**: 예치액이 입찰가의 힌트가 되는 것을 차단하는 고정 보증금, 무효 여부 자체도 비공개인 허수 입찰 필터(`FHE.le` 유효 플래그), strict 비교(`FHE.lt`)로 동률 규칙이 자연 성립하는 개찰 루프, 패자 제안서의 영구 비공개(AES-256-GCM + IPFS + 조건부 키 전달) 등 19건의 설계 결정(ADR)과 그 기각 대안을 기록하였다.
- **C3. 위협 모델의 정밀화**: 입력 유효성의 실제 신뢰 앵커가 영지식 증명 자체가 아니라 그것을 오프체인 검증하는 코프로세서 위원회임을 명시하고, "전원 무효 유찰"의 구조적 누출을 유일한 예외 정리로 서술하며, 개찰 루프의 HCU 순차 깊이 한도를 실측(트랜잭션당 22건)하여 입찰 수 상한으로 대응하였다.
- **C4. 설계 공간 기각 매트릭스**: 단일 증명자 ZK, 입찰자 간 MPC/공동 SNARK, 위원회 위임 복호화, TEE의 각 조합이 조달 요구(비상호작용성·패자 기밀·검증 가능 공개)를 만족하지 못함을 논증하고, FHE 위원회 모델이 현재 유일한 실용해임을 보인다.
- **C5. Sepolia 실증과 측정**: 실제 FHE 스택에서 정상 경로(무효 입찰 혼합)와 유찰 경로를 완주하고, 단계별 가스·KMS 복호화 지연·클라이언트 증명 생성 시간·가스 사이드채널 부재를 실측하였다.

### 1.4 논문 구성

2장에서 FHE와 fhEVM의 실행 모델을, 3장에서 관련 연구를 두 축(기법 계보, 도메인)으로 정리한다. 4장에서 시스템·위협 모델을, 5장에서 프로토콜 설계를, 6장에서 보안 분석을 서술한다. 7장에서 구현과 Sepolia 실증 결과를 제시하고, 8장에서 한계와 향후 연구를 논한 뒤 9장에서 결론을 맺는다.

---

## 2. 배경

### 2.1 봉인입찰 조달

조달형 봉인입찰은 정방향(최고가) 경매의 쌍대다: 발주자가 예산 상한 `maxBudget`을 공고하고, 공급자들이 가격을 봉인 제출하며, 유효 입찰(예산 이하, 덤핑 하한 이상) 중 **최저가**가 낙찰된다. 범용 경매와 구별되는 조달 고유 요구는 다음과 같다: ① 허수 입찰(예산 초과) 필터링 — 단, 어느 입찰이 걸러졌는지도 비공개여야 함, ② 덤핑 방지 하한가(선택), ③ 가격 외 요소인 기술 제안서의 기밀 제출과 낙찰자에 한한 조건부 공개, ④ 낙찰 후 이행 담보와 검수·정산.

### 2.2 완전동형암호와 TFHE

완전동형암호(FHE)는 암호문 상태에서 임의의 연산을 수행할 수 있는 암호 체계다. 본 시스템이 사용하는 TFHE는 부울/정수 연산에 특화된 격자 기반 FHE로, 암호문 간 비교(`lt`, `le`)와 조건 선택(`select`)을 지원한다 [2]. 이 두 연산이 봉인입찰 개찰의 전부다: 암호문 상태의 running minimum 탐색은 비교와 선택의 반복이며, **연산 수행자는 피연산자도 결과도 알 수 없다.**

### 2.3 fhEVM 실행 모델: 심볼릭 온체인, 실연산 오프체인

fhEVM [3]은 FHE 연산을 EVM 스마트 컨트랙트에서 사용할 수 있게 하는 실행 환경으로, 핵심은 **온체인과 오프체인의 분리**다:

- **온체인(L1)**: 컨트랙트는 암호문 자체가 아니라 32바이트 **핸들**(암호문 포인터)을 저장하고, FHE 연산은 심볼릭하게 기록만 된다. 온체인 가스는 일반 EVM 연산 수준이다.
- **코프로세서 위원회(오프체인)**: 기록된 연산을 실제 TFHE로 수행하고 결과 암호문을 보관한다. 연산량은 가스와 별도로 HCU(Homomorphic Complexity Unit)로 계량되며, 트랜잭션당 글로벌 한도(20M)와 **순차 깊이 한도(5M)** 가 있다 — 후자가 개찰 루프의 지배 제약이다(7.2절).
- **ACL 컨트랙트(온체인)**: 어떤 핸들을 누가 연산에 쓸 수 있고(`allowThis`/`allow`) 누가 복호화할 수 있는지(`makePubliclyDecryptable`)를 기록한다. 복호화 가능 집합이 코드로 고정되므로, 공개/비공개 경계는 애플리케이션의 정책이 아니라 프로토콜 수준에서 강제된다.
- **KMS(오프체인)**: 복호화 키는 통째로 존재하지 않고 13개 노드에 조각으로 분산된다. 공개 복호화는 임계값 MPC로 수행되며, 결과에는 노드들의 EIP-712 서명이 붙는다. 온체인 검증 컨트랙트(KMSVerifier)는 등록 서명자 13명 중 **7명 이상**의 서명을 요구한다(Sepolia 실측, 4.2절).
- **Relayer/Gateway(오프체인)**: 클라이언트의 입력 증명 접수와 공개 복호화 요청을 중계한다.

v0.9부터 복호화 결과를 온체인에 밀어넣는 오라클 콜백이 제거되고 **셀프 릴레잉** 모델로 바뀌었다: 누구나 오프체인에서 복호화 결과와 증명(서명 묶음)을 받아 온체인에 제출할 수 있고, 컨트랙트는 `FHE.checkSignatures`로 서명만 검증한다. 권한이 아니라 증명이 정당성을 보증하므로 제출자를 신뢰할 필요가 없다. 이 전환은 상태 머신 설계에 직접적 영향을 준다(5.5절).

### 2.4 입력 검증: ZKPoK-attestation 2단계

암호문 입력의 유효성(쓰레기 암호문·타인 암호문 재사용 방지)은 2단계로 검증된다:

1. **클라이언트**: TFHE compact PKE 암호문에 대한 **평문 지식 증명(ZKPoK)** [4]을 생성한다. 증명은 (컨트랙트 주소, 사용자 주소, ACL 주소, 체인 ID)를 메타데이터로 바인딩하여 생성되므로 다른 컨트랙트·다른 사용자로의 재사용이 불가능하다.
2. **코프로세서(오프체인)**: ZKPoK를 검증하고 핸들을 도출한 뒤 서명한다. 온체인 `FHE.fromExternal`에 전달되는 `inputProof`는 ZKPoK 원문이 아니라 이 **서명 묶음(attestation)** 이며, InputVerifier 컨트랙트는 서명과 바인딩만 검사한다.

따라서 입력 유효성의 신뢰 앵커는 증명 체계의 건전성 **및** 코프로세서 위원회의 정직성이다(과반 정직 가정 + 스테이킹/슬래싱). 이 증명은 특정 명제("올바른 형식의 암호문") 전용 ZKPoK이며 범용 회로 기반 zk-SNARK가 아니다 — 입찰 내용에 대한 조건(예산 이하 여부 등)은 증명이 아니라 FHE 연산으로 처리한다(5.3절). 본 시스템이 작성한 커스텀 영지식 회로는 0줄이다.

---

## 3. 관련 연구

### 3.1 축 1 — 기밀 입찰 기법의 계보와 실패 모드

블록체인 봉인입찰의 기법 계보는 각 세대의 실패 모드가 다음 세대의 동기가 되는 구조다:

- **commit-reveal**(관행): 해시 커밋 후 공개. 패자 입찰가 공개, 잠수 인센티브, 공개 단계 프론트러닝.
- **ZK 증명 계열**: 낙찰가 증명은 가능하나 패자의 협조(자기 입찰이 더 높았다는 증명 생성) 또는 낙찰가 공개가 필요 — SBRAC [11]⚠ 등. 단일 증명자는 전체 평문을 알아야 하므로 신뢰점이 된다.
- **MPC / 공동 SNARK**: 입찰자들이 공동 계산으로 승자를 결정 — SEAL [9], CBT 2020 조달 [10]⚠. 제3자는 제거되지만 **입찰자 전원의 온라인 상호작용**이 필요하여, 참가자가 비협조적이거나 이탈하는 실제 조달 환경에 부적합하다.
- **TEE**: Trustee [12] 등 SGX 기반. 하드웨어 벤더와 사이드채널에 대한 신뢰로 문제가 이동한다.
- **timed-commitment**(2023–24) [13]⚠: 시간 경과 후 강제 개봉 — 잠수는 막지만 패자 기밀이 시간에 의해 소멸한다.
- **FHE + 단일 오라클**: JBFT 2024 [14] — FHE 연산을 단일 계산 오라클에 위임. 오라클-입찰자 담합이 신뢰점.
- **fhEVM(위원회 + attestation)**: 연산은 스테이킹된 코프로세서 위원회, 복호화는 임계값 KMS로 분산. 단일 신뢰점과 전원 온라인성을 동시에 제거한 현재의 실용해이며 본 연구의 채택 지점이다.

### 3.2 축 2 — 도메인: 범용 경매 대 조달

FHE 봉인입찰의 기존 구현은 모두 정방향(최고가·토큰 세일) 범용 경매다. 조달 도메인의 직접 선행은 CBT 2020 [10]⚠ (MPC 기반, 전원 온라인)이 유일하며, fhEVM 계열 최근접인 Cipherbid [8]⚠ 는 입찰~개찰 구간만 다룬다. **개찰 이후 라이프사이클을 온체인으로 닫은 사례는 조사 범위에서 발견되지 않았다.**

### 3.3 비교

| 사례 (연도) | 기밀 기법 | 방향 | 패자 영구 비공개 | 무효입찰 비공개 | 라이프사이클¹ | 신뢰 모델 |
|---|---|---|---|---|---|---|
| commit-reveal 계열 | 해시 커밋 | 양방향 | ✗ | ✗ | ✗ | 없음(잠수 인센티브) |
| SEAL (2019) [9] | 상호작용 프로토콜 | 정방향 | ✓ | — | ✗ | 전원 온라인 |
| Trustee (2019) [12] | TEE(SGX) | 정방향 | ✓ | — | ✗ | 하드웨어 |
| CBT 2020 조달 [10]⚠ | MPC | **조달** | ✓ | — | ✗ | 전원 온라인 |
| SBRAC (2021) [11]⚠ | 커밋+ZK | 정방향 | 부분 | ✗ | ✗ | 경매인 협조 |
| timed-commitment (2023–24) [13]⚠ | 시한 커밋 | 정방향 | ✗ | ✗ | ✗ | 지연 가정 |
| JBFT 2024 [14] | FHE+오라클 | 정방향 | ✓ | — | ✗ | 단일 오라클 |
| BlindAuction (Zama 예제) [6] | FHE(fhEVM) | 정방향 | ✓ | — | ✗ | KMS·코프로세서 위원회 |
| Zama Public Auction (2026) [7] | FHE(fhEVM) | 정방향 더치 | ✓ | — | ✗ | 동일 |
| Cipherbid (2026) [8]⚠ | FHE(fhEVM) | 확인 필요 | ✓ | 확인 필요 | ✗ | 동일 |
| **본 연구** | FHE(fhEVM) | **역방향 최저가** | ✓ | **✓**² | **✓ 전 구간** | KMS 7/13 + 코프로세서 과반 (명시 분석) |

¹ 라이프사이클 = 보증금 설계 + 제안서 기밀 + 인도·검수 + 정산/몰수 + 유찰·재공고의 온체인 처리
² 예외 1건(전원 무효 유찰)은 6.3절에서 정리로 명시

---

## 4. 시스템 모델 및 위협 모델

### 4.1 참여자와 자산

- **발주자(buyer)**: 공고를 배포하며 예산 전액을 예치한다. 입찰 불가.
- **입찰자(bidders, ≤20)**: 암호화된 가격 + 암호화된 제안서 + 고정 보증금을 제출한다.
- **중재자(arbiter)**: 검수 3인 위원 중 1인. 발주자와 동일인 불가, 입찰 불가.
- **플랫폼(fhEVM)**: 코프로세서 위원회(연산·입력 검증), KMS 13노드(임계값 복호화), Relayer/Gateway(가용성).
- 자산: 발주자의 대금 에스크로, 입찰자들의 보증금, 낙찰자의 이행보증금 — 전부 컨트랙트가 ETH로 보관하고 pull 패턴으로만 인출된다.

### 4.2 신뢰 가정

| 구성 요소 | 가정 | 근거·수치 |
|---|---|---|
| KMS | 13노드 중 임계값 미만 담합 | 복호화는 2/3 다수결 MPC, 온체인 검증은 **7/13 서명** (Sepolia KMSVerifier `getKmsSigners()=13`, `getThreshold()=7` 실측) |
| 코프로세서 | 과반 정직 | 입력 ZKPoK 검증과 FHE 연산의 정직성. 스테이킹/슬래싱으로 보강 |
| Relayer/Gateway | 가용성만 | 정직성 불요 — 셀프 릴레잉이므로 누구나 대체 제출 가능. 장기 장애 시에도 abortReveal로 자금 잠김 없음 |
| 발주자 | **신뢰 불요** | 대금은 공고 시점에 전액 예치(ADR-013) |
| 검수 | 3인 중 2인 정직 | 2-of-3 다중서명, 발주자·낙찰자 단독으로 결과 좌우 불가 |

### 4.3 공개/비공개 경계

| 층 | 데이터 |
|---|---|
| **암호문(FHE)** | 입찰 가격, 유효 플래그(무효 여부 자체), 개찰 중간값(잠정 최저가·잠정 승자 인덱스) |
| **평문 온체인** | 입찰자 주소, 제안서 해시·CID, 보증금 납부 사실, 공고 파라미터, **최종 낙찰자·낙찰가 2개만** |
| **오프체인** | 제안서 원문(AES-256-GCM 암호문으로 IPFS 저장), 실물 인도, 검수 판단 근거 |

### 4.4 공격자 모델과 알려진 한계

공격자는 ① 임의의 입찰자(적응적, 담합 가능), ② 발주자, ③ 관찰자(멤풀·온체인 전수 분석), ④ 임계값 미만의 플랫폼 노드 부분집합을 포괄한다. 알려진 한계로 (i) 참여 사실·참여자 수는 공개된다(조달 관행과 일치, 비목표), (ii) 전원 무효 유찰 시의 구조적 누출(6.3절), (iii) 플랫폼 가용성 의존(단, 자금 잠김 없음), (iv) `block.timestamp` 수 초 조작 여지(마감은 분 단위 이상 여유로 설정), (v) 실물 인도는 오프체인 사건이므로 온체인은 검수 서명 이후의 정산 무결성만 보장한다.

---

## 5. 프로토콜 설계

### 5.1 상태 머신

```
Open → Closed → RevealPending → Revealed → Contracted → Inspected → Settled
                     │              │           │
                     └ abortReveal  └ 미계약     └ 거부 2표 / 기한 초과
                        (타임아웃)     (윈도 초과)          ↓
                            └──────────┴────────────→  Failed (유찰·환불/몰수)
```

모든 경로는 `Settled` 또는 `Failed`로 종결되며, 두 종결 상태 모두에서 모든 참여자의 잔여 청구권이 `pendingReturns`에 적립되고 에스크로 잔액은 인출 완료 시 0이 된다(7.1절에서 무작위 시나리오로 검증).

개찰 이후의 모든 기한은 **직전 단계의 확정 시각을 앵커로 하는 상대 윈도**다(ADR-017): `finalize + revealTimeout`, `reveal + contractingWindow`, `bond + deliveryWindow`. 절대 시각 기한은 한 단계의 지연이 다음 단계의 시간을 잠식하거나(윈도 압축), 지연 자체가 공격이 되는(6.2절 그리핑) 결함이 있어 기각되었다.

### 5.2 공고 — 발주자 대금 전액 예치

발주자는 컨트랙트 배포와 동시에 `maxBudget` 전액을 예치한다(constructor payable, ADR-013). 낙찰 확정 시 차액(`maxBudget − 낙찰가`)이 즉시 환급 적립되므로, 입찰자는 발주자의 지불 능력·의사를 신뢰할 필요가 없다. 공고 파라미터(예산·하한가·마감·보증금액·보증률·윈도 3종)는 배포 후 변경 불가능하다. 가격 단위는 uint64 gwei로, wei 단위 시 uint64 상한(약 18.4 ETH)이 실용 예산을 제약하는 문제를 해소한다(ADR-019).

### 5.3 입찰 — 두 겹의 암호화와 고정 보증금

입찰자는 세 가지를 제출한다:

1. **가격(FHE)**: 클라이언트가 TFHE 암호화 + ZKPoK 생성(2.4절) → `submitBid(encPrice, inputProof, …)`. 컨트랙트는 `FHE.fromExternal`로 수리한 뒤, **암호문 상태로** 유효 플래그를 계산한다: `valid = FHE.le(price, maxBudget)`, 하한가 활성 시 `FHE.and(valid, FHE.ge(price, floorPrice))` (ADR-008). 무효 입찰도 정상 수리되어 저장되므로 — 배제는 개찰에서 일어난다 — **무효 여부 자체가 비공개**다. 연산 결과 핸들은 트랜잭션 한정 권한만 자동 부여되므로 storage 저장 전 `FHE.allowThis`가 필수다.
2. **제안서(AES)**: 원문을 AES-256-GCM으로 암호화해 IPFS에 올리고, 온체인에는 **원문의 keccak256 해시와 CID만** 기록한다(ADR-003). 키는 입찰자가 보관하다가 낙찰 시에만 발주자에게 오프체인 전달한다(ADR-016) — 패자의 제안서는 영원히 열리지 않는다.
3. **보증금(평문 ETH)**: **전원 동일 고정액** `fixedDeposit`. 예치액이 입찰가에 비례하면 예치액 자체가 입찰가의 힌트가 되므로 기각되었다(ADR-004). `msg.value` 정확 일치를 요구한다.

주소당 1회(`hasBid`), 발주자·중재자 입찰 불가, `MAX_BIDS = 20` 상한(5.4절), 마감 경계는 제출 `now < deadline` / 개찰 `now ≥ deadline`의 상보 분할로 동시 가능 블록이 없다(ADR-009).

### 5.4 개찰 — 암호문 running minimum

`finalize()`는 마감 후 누구나 호출할 수 있으며, O(n) 루프로 암호문 최저가를 탐색한다:

```solidity
ebool better = FHE.and(bids[i].valid, FHE.lt(bids[i].price, best));
best    = FHE.select(better, bids[i].price, best);
bestIdx = FHE.select(better, FHE.asEuint32(i), bestIdx);
```

- 초기값 `best = uint64.max`: 유효 입찰이 하나도 없으면 최종값이 그대로 sentinel이 된다(유찰 판정, 5.5절).
- **strict `lt`**: 동률이면 `better = false`로 먼저 제출된 입찰이 유지된다 — 동률 규칙("선제출 우선")이 별도 로직 없이 비교 연산자에서 자연 성립한다. VRF 추첨 등은 구현 비용 대비 이득이 없어 기각되었다.
- 승자 추적은 eaddress가 아닌 **euint32 인덱스**(ADR-007) — 선택 연산의 HCU 비용 절감.
- 전 루프가 암호문이므로 개찰 수행자·관찰자 누구도 중간값을 알 수 없다.
- 루프 1회당 HCU는 글로벌 281k·순차 깊이 226k로, 깊이 한도(5M/tx)가 지배하여 **트랜잭션당 22건이 상한**이다(7.2절 실측). v1은 `MAX_BIDS = 20` 제출 상한으로 대응하고(ADR-011), 상한 초과 수요 발생 시 상태 저장형 chunked finalize로 확장 가능하도록 집계 상태를 storage에 유지한다.

finalize 말미에 최종 결과 핸들 2개(`best`, `bestIdx`)에만 `FHE.makePubliclyDecryptable`을 호출한다. 이 호출은 비가역이므로 개별 입찰 핸들에 대한 호출은 코드 어디에도 존재하지 않는다 — **복호화 가능 집합 {낙찰가, 낙찰자 인덱스}가 불변 코드로 고정**되는 지점이다.

### 5.5 공개 — 셀프 릴레잉 reveal과 타임아웃

1. 누구나 오프체인에서 relayer에 두 핸들의 `publicDecrypt`를 요청한다. KMS 13노드가 임계값 MPC로 복호화하여 평문 2개와 EIP-712 서명 묶음을 반환한다.
2. 누구나 `reveal(clearPrice, clearIdx, proof)`를 호출한다. 컨트랙트는 `FHE.checkSignatures`로 핸들 순서·평문 ABI 인코딩에 바인딩된 KMS 서명(≥7/13)을 검증하고, 통과 시에만 `winner`·`winningPrice`를 평문 확정한다. 위조 평문은 revert되고, 재제출은 one-shot 플래그로 차단된다(재생 방지는 플랫폼이 아니라 dApp 책임임을 확인하였다).
3. `clearIdx == uint32.max`(sentinel)이면 유찰이다: 전원 보증금 환불과 발주자 대금 전액 환급이 적립되고 `Failed`로 종결된다.
4. `finalize + revealTimeout` 경과 시 누구나 `abortReveal`로 유찰 처리할 수 있다(ADR-014) — KMS/relayer가 영구 장애여도 자금은 잠기지 않는다. 타임아웃 앵커는 반드시 finalize 시각이어야 한다(6.2절).

낙찰 확정 시 발주자 차액이 즉시 환급 적립되고, 컨트랙트에는 낙찰가만큼만 남는다.

### 5.6 이행 — 보증금 전환, 검수, 정산

- **이행보증금**: `max(낙찰가 × rate, fixedDeposit)` (ADR-012·018). 낙찰자의 입찰보증금이 자동 전환되고 차액만 추가 납부한다(`contractingWindow` 내). 하한이 없으면 소액 낙찰에서 "계약 진입 후 포기"가 "계약 거부"보다 저렴해지는 페널티 역전이 생긴다(6.2절). 미계약 시 윈도 경과 후 입찰보증금이 몰수된다.
- **제안서 키 전달**: 순수 오프체인 관례(보증금 예치와 동시 이행, ADR-016). 키 미전달·오전달 분쟁은 별도 온체인 장치 없이 검수 거부로 흡수된다.
- **검수**: 발주자·낙찰자·중재자의 2-of-3 다중서명(ADR-005). 승인 2표 → `Inspected`, **거부 2표 → 조기 몰수**(기한까지 기다릴 필요 없음, ADR-015), `deliveryWindow` 종료까지 미결 → 몰수. 윈도 내 표 번복이 허용되어 재검수 관행을 수용한다. 발주자·중재자의 입찰이 금지되므로 표 매수를 위한 역할 겸직이 차단된다.
- **정산**: `settle()`이 낙찰자에게 대금+보증금을, `forfeit()`이 발주자에게 대금 환급+보증금 페널티를 적립한다. 모든 이전은 pull 패턴(`pendingReturns` + `withdraw`)이다 — push 송금은 수신 거부 컨트랙트가 정산 전체를 인질로 잡는 DoS 벡터이므로 금지했다(7.1절에서 격리성 검증).

---

## 6. 보안 분석

### 6.1 속성별 보장 방식

| 속성 | 보장 메커니즘 |
|---|---|
| 개찰 전 입찰 기밀 | TFHE 암호화 — 평문은 입찰자 로컬에만 존재 |
| 패자 영구 기밀 | 복호화 가능 집합이 {최종 최저가, 승자 인덱스}로 코드 고정(ACL) + KMS 임계값(7/13) — 예외는 6.3절 |
| 무효 입찰 비공개 | 유효 플래그가 ebool 암호문, 배제는 개찰 내부의 `FHE.and`에서 발생. 제출 트랜잭션은 유효/무효 동일 경로·**동일 가스**(7.3절 실측) |
| 입력 유효성 | ZKPoK(오프체인 검증) + 코프로세서 attestation 서명 + (contract, user) 바인딩 — 도용·재사용 거부를 테스트로 실증 |
| 공개 무결성 | `FHE.checkSignatures`의 EIP-712 KMS 서명 검증 — 위조 평문 revert, one-shot 재생 방지 |
| 정산 정확성 | 상태 머신 + 2-of-3 검수 + 모든 종결 경로의 escrow drain-to-zero 불변식 |
| 환불 DoS 내성 | pull 패턴 — 수신 거부자는 자신의 청구권만 보류, 타인 무영향 |
| 잠수 불가능성 | 공개할 비밀이 입찰자에게 없음 — 개찰·공개 트랜잭션 제출은 무권한이므로 특정인의 비협조로 중단되지 않음 |

### 6.2 설계 검수에서 발견·해소한 공격 2건

**(a) finalize 지연 그리핑.** 초기 설계는 abortReveal 가능 시점을 입찰 마감 기준 절대 시각으로 잡았다. 이 경우 공격자(아무나)가 무권한 함수인 finalize 호출을 의도적으로 지연시킨 뒤 즉시 abortReveal을 호출하면, 정상 낙찰이 가능했던 입찰을 강제 유찰시킬 수 있다. 또한 reveal이 늦어질수록 후속 계약·검수 윈도가 압축된다. 해소: 모든 후속 기한을 **직전 단계 확정 시각 앵커의 상대 윈도**로 재구조화했다(ADR-017). finalize를 미루면 abort 가능 시점도 함께 밀리므로 지연이 공격이 되지 않는다. 일반화하면 — **셀프 릴레잉 공개 플로우의 타임아웃은 반드시 핸들 공개 시점을 앵커로 해야 한다.** 오라클 콜백 모델에는 존재하지 않던, 셀프 릴레잉 전환이 만들어낸 새로운 설계 함정이다.

**(b) 이행보증금 페널티 역전.** 이행보증금이 `낙찰가 × rate`뿐이면, 낙찰가가 작을 때 `낙찰가 × rate < fixedDeposit`이 성립하여 "계약 진입 후 포기"(이행보증금 몰수)가 "계약 거부"(입찰보증금 몰수)보다 저렴해진다 — 계약 진입이 페널티를 **줄이는** 역인센티브다. 정수 나눗셈으로 보증금이 0이 되는 극단도 존재한다. 해소: `이행보증금 = max(낙찰가 × rate, fixedDeposit)` 하한(ADR-018).

### 6.3 구조적 누출 정리 (유일한 예외)

**정리(전원 무효 유찰 누출).** 유효 입찰이 0건이면 reveal은 sentinel을 공개하며 유찰이 확정된다. 유찰 공개는 환불 처리에 필수이므로 회피할 수 없고, 이때 "제출된 모든 입찰이 무효(예산 초과 또는 하한 미달)였다"는 사실이 **개인 단위로** 드러난다 — 특히 입찰자가 1명이면 그 입찰자의 가격 구간 정보가 그대로 노출된다. 이것이 "무효 여부도 비공개" 보장의 유일한 예외다.

**보조 명제(그 외 경로의 비공개).** 전원 무효 유찰을 제외한 모든 실행 경로에서, 공개되는 정보는 {낙찰자 주소, 낙찰가, 입찰자 주소 목록, 입찰 수}뿐이며 패자의 입찰가·유효 여부에 대해 1비트 이상의 추가 정보가 공개되지 않는다. 근거: ① 복호화 가능 핸들이 최종 결과 2개로 고정(5.4절), ② 무효 입찰의 제출 경로·가스가 유효 입찰과 동일(7.3절 실측), ③ 개찰 중간값은 전부 암호문. (비형식 논증 — 형식화는 향후 연구)

### 6.4 공격-완화 표

| 공격 | 완화 |
|---|---|
| 예산 초과 허수 입찰 | `FHE.le` 유효 플래그 → 개찰 자동 배제 (무효 여부도 비공개) |
| 무효 암호문 삽입 | ZKPoK + attestation (2.4절) |
| 타인/타 컨트랙트 암호문 도용 | 증명의 (contract, user) 바인딩 — 테스트 실증 |
| 보증금액 관찰로 입찰가 추론 | 전원 동일 고정 보증금 |
| 위조 복호화 결과 | checkSignatures ≥7/13 + one-shot 플래그 |
| finalize 지연 그리핑 | 상대 윈도 (6.2a) |
| 페널티 역전 | 보증금 하한 (6.2b) |
| 환불 DoS | pull 패턴 (수신 거부 격리 실증) |
| 동률 조작 | strict lt — 선제출 우선 |
| 파라미터 변조 | 공고 후 불변 |
| KMS·코프로세서 담합 | 신뢰 가정으로 명시 (4.2절) — 임계값 미만 담합은 무효 |

---

## 7. 구현 및 평가

### 7.1 구현

- **스택**: Solidity 0.8.27 / `@fhevm/solidity` 0.11.1 (`ZamaEthereumConfig` 상속), Hardhat + `@fhevm/hardhat-plugin`(목/Sepolia 겸용), 클라이언트 `@zama-fhe/relayer-sdk`. 컨트랙트 1본(`SealedProcurement.sol`), 클라이언트 유틸(제안서 AES-256-GCM·IPFS 핀닝·셀프 릴레잉 헬퍼), 전 라이프사이클 CLI, 로컬 웹 대시보드.
- **테스트**: 목 모드 42건 전부 통과, **구문 커버리지 100%(82/82), 브랜치 95/96** (유일한 미커버 브랜치는 정직한 KMS 증명으로는 도달 불가능한 심층 방어 가드). spec §5의 필수 엣지 케이스 8종(0명/1명/동률/전원 무효/중복/보증금 불일치/마감 경계/하한가) 전부 포함.
- **불변식 검증**: 고정 시드 무작위 시나리오(8라운드 × 입찰 0~5건·예산 초과 혼합·종결 경로 5종)에서 모든 조합의 escrow drain-to-zero와 정확한 종결 상태를 단언. ETH 수신 거부 컨트랙트로 pull 패턴의 청구권 보존·타인 격리를 실증.
- **공격 실증 테스트**: 타인 inputProof 도용과 타 컨트랙트 바인딩 암호문이 InputVerifier의 `InvalidSigner`로 거부됨을 단언(동일 암호문을 바인딩된 컨트랙트에 제출하면 성공하는 positive control 포함).

### 7.2 HCU 측정 — 개찰 스케일 한계

이론치(공식 비용표): 개찰 루프 1회 = 글로벌 281k HCU, 순차 깊이 +226k. 한도는 글로벌 20M·깊이 5M/tx이므로 **깊이가 지배 제약**이다(글로벌로는 71건, 깊이로는 22건). 목 모드 실측(`computeTransactionHCU`)은 이론과 일치했다:

| n (입찰 수) | 글로벌 HCU | 순차 깊이 | 결과 |
|---:|---:|---:|---|
| 5 | 1,405,224 | 1,130,032 | 성공 (이론 오차 ≤224) |
| 20 | 5,620,704 | 4,520,032 | 성공 (v1 상한) |
| 22 | — | 4,972,032 | 성공 (한도 경계) |
| 23 | — | >5M | **revert** (깊이 한도 초과) |

"트랜잭션당 22건" 명제가 실행 환경에서 그대로 재현되어 `MAX_BIDS = 20`(안전 여유 포함)의 근거가 된다.

### 7.3 Sepolia 실증

실제 FHE 스택(코프로세서·relayer·13노드 KMS)에서 두 시나리오를 완주했다(2026-07-14, 계정·트랜잭션은 부록 A).

**정상 경로** (입찰 3건: 800·950 gwei + 예산 초과 12,000 gwei 무효 1건 → 800 gwei 낙찰 → 보증금 → 검수 2표 → 정산 → 전원 인출 → 에스크로 0):

| 단계 | gas | 비고 |
|---|---:|---|
| 공고 배포 (대금 전액 예치) | 2,559,626 | 1회성 |
| submitBid (첫 입찰) | 417,249 | FHE 입력 검증 포함 |
| submitBid (이후) | 400,165 | **무효 입찰도 동일** |
| finalize (n=3) | 476,924 | 암호문 개찰 |
| reveal | 481,181 | KMS 서명 7/13 검증 |
| depositPerformanceBond | 55,096 | |
| submitInspection ×2 | 56,765 / 60,014 | 결정표가 상전이 비용 부담 |
| settle | 53,455 | |
| withdraw ×4 | 30,001 | |
| **합계 (14 tx)** | **5,080,644** | ≈ 0.0057 ETH @ ~1.1 gwei |

**지연 실측**: 개찰 확정 → KMS 복호화 증명 수신 **5.6초**(첫 폴링에 성공) → reveal 확정까지 추가 6.7초, 즉 개찰에서 낙찰 공개까지 총 약 12초. 클라이언트의 TFHE 암호화 + ZKPoK 생성은 입력당 **9.2~9.6초**. 저빈도·고가치인 조달 도메인에서 두 지연 모두 실용 범위다.

**가스 사이드채널 부재**: 예산 초과 무효 입찰의 제출 가스가 유효 입찰과 정확히 동일(400,165)했다 — 관찰자는 트랜잭션 성공 여부·가스·이벤트 어느 것으로도 유효성을 구분할 수 없다(6.1절 보조 근거).

**유찰 경로** (입찰 2건 전원 예산 초과): KMS가 sentinel(가격 uint64.max, 인덱스 uint32.max)만 복호화(3.6초), reveal(433,814 gas)이 유찰 처리, 전원 환불·에스크로 0. **무효 입찰가는 이 경로에서도 공개되지 않았다** — 6.3절 정리가 말하는 누출은 "전원 초과였다는 사실"이지 가격 값이 아님을 실증.

**목 대비**: FHE 구간(submitBid +22~23%)만 차이가 나고 평문 구간(보증금 이후)은 목과 사실상 동일 — 실제 attestation 검증 비용이 차이의 원인이다.

### 7.4 논의

전 라이프사이클 비용(~0.0057 ETH 상당 가스)은 조달 계약 규모 대비 무시 가능하다. 병목은 가스가 아니라 ① 개찰 HCU 깊이(참가 규모 상한)와 ② 클라이언트 증명 생성 9초(UX)다. 전자는 chunked finalize로, 후자는 SDK·하드웨어 개선으로 완화 가능한 공학적 한계이며 프로토콜 구조의 한계가 아니다.

---

## 8. 한계 및 향후 연구

- **참여 사실·참여자 수 공개**: 비목표로 명시(조달 관행과 일치). 참가자 극소수 시 그 자체가 정보다.
- **전원 무효 유찰 누출**(6.3절): 환불에 유찰 공개가 필수인 한 회피 불가 — 명시적 잔여 리스크.
- **플랫폼 신뢰**: KMS 7/13·코프로세서 과반 담합은 방어 범위 밖(수학이 아닌 위원회 가정). fhEVM은 메인넷 가동 반년 차 신기술로 버전 간 API 변동 리스크가 있다(실제로 v0.9의 오라클 콜백 제거가 상태 머신 재설계를 요구했다).
- **참가 규모**: `MAX_BIDS = 20`. 초대형 공개 입찰은 상태 저장형 chunked finalize(집계 상태가 storage에 있어 호환 확장 가능) 적용 전까지 범위 밖.
- **차순위 낙찰 부재**: 1위 미이행 시 재공고(ADR-006). 차순위 도입은 "차순위 존재 여부"라는 추가 비트의 공개를 요구하므로 v1에서 의도적으로 제외 — 누출-기능 트레이드오프의 사례로 향후 연구 대상.
- **보증금의 평문 ETH**: 보증금 납부 사실은 공개다. 기밀 토큰(ERC-7984 계열)으로의 전환은 파일럿 후 재검토.
- **형식 검증**: 6.3절 보조 명제의 형식화(예: 시뮬레이션 기반 정의)와 컨트랙트의 형식 검증은 후속 과제.
- **실측 확장**: finalize 가스의 n-스케일 곡선(n=1~20), 평문 commit-reveal 베이스라인 대비 오버헤드 정량화, inputProof 크기 측정.

---

## 9. 결론

본 논문은 "조달은 개찰이 끝이 아니다"라는 문제의식에서 출발하여, fhEVM 기반 봉인입찰의 가격 기밀성을 계약 이행·정산까지 확장한 조달 시스템을 설계·구현·실증하였다. 패자의 입찰가는 어떤 실행 경로에서도(명시한 유일 예외 제외) 공개되지 않고, 공개되는 것은 낙찰자와 낙찰가 2개 값뿐이며, 낙찰 이후의 보증금·검수·정산·몰수·유찰이 동일 컨트랙트의 신뢰 모델 안에서 처리된다. 설계 검수 과정에서 셀프 릴레잉 공개 플로우 특유의 타임아웃 앵커 함정과 이행보증금 페널티 역전을 발견·해소하였고, Sepolia 실제 FHE 스택에서 전 라이프사이클을 14개 트랜잭션·약 12초의 공개 지연으로 완주하며 가스 사이드채널 부재와 유찰 경로의 비공개성을 실측으로 확인하였다. 이 결과는 FHE 스마트 컨트랙트가 "기밀 계산 데모"를 넘어 실제 조달 업무의 전 구간을 담을 수 있음을 보이는 하나의 실증 사례다.

---

## 참고문헌

> ⚠ 표시는 초록·2차 자료 기반 — **원문 검증 후 서지 확정 필요**. 형식은 제출처 규정에 맞춰 조정.

[1] 국가계약법령 및 전자조달 관련 국내 문헌 — **TODO: RISS/KCI 조사 후 확정** (thesis-notes §7)
[2] I. Chillotti, N. Gama, M. Georgieva, M. Izabachène, "TFHE: Fast Fully Homomorphic Encryption over the Torus," Journal of Cryptology, 2020.
[3] Zama, "fhEVM: Confidential EVM Smart Contracts using Fully Homomorphic Encryption" (whitepaper/litepaper) 및 공식 문서 https://docs.zama.org.
[4] B. Libert, "Vector Commitments With Proofs of Smallness: Short Range Proofs and More," 2023 계열 — TFHE compact PKE ZKPoK. **TODO: 정확한 서지 확정**.
[5] Zama, tfhe-rs / zk-pok 구현, https://github.com/zama-ai/tfhe-rs.
[6] Zama, BlindAuction.sol 공식 예제, https://github.com/zama-ai/fhevm.
[7] Zama, "Public Auction: How it works," https://docs.zama.org/auction (2026-01, 11,000+ 입찰자).
[8] ⚠ Cipherbid — Zama 커뮤니티 Builder Track S3, https://community.zama.org/t/4497. **역경매 여부·공개 범위 원문 확인 필요**.
[9] ⚠ SEAL: Sealed-Bid Auction without Auctioneers, IACR ePrint 2019/1332.
[10] ⚠ "Blockchain Based Full Privacy Preserving Public Procurement," ESORICS CBT Workshop 2020.
[11] ⚠ SBRAC: Blockchain-based sealed-bid auction with smart contract, Computers & Security 계열, 2021.
[12] ⚠ Trustee: Full Privacy Preserving Vickrey Auction on top of Ethereum, arXiv:1905.06280.
[13] ⚠ Timed-commitment 경매 아웃소싱, arXiv:2410.10607 (2024).
[14] ⚠ "Towards trustworthy and privacy-preserving decentralized auctions," Journal of Banking and Financial Technology, 2024.
[15] SoK: Privacy-Preserving Auctions, IACR ePrint 2025/527 — **정독 후 관련연구 프레이밍 보강** (thesis-notes §7).

---

## 부록 A. 재현 정보

- **리포지토리**: 본 프로젝트 (컨트랙트 `contracts/SealedProcurement.sol`, 테스트 `test/`, E2E `scripts/e2e-sepolia.ts`, CLI `tasks/procurement.ts`, 대시보드 `tasks/dashboard.ts`)
- **Sepolia 배포 (2026-07-14)**:
  - 정상 경로: `0x6f22FABA32d5C0Fb21bE0B06a5611A2Ea0Bb0d70` — 14 tx, 5,080,644 gas. 전체 tx 해시·수수료·소요 시간: `scripts/e2e-sepolia-result-happy.json`
  - 유찰 경로: `0x986de618eCe1796870175cC0265241bAf6433E9F` — 8 tx, 4,293,921 gas. `scripts/e2e-sepolia-result-failed.json`
- **플랫폼 파라미터 (Sepolia, 실측)**: KMSVerifier `0xbE0E…311A` — `getKmsSigners()` = 13, `getThreshold()` = 7. ACL `0xf0Ff…A433D`, InputVerifier(코프로세서) `0x92C9…c127`
- **실행**: `npm test`(목 42건) · `npx hardhat --network localhost dashboard`(대시보드) · `SEPOLIA_RPC_URL=… npx hardhat --network sepolia run scripts/e2e-sepolia.ts`(E2E)
- **설계 결정 원본**: `docs/decisions/` ADR-001~019, 위협 모델 `docs/threat-model.md`, 스펙 `docs/spec.md`
