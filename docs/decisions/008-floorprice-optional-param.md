# ADR-008: floorPrice 덤핑 하한을 공고 파라미터로 채택

- 날짜: 2026-07-09
- 상태: Accepted

## 결정

덤핑 하한 `floorPrice`를 **공고(constructor) 파라미터로 채택**한다. `floorPrice > 0`이면 유효 플래그 계산이 `FHE.and(FHE.le(price, maxBudget), FHE.ge(price, floorPrice))`가 되고, `floorPrice == 0`이면 하한 검사 없이 기존 식(`FHE.le(price, maxBudget)`)만 적용한다(평문 분기 — floorPrice는 평문 공개값이므로 분기 자체는 정보 누출이 아니다). 하한 미달 입찰도 예산 초과와 동일하게 **무효 사실 비공개**로 개찰에서 자동 배제된다.

## 맥락

조달에서는 비정상 저가(덤핑) 낙찰 후 부실 이행·계약 포기 리스크가 있고, 실제 조달 제도에도 낙찰하한율 장치가 존재한다. 스켈레톤에 선택 사항으로 표기돼 있던 것을 확정한 것(open-questions 구 #2). 구현 비용은 제출 단계의 FHE 연산 1~2개(ge + and)와 constructor 파라미터 1개로 낮고, "조달 도메인 규칙을 FHE 술어로 표현"하는 기여 포인트가 된다([thesis-notes.md](../thesis-notes.md)).

## 기각된 대안

| 대안 | 기각 사유 |
|---|---|
| 미채택 (덤핑 방지를 이행보증금 몰수에만 의존) | 사후 페널티만으로는 덤핑 유인 억제가 약하고, 구현 비용이 낮아 배제할 이유 없음 |
| 필수 파라미터 (0 비허용) | 하한이 불필요한 조달 건까지 강제하게 됨 — optional이 유연 |

## 결과

- floorPrice는 maxBudget과 동일하게 **평문 공개·공고 후 변경 불가**(spec §4 파라미터 변조 방지 규칙에 편입). 공개에 따른 입찰 앵커 효과는 알려진 트레이드오프로 수용.
- [data-model.md](../data-model.md) §2 storage의 optional 주석 해제, §3 submitBid의 valid 계산식 갱신.
- 제출 단계 HCU가 소폭 증가 — 작업 1 HCU 실측 시 ge/and 비용 포함해 측정.
- 테스트 케이스 추가: floorPrice 미달 입찰이 무효 처리되어 개찰에서 배제되는지, floorPrice=0일 때 하한 검사가 생략되는지.
