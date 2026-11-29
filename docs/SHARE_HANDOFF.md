# Share 통합 상태

## 현재 상태

Share는 익명 집계 전용 v1 형식으로 구현되어 있습니다. `SharePanel.vue`는 압축 URL, QR PNG, 결과 PNG, 미리보기와 fragment 복원을 제공합니다. 복원 링크는 원본 방문기록이나 전체 3D 궤적을 재구성하지 않습니다.

기존 분석, 기간 비교, 활동 패턴, 개인정보 점검, 지구본 표시는 그대로 유지됩니다. `docs/SHARING.md`의 과거 전체 궤적 v1/v2 설명은 현재 집계 전용 v1 wire format과 다르므로 역사 기록으로만 읽어야 합니다.

## 맡길 범위와 연결점

통합 연결점은 다음과 같습니다.

- `src/features/share/types.ts`의 `ShareInput`은 집계 전용 입력 계약이고 `ShareArtifacts`는 생성된 URL과 두 PNG Blob을 반환합니다.
- `SharePanel`의 `input`은 다이얼로그가 닫혀 있거나 로컬 분석이 없으면 `null`입니다. 로컬 분석에서 열렸을 때만 App이 만든 입력을 받습니다.
- App이 native dialog를 열고 닫으며, `buildShareInput(...)` 결과만 패널에 전달합니다. 헤더의 **결과 공유**와 개인정보 점검의 **공유 전 검토**가 같은 패널을 엽니다.
- `src/features/share/index.ts`가 모듈 진입점입니다. App 최초 진입의 fragment에 `v` 또는 `d`가 있으면 같은 다이얼로그를 열고, 크기 제한·Deflate 해제 제한·strict schema를 통과한 요약만 복원합니다.
- Security가 URL 마스킹과 분석 제외, 공유 전용 제외를 모두 소유합니다. Share는 원본 URL, 제목, 토큰, 비밀번호, IP, hostname, domain, 개별 세션 시각을 받거나 다시 검사하면 안 됩니다.
- `buildShareInput`은 두 코퍼스가 이미 두 제외 정책을 거친 뒤에만 호출됩니다. 허용된 집계 필드를 명시적으로 복사합니다. 국가 분포는 고유 사이트 수이고 비교 요약의 국가는 이벤트 수입니다. 순위는 익명 집계만 사용합니다.

## 구현 결과

요약 URL은 현재 HTTP(S) origin과 pathname을 사용해 GitHub Pages 프로젝트 경로를 보존하고 query·기존 hash·URL credential은 제거합니다. QR은 데이터 길이에 맞춰 가능한 가장 높은 오류 정정 수준으로 PNG를 생성합니다. 결과 카드는 Canvas PNG이며, 복원 화면에서도 저장할 수 있습니다. 손상·초과 크기·알 수 없는 버전·스키마 위반은 사용자에게 오류로 표시됩니다.

`ShareArtifacts.url`은 Deflate + Base64URL 집계 링크이며 `qrPng`와 `resultPng`는 각각 QR 및 결과 이미지의 `Blob`입니다. 공유 데이터에는 원본 URL·제목·토큰·비밀번호·IP·hostname·domain·개별 방문 시각이 없습니다.

표현도 다음 한계를 지켜야 합니다.

- 기간은 UTC 일 단위이고 `endDayExclusive`는 포함하지 않습니다. 입력 기간이 비어 있으면 `null`입니다.
- 비교는 독립 비교 코퍼스입니다. 활동 수치는 이벤트 수이며 체류시간, 생산성, 실제 사용시간이 아닙니다.
- 외부 평판 검사기나 스캐너는 연결하지 않습니다.
- 기존 modal 스타일을 재사용합니다. 새 레이아웃을 만들지 않습니다.

## 통합 전 실행할 명령

```sh
bun run typecheck
bun run lint
bun run test
bun run test:e2e
bun run build
```

통합 브랜치에서는 위 검사와 실제 브라우저의 생성·복원·다운로드를 모두 통과한 뒤에만 main에 병합합니다.
