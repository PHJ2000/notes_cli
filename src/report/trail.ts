import type { pathsFrom, Neighbours } from "../core/connections.js";

// Runs in the report, without a filesystem or a network connection.
export function createTrail(
  notes: ReadonlyMap<string, Neighbours>,
  find: typeof pathsFrom,
  nav: (attribute: string, value: string, label: string) => string,
  escape: (value: string) => string,
) {
  const perPage = 10;
  let start = "",
    last = "",
    page = 0,
    both = false;
  let pathTo: ReturnType<typeof pathsFrom> | undefined;
  function act(action: string, current: string) {
    if (action === "previous" || action === "next") {
      page += action === "next" ? 1 : -1;
      return;
    }
    if (action === "start") start = current;
    if (action === "both") both = !both;
    if (action === "clear") {
      start = "";
      both = false;
    }
    page = 0;
    pathTo = start ? find(notes, start, both) : undefined;
  }
  function render(current: string) {
    const set = nav("trail", "start", "이 노트에서 출발");
    if (!pathTo) return `<section class="trail"><b>연결 경로</b>${set}</section>`;
    if (last !== current) page = 0;
    last = current;
    const route = pathTo(current);
    page = Math.max(0, Math.min(page, Math.ceil(route.length / perPage) - 1));
    const offset = page * perPage;
    const steps = route.slice(offset, offset + perPage).map((file, j) => {
      const i = offset + j;
      const label = i === 0 ? "출발" : notes.get(route[i - 1])!.to.includes(file) ? "정방향" : "역방향";
      const link = file === current ? `<b>${escape(file)}</b>` : nav("jump", file, file);
      return `<li><span>${label}</span>${link}</li>`;
    });
    const status =
      start === current
        ? "도착할 노트를 목록에서 고르세요."
        : route.length
          ? "가장 짧은 경로 · 링크 " + (route.length - 1) + "개"
          : both
            ? "두 노트를 잇는 경로가 없습니다."
            : "경로가 없어요. 들어오는 링크도 포함해 보세요.";
    return `<section class="trail active" aria-label="연결 경로">
      <div><p class="origin">출발 · ${nav("jump", start, start)}</p>
      <p role="status">${status}</p></div>
      ${route.length > 1 ? `<ol start="${offset + 1}">${steps.join("")}</ol>` : ""}
      ${
        route.length > perPage
          ? `<div class="trail-buttons">
        ${page > 0 ? nav("trail", "previous", "이전 경로 구간") : ""}
        <span>${page + 1} / ${Math.ceil(route.length / perPage)}</span>
        ${offset + perPage < route.length ? nav("trail", "next", "다음 경로 구간") : ""}</div>`
          : ""
      }
      <div class="trail-buttons">
        <button data-trail="both" aria-pressed="${both}">들어오는 링크 포함</button>
        ${start !== current ? set : ""}${nav("trail", "clear", "출발 해제")}
      </div>
    </section>`;
  }
  return { act, render };
}
