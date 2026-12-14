# Feature 공개 계약

모든 소비자는 아래 공개 진입점만 import한다. 내부 경로가 필요해 보이면 먼저 공개 API 변경을 협의하고 계약 테스트를 추가한다.

## 공통 계약

`src/shared/types/index.ts`:

- `Visit`: History가 만든 정규화 방문 이벤트. 원본 URL, hostname, 등록 도메인, UTC timestamp, 원본 순서가 포함된다.
- `GeoLocation`, `HostLocation`, `LookupProgress`: 위치 조회와 Globe 사이 계약.
- `Statistics`, `SiteStat`, `Distribution`: Analytics가 App에 돌려주는 집계.

`src/shared/utils/network.ts`는 공용 hostname, 등록 도메인과 공용 IP 판정만 제공하며 Feature 상태를 소유하지 않는다.

## History

진입점: `src/features/history/index.ts`

- 입력: 사용자가 선택한 JSON에서 파싱한 `unknown`.
- 출력: `ParseResult`와 `Visit[]`.
- 공개 API: `parseHistory`, `filterVisits`, `sampleTimeline`, `createDemoHistory`, `HistoryUploadPanel`.
- Geolocation, Analytics, Security는 History 내부 파서를 호출하지 않고 App이 전달한 `Visit[]`만 받는다.

## Geolocation

진입점: `src/features/geolocation/index.ts`

- 입력: `Visit[]` 또는 그 hostname 집합과 사용자 동의 상태.
- 출력: `HostLocation[]`, `LookupProgress`.
- 공개 API: `LocationEngine`, `parseDns`, `parseGeo`, `describeLocation`, `createMockHosts`, `GeolocationPanel`.
- 유효한 실제 업로드 후 App이 위치 조회와 Safe Browsing 위험 검사를 함께 설명하는 단일 동의창을 연다. `동의하고 시작`은 두 동의를 각각 부여하고 두 조회를 함께 실행한다.
- `외부 조회 없이 계속`은 어느 외부 요청도 시작하지 않는다. 이후 위치 설정과 보안 화면에서 각 기능을 별도로 시작하거나 철회할 수 있다.
- 동의는 메모리에만 보관하고 새 분석과 독립적으로 유지한다. 같은 앱 세션의 후속 업로드는 허용된 조회를 자동 실행하며 새로고침 또는 명시적 철회로 해제한다.
- App이 분석별 generation과 AbortController로 이전 파일·조회 결과를 격리한다. 취소와 철회는 이후 응답 반영을 막으며 캐시는 새 분석마다 교체한다.
- `GeolocationPanel`은 `provider` 변경과 `accept`, `later`, `withdraw`, `lookup`, `cancel` 이벤트를 제공한다. 패널을 여는 것만으로 외부 요청을 실행하지 않는다.

## Globe

진입점: `src/features/globe/index.ts`

- 입력: 위치가 결합된 사이트/방문 데이터, `CameraCommand`.
- 출력: `Marker[]`, `OrbitArc[]`, `MotionStatus` 이벤트.
- 공개 API: `OrbitGlobe`, `makeMarkers`, `makeArcs`, `playbackGroup`, 카메라와 모션 타입/함수.
- 비행 시간, 목적지 체류, pause/resume 의미는 호환성 계약이다.

## Analytics

진입점: `src/features/analytics/index.ts`

- 입력: 정규화된 분석 대상 이벤트와 선택적 위치 결과.
- 출력: `Statistics`, `ComparisonReport`, `ActivityReport`.
- 공개 API: 통계/비교/활동 계산 함수와 차트 컴포넌트, 관련 타입.
- 원본 이벤트의 `order`를 다시 번호 매기지 않는다. 샘플 데이터로 전체 통계를 계산하지 않는다.

## Security

진입점: `src/features/security/index.ts`

- 입력: History의 `Visit[]`.
- 출력: `SecurityReport`, 분석 제외/공유 제외 집합, Safe Browsing 평판 상태.
- 공개 API: `inspectSecurity`, `useExclusions`, `SecurityPanel`과 제외/보고 타입.
- Safe Browsing 내부의 정규화·SHA-256·4바이트 접두사·전체 해시 대조는 Security 내부 계약이다. 실인증 미검증 상태를 PASS로 승격하지 않는다.

## App 통합과 Share

`src/app/composables/useHistoryOrbit.ts`가 History → Security/Geolocation/Analytics → Globe 순서를 조정한다. `AnalysisWorkbench`는 Analytics와 Security 공개 컴포넌트를 조합한다.

`src/app/adapters/share-input.ts`만 기존 Share 입력으로 변환한다. App → Share에는 익명화된 집계만 전달하며 원본 URL, hostname, IP, 제목, 토큰, 개별 방문 시각은 전달하지 않는다.

Share 공개 진입점은 다음 파일로 유지한다.

- `src/features/share/index.ts`
- `src/features/share/types.ts`
- `src/features/share/SharePanel.vue`

Share는 익명 집계 전용 v1로 구현되어 있다. 압축 URL 복원, QR PNG, 결과 PNG와 오류 처리는 `docs/SHARE_HANDOFF.md` 및 Share 회귀 테스트를 기준으로 유지한다.

## 계약 변경 절차

1. 소비 Feature와 영향받는 App adapter를 식별한다.
2. 공개 `index.ts`와 타입만 최소 변경한다.
3. 기존 계산 결과를 고정하는 단위/통합 테스트를 먼저 갱신한다.
4. `bun run test:architecture`로 내부 경로 참조와 순환을 확인한다.
5. Security, Share, 카메라 계약에 영향이 있으면 각 담당자 리뷰를 요청한다.
