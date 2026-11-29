# Google Safe Browsing v5 구현 상태

검증일: 2026-11-30. 수정 브랜치의 API 연동 상태는 **PASS**다. 실제 GitHub Pages 원점과 그 원점으로 제한된 배포 키를 사용해 Google API의 HTTP 200 protobuf 응답, 위협 일치, 위협 미발견, 캐시 재사용을 확인했다. 다만 현재 공개 Pages에는 아직 수정본을 배포하지 않았으므로 공개 배포 상태는 **PARTIAL**이다.

## 확인된 장애 원인과 HTTP 증거

- 기존 코드는 `GET /v5/hashes:search`에 `alt=json`을 추가했다. 실제 배포 원점에서 Google은 CORS 헤더와 함께 HTTP 400, `application/json`, `INVALID_ARGUMENT`, `Unsupported Output Format`을 반환했다.
- `alt`를 제거하면 동일한 원점·키·4바이트 접두사 요청이 HTTP 200과 `application/x-protobuf`를 반환했다. `Accept: application/json`만 추가해도 응답은 protobuf였다.
- 따라서 기존 구현은 요청 단계에서 400을 만들었고, `alt`만 제거하면 이어서 JSON 전용 디코더가 정상 protobuf 응답을 거부하는 두 단계 결함이었다. API 키나 원본 URL은 진단 출력에 기록하지 않았다.
- 수정본은 `alt`를 보내지 않고 공식 proto의 `SearchHashesResponse`, `FullHash`, `FullHashDetail`, `google.protobuf.Duration` 필드만 경계 검증해 디코딩한다. 알 수 없는 필드는 건너뛰되 알 수 없는 위협 type/attribute가 있는 detail 전체는 무시한다.
- 실제 검증은 개인 방문기록이 아닌 `example.com`, `example.org`와 Google 문서의 공식 테스트 접두사에 해당하는 `testsafebrowsing.appspot.com/s/malware.html`만 사용했다. HTTP 200 protobuf 응답에서 안전 공개 URL 1건은 `NO_KNOWN_THREAT`, 공식 테스트 URL 1건은 `KNOWN_THREAT`, 실패 0건으로 분류했다. 동일 안전 데이터 재검사는 추가 요청 없이 캐시를 재사용했다.

## 공식 문서 및 엔드포인트 대조

- `GET https://safebrowsing.googleapis.com/v5/hashes:search`에 4바이트 SHA-256 접두사를 보내고, 응답의 32바이트 전체 해시와 로컬 전체 해시가 정확히 같은 경우에만 위협으로 표시한다.
- 요청당 접두사는 공식 권고에 따라 30개 이하로 배치한다. 응답의 `cacheDuration`을 접두사별 양성·음성 결과 모두에 적용한다.
- 알 수 없는 위협 유형 또는 위협 속성이 있는 `FullHashDetail` 전체를 무시한다. `CANARY`, `FRAME_ONLY`, `THREAT_ATTRIBUTE_UNSPECIFIED`도 일반 URL 위협 경고에 사용하지 않는다.
- Google 약관의 최신성 조건 때문에 Google 확인 후 30분 또는 서버 캐시 만료 중 빠른 시점에 결과를 `STALE`로 전환한다. 자동 외부 재조회는 하지 않는다.
- 실제 응답에서 GitHub Pages 원점에 대한 `Access-Control-Allow-Origin`을 확인했다. 커스텀 `X-Goog-Api-Key` 요청도 브라우저에서 통과해 현재 Google CORS 정책과 호환된다.
- 수정 번들을 실제 Pages URL 원점으로 로드한 검증은 통과했지만, 공개 artifact 자체는 PR 병합 전이므로 아직 기존 결함 버전이다.

공식 근거:

- https://developers.google.com/safe-browsing/reference/rest/v5/hashes/search
- https://developers.google.com/safe-browsing/reference/URLs.and.Hashing
- https://github.com/googleapis/googleapis/blob/master/google/security/safebrowsing/v5/safebrowsing.proto
- https://developers.google.com/safe-browsing/terms
- https://docs.cloud.google.com/docs/authentication/api-keys
- https://docs.cloud.google.com/docs/authentication/api-keys-best-practices

## 활성 구현

- 배포 키가 있으면 별도 키 입력 없이, 없으면 선택적 개인 키 입력 후 사용할 수 있다. 두 경우 모두 외부 조회에 명시적으로 동의한 뒤에만 요청한다.
- Actions Secret에서 `VITE_SAFE_BROWSING_API_KEY`로 주입된 값은 배포 JavaScript와 요청 헤더에서 확인 가능한 공개 키다. 키를 비밀로 간주하지 않으며 Google 요청에는 query가 아닌 `X-Goog-Api-Key` 헤더를 사용한다.
- 키를 URL·로그·Web Storage·IndexedDB·쿠키에 기록하지 않는다. 공개 시연 키는 Safe Browsing API와 실제 GitHub Pages HTTPS 원점으로 제한하고 사용량을 감시해야 한다.
- 원본 URL은 브라우저 내부에서만 정규화·해싱한다. Google에는 전체 URL이나 전체 해시가 아니라 4바이트 접두사만 전송한다. 반환된 전체 해시는 로컬 전체 해시와 정확히 비교한다.
- 분석 제외 후의 유효 URL만 대상으로 하며 중복 URL·접두사를 제거한다. 세션 캐시, 취소, 요청 상한, 강제 재검사 정책을 유지한다.
- 상태는 `KNOWN_THREAT`, `NO_KNOWN_THREAT`, `NOT_CHECKED`, `CHECK_FAILED`, `STALE`로 분리한다. 검사 완료는 실제 Google 응답을 처리한 결과만 세며 실패·미검사·STALE을 포함하지 않는다.
- 400 요청 형식, 401 인증, 403 API/웹사이트 제한·권한, 429 할당량, 5xx 서비스, 타임아웃, 네트워크/CORS를 서로 다른 오류로 보존한다. 안전한 HTTP 상태 코드만 UI에 표시하고 응답 본문은 노출하지 않는다.
- Share, 위치, 통계, 활동 분석, 3D 지구본, 카메라와 GitHub Pages base path 설정은 변경하지 않았다.

## 검증 범위

- protobuf 정상/빈/다중 위협 응답, 알 수 없는 type/attribute, 해시 길이, duration, 잘못된 JSON·protobuf·Content-Type을 단위 테스트한다.
- 400/401/403/429/500, 네트워크, 타임아웃, 사용자 취소, 부분 실패, 62 URL 전체 실패와 집계 정합성을 테스트한다.
- Mock 브라우저 E2E도 protobuf를 반환해 실제 브라우저 디코딩 경로, 전체 해시 일치, 충돌 거부, 캐시·STALE·강제 재검사를 검증한다.
- TypeScript typecheck, ESLint, 아키텍처 경계, GitHub Pages 하위 경로 프로덕션 빌드는 모두 통과했다.
- Vitest 24개 파일 426개와 Playwright 기본 17개·배포 키 미설정 1개가 통과했다. 브라우저 회귀에는 History, Globe/카메라, Analytics, Share, 대량 처리와 WebGL fallback이 포함된다.

## 남은 문제

현재 공개 GitHub Pages artifact는 수정 전 코드이므로 배포 검증은 완료되지 않았다. PR을 검토·병합한 뒤 Pages workflow 성공과 공개 URL의 HTTP 200 protobuf 처리까지 다시 확인해야 최종 배포를 PASS로 올릴 수 있다. 상세 절차와 공개 키 위험은 [SAFE_BROWSING_DEPLOYMENT.md](SAFE_BROWSING_DEPLOYMENT.md)에 기록했다.
