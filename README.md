# 매듭 1.0 · Notes CLI

Markdown 보관함의 **끊긴 링크, 같은 이름의 노트, 빠진 첨부와 흩어진 태그**를 찾아보세요. 브라우저에서 변경 전후를 비교하고 파일별로 선택할 수 있습니다. 점검과 수정, 복원은 모두 로컬에서 실행됩니다.

기존 [Notes CLI v0.1 구현](https://github.com/PHJ2000/notes_cli/tree/feat/notes-cli-v0.1)의 Obsidian 프로필과 명령을 이어 개발했습니다.

## 예제로 시작하기

소스에서 빌드하려면 Node.js 22.12 이상인 22.x, 24.x 또는 26.x와 npm이 필요합니다.

```sh
npm ci --ignore-scripts
npm run build
node release/notes.mjs review --vault 'examples/해안 산책 노트' --out first.html
```

`first.html`을 브라우저로 엽니다. 한글 예제는 노트 11편으로 구성됩니다. 같은 제목의 글 두 편, 잘못된 소제목, 빠진 사진과 연결되지 않은 노트를 일부러 넣었습니다. 기본 검사에서 오류 5건이 보이면 정상입니다.

- **점검 항목**에서 줄 번호, 변경 전후, 같은 파일의 다른 수정 후보를 확인합니다.
- **연결 지도**는 선택한 노트의 이웃을 최대 8개까지 그립니다. 전체 연결은 아래 목록에서 찾아갑니다. **태그 탐색**은 본문과 머리말의 태그를 합쳐 봅니다.
- **목록 CSV**는 현재 필터의 모든 행을 포함합니다. **수정 목록**은 검토한 파일 경로와 계획 ID만 있는 JSON으로 저장합니다. 페이지를 닫으면 선택은 사라집니다.
- `--out`은 새로운 HTML에만 씁니다. 보관함을 그대로 두려면 바깥 경로를 지정하세요. 생략하면 `.notes/review.html`을 갱신합니다. 보고서를 여는 것만으로 노트는 바뀌지 않습니다.

빌드 결과인 `notes.mjs`에는 실행에 필요한 모듈과 라이선스 고지가 들어 있습니다. 내려받은 파일에 `node notes.mjs`를 쓰거나, Linux x86-64 패키지의 경우 압축을 푼 폴더에서 `./notes`를 쓰세요. 아래 예시의 `node release/notes.mjs` 부분을 바꾸면 됩니다.

## 실제 보관함에서 검토하고 적용하기

먼저 **원본을 별도 위치에 백업**하고 편집기와 동기화 프로그램의 쓰기를 잠시 멈추세요. 신뢰하는 로컬 보관함에서만 실행하세요. 예시의 경로는 내 폴더로 바꿉니다. 명령 사이에 작업 디렉터리와 `--vault` 표기를 유지하세요.

```sh
node release/notes.mjs review --vault './노트' --out check.html
# 브라우저에서 check.html을 열어 파일을 선택하고 maedeup.json을 받습니다.
node release/notes.mjs plan --vault './노트'
node release/notes.mjs apply --vault './노트' --selection ./maedeup.json --dry-run
# 목록이 맞으면 실제로 적용합니다.
node release/notes.mjs apply --vault './노트' --selection ./maedeup.json
```

- `--selection` 대신 `--file '읽기/목록.md' '오늘.md'`로 지정할 수 있습니다. **선택 옵션이 없는 apply는 전체 계획을 적용합니다.**
- 선택 단위는 파일입니다. 그 파일의 자동 수정 가능한 변경이 함께 적용됩니다. 직접 확인으로 남긴 항목은 수정하지 않습니다. 내용이 긴 변경은 보고서에서 앞 480자 이내로 줄여 표시합니다. 정확한 치환은 `.notes/plan.json`에서 볼 수 있습니다.
- `plan`은 낡은 검사 데이터를 재사용하지 않습니다. `apply`는 현재 내용에서 계획을 다시 계산하고 저장된 계획을 대조합니다. 대상 파일의 UTF-8 경계와 내용 해시, 변경 후 YAML을 확인합니다. 계획이 달라졌다면 다시 보고서를 만들고 검토합니다.
- 모든 대상의 백업을 먼저 확인한 뒤 같은 디렉터리의 임시 파일로 하나씩 교체합니다. 중도 실패 시 이미 교체한 파일을 역순으로 되돌립니다. 외부 편집이 확인된 파일은 덮어쓰지 않습니다. 여러 파일의 교체가 한 번에 이뤄지지는 않습니다. 검사 직후 발생한 외부 변경, 정전, 디스크 장애, 네트워크 드라이브나 비표준 파일시스템에서는 별도 복구가 필요할 수 있습니다. POSIX 권한 비트, UTF-8 BOM, 마지막 개행과 일반적인 LF·CRLF를 보존합니다. 소유자, ACL, 확장 속성이나 모든 시각 정보의 보존은 보장하지 않습니다.

## 복원하기

```sh
node release/notes.mjs history --vault './노트'
node release/notes.mjs restore ID --vault './노트'
node release/notes.mjs restore ID --vault './노트' --write
```

`ID`는 적용 결과나 `history`의 전체 작업 ID입니다. 미리보기에서 대상 목록을 확인합니다. **실제 쓰기는 마지막 명령에서만** 일어납니다. 보관함별 쓰기 잠금, 백업 원본과 적용 직후의 SHA-256 대조를 사용합니다. 원본으로 돌아온 파일은 건너뜁니다. 적용 후 추가 편집된 파일이나 손상된 백업을 발견하면 복원 시작 전에 중지합니다.

`.notes/history`의 상태는 `pending`(진행 중), `applied`(적용), `interrupted`(중단), `restored`(복원)입니다. 같은 계획을 다시 적용하면 같은 ID와 원본 백업을 사용합니다. 강제 종료로 `.notes/write.lock`이 남았다면 PID와 진행 중인 작업을 확인하고 보관함과 `.notes`를 별도로 복사한 후, 이전 실행이 끝났을 때만 잠금 파일을 옮기세요. `history`와 `restore ID`로 상태를 확인합니다. 해시 대조는 손상과 버전 차이를 확인하기 위한 것이며 서명이나 접근 제어 기능이 아닙니다.

### 이후 편집한 내용과 백업 원본을 둘 다 보관하기

작업 ID에 포함된 모든 파일을 먼저 검사합니다. 다음 명령은 쓰지 않습니다.

```sh
node release/notes.mjs restore ID --vault './노트' --inspect
node release/notes.mjs restore ID --vault './노트' --inspect --format json
```

- 백업을 원본 SHA-256과 대조하고 현재 노트를 원본, 적용 직후, 추가 편집, 없음, 확인 불가로 구분합니다. 잠금이 있으면 표시만 합니다. `canRestore`는 검사 시점의 내용과 잠금 상태를 나타냅니다. 실제 복원은 다시 검증합니다.
- `canCopy`가 참이면 전체 백업을 사본으로 꺼낼 수 있습니다. 이 값은 저장 공간과 대상 폴더 권한까지 보장하지 않습니다. 손상된 백업이 있으면 정상인 파일만 `--file`로 지정하세요. 원래 위치에 쓰는 복원에는 `--file`을 허용하지 않습니다.
- 아래 `./원본보관`은 직접 준비한 **보관함 밖의 기존 폴더**입니다. 첫 명령은 미리보기입니다. 둘째 명령은 선택한 Markdown 원본을 새 하위 폴더에 복사합니다. `--file`을 생략하면 해당 작업의 모든 원본을 복사합니다.

```sh
node release/notes.mjs restore ID --vault './노트' --copy-to './원본보관'
node release/notes.mjs restore ID --vault './노트' --copy-to './원본보관' --file '읽기/하루 기록.md' --write
```

사본은 원래 상대 경로와 바이트를 유지하며 매번 새 폴더에 저장됩니다. 현재 노트와 복원 기록은 바뀌지 않습니다. 원본 백업과 사본은 평문입니다. 쓰기가 중단되어 `.incomplete`가 남은 폴더는 사용하지 마세요. 문제를 해소한 뒤 같은 명령을 다시 실행해 새 사본을 확인하세요.

## 명령과 파일

| 명령 | 결과 |
| --- | --- |
| `init` | 기존 보관함의 `.notes` 준비 |
| `scan` | `index.json`에 경로, 메타데이터, 태그, 제목, 링크 및 첨부 기록 |
| `lint` | `issues.json`에 오류와 경고 기록 |
| `review` | 독립 실행형 HTML 보고서 생성 |
| `plan` | `issues.json`과 `plan.json` 갱신 |
| `apply` | 검증과 원본 백업 후 수정. `--dry-run`은 쓰기 생략 |
| `history`, `restore` | 백업 확인 및 복원 |
| `index` | `graph.json`과 머리말 기반 `tags.json` 갱신 |

`--format json`은 명령 결과 요약을 표준 출력에 기록합니다. 오류가 발견된 검사도 검사를 마치면 종료 코드가 0입니다. 실행 실패는 0이 아닌 코드로 끝납니다. `review --format json`의 `errors`를 사용하면 검사 결과를 구분할 수 있습니다.

## 인식 범위

- 위키 링크와 별칭, 같은 글의 소제목, 마크다운 `.md` 링크, URL 인코딩된 상대 경로를 지원합니다. 참조식 링크와 블록 ID, 플러그인 문법, 외부 URL은 대상 노트로 추측하지 않습니다. 파일 이동·삭제, 누락 링크 자동 연결과 외부 주소 확인은 하지 않습니다.
- 잘못된 YAML, 앵커·별칭, 중복 속성, 문자열 목록이 아닌 태그는 수동으로 검토합니다. 마크다운 전체 문법을 해석하지 않으므로 혼합 HTML, 복잡한 중첩이나 여러 줄 인라인 코드 등은 검토가 필요합니다.
- `notes.toml` 예시는 [한글 보관함](examples/해안%20산책%20노트/notes.toml)을 참고하세요. 프로젝트의 상대 글로브, 첨부 폴더, 태그 별칭과 소제목 검사를 설정할 수 있습니다. 프로필은 obsidian, 태그는 소문자와 하이픈 기준입니다.
- UTF-8 Markdown 파일당 8 MiB, 전체 최대 20,000개·256 MiB이며 폴더 항목 150,000개, YAML 머리말 256 Ki 문자와 생성 파일 96 MiB 한도가 있습니다. 실제 처리 가능량은 메모리와 링크 밀도에 따라 달라집니다. 연결된 디렉터리와 심볼릭 링크, `.git`, `.notes`, `.obsidian`, `.trash`와 `node_modules`를 제외합니다. 하드링크는 처리하지 않습니다.
- `.notes`와 백업에는 노트 내용이 평문으로 들어갑니다. HTML에는 상대 경로, 제목, 태그, 링크 관련 정보와 변경 구절이 포함됩니다. 공유하거나 Git에 커밋하지 않도록 확인하세요.

## 개발과 배포 검증

`src/core/parser.ts`에서 머리말, 보호 구간, 링크와 태그 순으로 해석합니다. `src/core/markdown`에서는 자바스크립트 문자열 기준으로 범위를 다루며, 외부로 반환하는 위치는 BOM을 제외한 UTF-8 바이트 기준입니다. URL이나 짧은 주석 뒤에 나온 한 줄 인라인 코드도 수정에서 제외합니다. `test/unit_parser.spec.ts`에서 이모지, 한글과 두 종류의 줄바꿈을 함께 비교합니다.

`src/report/model.ts`는 필터, 검색 색인과 CSV 생성, `client.ts`는 화면 표시와 선택 동작을 담당합니다. 오프라인 보고서에는 필요한 함수가 직접 포함되므로 실행 시 외부 모듈이 필요 없습니다. 보고서 로직 변경 시 빌드한 CLI로 브라우저 검사를 실행하세요.

```sh
npm run build
npm test
npm audit
npx playwright install chromium firefox webkit
AXE=yes npm run browser
ENGINE=firefox npm run browser
ENGINE=webkit npm run browser
```

기존 v0.1의 바이트 단위 비교에는 BOM·CRLF가 있는 시험 자료가 있습니다. 줄바꿈을 자동 변경하지 마세요. 프로그램 테스트는 임시 보관함만 수정합니다. 브라우저 테스트는 빌드한 모듈을 독립 폴더에 복사한 뒤 보고서, CSV·검토 목록 다운로드, 선택 적용과 복원을 검증합니다.

Linux x86-64 패키지는 Node.js 26과 GNU tar를 설치하고 `sh scripts/linux.sh`로 만듭니다. 설치 경로에 라이선스가 없으면 공식 배포판의 LICENSE 경로를 `NODE_LICENSE`로 지정하세요. [Node.js 단일 실행 파일 문서](https://nodejs.org/api/single-executable-applications.html)에 따라 동일 플랫폼용 바이너리를 만들고 Node.js와 모듈 고지를 함께 묶습니다.
