import type { Finding } from "./data.js";

// Serialized into the report so users can make per-link decisions offline.
export function createLinkPicker(
  escape: (text: string) => string,
  nav: (attribute: string, value: string, label: string) => string,
) {
  const routes = new Map<
    string,
    { id: string; file: string; location: string; target: string; before: string; preview: string }
  >();

  function toggle(selected: Finding, index: number) {
    if (!selected.menu) return;
    const { id, options } = selected.menu;
    const option = options[index];
    if (!option) return;
    if (routes.get(id)?.target === option.target) routes.delete(id);
    else
      routes.set(id, {
        id,
        file: selected.path,
        location: placement(selected),
        before: selected.before,
        ...option,
      });
  }
  function placement(item: Finding) {
    return item.line + "행 · 본문에서 " + item.menu?.sequence + "번째 위키 링크";
  }
  function exportChoices() {
    const links = [...routes.values()].map(({ id, file, target }) => ({ id, file, target }));
    return JSON.stringify({ format: "maedeup-links/1", links }, null, 2);
  }
  function destinations(item: Finding) {
    const { menu } = item;
    if (!menu) return "";
    const picked = routes.get(menu.id);
    return `<section class="destinations"><h3>링크 목적지 선택</h3><p class="explain">${placement(item)}입니다. 목적지를 고르세요. 선택한 항목을 다시 누르면 해제됩니다.</p>
    ${menu.options.map(({ target }, i) => `<button data-destination="${i}" aria-pressed="${target === picked?.target}">${target === picked?.target ? "✓ " : ""}${escape(target)}</button>`).join("")}
    ${picked ? `<div class="delta"><p>선택한 목적지로 바꾼 모습</p><pre class="new">${escape(picked.preview)}</pre></div><button class="primary" data-routes="open">선택한 링크 ${routes.size}건 검토</button>` : ""}</section>`;
  }
  function summary() {
    return `<p>링크별로 선택한 목적지만 변경합니다. 파일별 자동 수정은 별도로 검토하세요. 이 창에서 목록을 받아도 원본은 유지됩니다.</p>
      <div class="picks">${
        [...routes.values()]
          .map(
            ({ file, id, before, preview, location }) =>
              `<div><span><b>${escape(file)}</b> · ${escape(location)}<br>${escape(before)} → ${escape(preview)}</span>${nav("forget", id, "빼기")}</div>`,
          )
          .join("") || "<p>점검 항목의 ‘목적지 선택 가능’ 필터에서 링크를 선택하세요.</p>"
      }</div>
      <div class="actions"><button id="saveLinks" class="primary" ${!routes.size ? "disabled" : ""}>링크 JSON 받기</button>
      <button id="showLinks">목적지 선택 가능 항목</button></div>
      <h3>터미널에서 다시 확인</h3>
      <p>원본을 따로 보관하세요. VAULT와 JSON 경로를 바꾸고 첫 명령으로 각 변경을 확인하세요. 두 번째 명령만 실제로 적용합니다.</p>
      <pre>notes relink --vault VAULT --selection maedeup-links.json
notes relink --vault VAULT --selection maedeup-links.json --write</pre>
      <p>복원은 notes restore ID --vault VAULT 로 먼저 확인합니다. 변경한 뒤에는 새 보고서를 만드세요. 선택 파일에는 노트 경로가 포함됩니다.</p>`;
  }

  return { routes, toggle, destinations, exportChoices, summary };
}
