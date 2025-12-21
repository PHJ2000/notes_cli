# Notes CLI (Obsidian profile) v0.1

Obsidian 마크다운 vault(`.md`)을 대상으로 아래 파이프라인을 수행하는 CLI입니다.

- `scan`: 파일/메타 수집 + 파싱 + 구조화 인덱스 생성 (`.notes/index.json`)
- `lint`: 규칙 기반 문제 탐지 (`.notes/issues.json`)
- `plan`: 자동수정 가능한 항목만 patch 계획 생성 (`.notes/plan.json`)
- `apply`: 계획을 안전하게 적용 (atomic + backup + precondition)
- `index`: graph/tags 인덱스 생성 (`.notes/graph.json`, `.notes/tags.json`)

## Requirements

- Node.js >= 18

## Install / Build

```bash
npm i
npm run build
npm test
```

## Usage

```bash
# vault 초기화 (.notes 생성)
notes init --vault /path/to/vault

# 스캔(인덱스 생성)
notes scan --vault /path/to/vault

# 린트(이슈 생성)
notes lint --vault /path/to/vault

# 계획(autofix 가능한 이슈만)
notes plan --vault /path/to/vault

# 적용(파일 수정은 apply에서만)
notes apply --vault /path/to/vault

# 추가 인덱스 생성
notes index --vault /path/to/vault
```

`--format json`을 지정하면 요약을 JSON으로 stdout에 출력합니다(파일은 동일하게 생성/갱신).

## v0.1 Limitations

- Obsidian profile 고정(v0.1): wiki-link(`[[...]]`) 중심으로 파싱/해석합니다.
- Plan-then-Apply: 파일 수정은 `notes apply`에서만 발생합니다(`plan.json` 없이 변경 금지).
- 링크 자동복구는 하지 않습니다(`autofix_broken=false`, ambiguous 자동선택 없음).
- Reference-style 링크(`[text][id]`)는 내부 링크 해석에서 제외합니다.
- 대규모 포맷팅/정렬/reflow는 하지 않습니다(대상 span 치환만).
