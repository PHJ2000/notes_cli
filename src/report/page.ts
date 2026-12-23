import type { Snapshot } from "./data.js";
import { createReportIndex, reportCsv } from "./model.js";
import { createLinkPicker } from "./linkPicker.js";
import { boot } from "./client.js";
import { css } from "./style.js";
export function render(data: Snapshot) {
  const json = JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  const escape = (str: string) =>
    str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const colors = ["#b94143", "#c2842f", "#7258ce"];
  const errors = data.items.filter((i) => i.level === "error").length;
  const manual = data.items.filter((i) => !i.repair).length;
  const gaps = data.notes.filter((n) => !n.to.length && !n.from.length).length;
  return `<!doctype html><html lang="ko">
 <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <meta name="referrer" content="no-referrer">
 <title>매듭 · ${escape(data.name)} 검토 보고서</title><style>${css}</style></head>
 <body>
 <header><div class="wrap"><strong class="logo"><svg aria-hidden="true" viewBox="0 0 36 36"><g fill="none" stroke-width="5" transform="rotate(-45 18 18)"><rect x="1" y="11" width="21" height="14" rx="7" stroke="#8969e7"/><rect x="14" y="11" width="21" height="14" rx="7" stroke="#4f369f"/></g></svg>매듭</strong>
 <span class="crumb">보관함 점검</span>
 <span class="spacer"></span><button id="help" type="button">사용 안내</button>
 <button id="basket" class="primary" type="button">수정 목록 <span class="quantity">0</span></button></div></header>
 <main class="wrap">
 <div class="intro"><div><div class="eyebrow">검토 보고서</div><h1>${escape(data.name)}</h1>
 <p>노트 <b>${data.notes.length}</b>개 · 연결 <b>${data.edges}</b>개 · 수정 가능한 파일 <b>${data.edits}</b>개</p></div>
 <div class="actions"><button id="routes" hidden>링크 선택 0</button><button id="csv">목록 CSV ↓</button></div></div>
 <div class="metrics">
 <div class="metric main"><span>전체 점검 항목</span><strong>${data.items.length}</strong>
 <div class="stack" aria-hidden="true">${[errors, manual - errors, data.items.length - manual].map((n, i) => `<i style="flex:${n};background:${colors[i]}"></i>`).join("")}</div></div>
 <button data-goto="error" class="metric"><span><i></i>오류</span><strong>${errors}</strong><small>직접 확인 ↗</small></button>
 <button data-goto="repair" class="metric"><span><i></i>수정 후보</span><strong>${data.items.length - manual}</strong><small>변경 비교 ↗</small></button>
 <button data-goto="solo" class="metric"><span><i></i>연결 없는 노트</span><strong>${gaps}</strong><small>지도에서 보기 ↗</small></button>
 </div>
 <nav aria-label="보기"><button data-view="issues">점검 항목</button><button data-view="notes">연결 지도</button><button data-view="tags">태그 탐색</button></nav>
 <div class="filters" role="search">
 <label class="query"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" aria-label="보고서 검색" id="query" placeholder="경로, 태그, 규칙 검색" maxlength="200"></label>
 <select aria-label="점검 유형" id="kind"></select><select aria-label="분류" id="rule"></select><button id="reset">초기화</button></div>
 <noscript>보고서의 필터와 비교에는 자바스크립트가 필요합니다. 터미널에서 notes lint --format json 명령으로도 확인할 수 있습니다.</noscript>
 <div class="results"><span role="status" id="found"></span><button id="bulk">검색된 수정 파일 선택</button></div>
 <div class="columns"><div class="left"><div id="list"></div><div id="pager"></div></div>
 <aside id="inspector" aria-label="선택한 항목" tabindex="-1"></aside></div>
 <footer>매듭 1.0 · 오프라인 보고서 · 노트 경로와 글 일부가 들어 있어요. 외부 공유에 주의하세요.</footer>
 </main>
 <dialog aria-labelledby="heading"><div class="modal-top"><h2 id="heading">수정 목록</h2><button id="close">닫기</button></div><div id="body"></div></dialog>
 <script type="application/json" id="data">${json}</script>
 <script>(${boot.toString()})(${createReportIndex.toString()}, ${reportCsv.toString()}, ${createLinkPicker.toString()})</script></body></html>`;
}
