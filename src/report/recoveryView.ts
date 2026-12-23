import type { Finding, backupLabels, currentLabels } from "../core/recovery.js";
import type { Delta } from "./difference.js";

export type RecoveryPage = {
  items: (Finding & { delta: Delta })[];
  backup: typeof backupLabels;
  current: typeof currentLabels;
};

export const recoveryStyle = `
#search{flex:1;min-width:min(230px,100%)}
#view{max-width:100%}
details{background:white;border:1px solid var(--line);border-radius:13px;margin-bottom:12px;padding:0 clamp(12px,2vw,24px)}
summary{padding:18px 0;font-size:1.04rem;font-weight:650}
summary .badge{margin-right:10px;vertical-align:2px}
details p{margin-bottom:16px;color:var(--sub)}
.changed{display:grid;grid-template-columns:5.8em minmax(0,1fr) 3em;padding:10px;gap:8px;font: .94rem/1.6 ui-monospace,"Noto Sans Mono",monospace;align-items:baseline;margin-bottom:2px}
.changed b,.changed small{font-weight:600;font-family:system-ui,sans-serif;font-variant-numeric:tabular-nums}
.changed code{color:var(--ink);white-space:pre-wrap;unicode-bidi:plaintext;tab-size:2;word-break:break-word}
.changed small{text-align:right}
.changed:last-child{margin-bottom:16px}
.original{background:#fff0f0;color:#972439}
.live{background:#e8f7ef;color:#136858}
.warn{padding:12px 16px;border-radius:9px;background:#ffefcd;color:#76440c;margin:15px 0}
.guide{padding:20px 0}.guide p{margin-top:6px;color:var(--sub)}
@media(max-width:570px){.changed{grid-template-columns:1fr auto;gap:4px}.changed code{grid-row:2;grid-column:1/-1}#view{width:100%}}
`;
export function recoveryView() {
  const byId = (id: string) => document.getElementById(id)!;
  const data: RecoveryPage = JSON.parse(byId("data").textContent!);
  const query = byId("search") as HTMLInputElement;
  const view = byId("view") as HTMLSelectElement;
  const prev = byId("prev") as HTMLButtonElement;
  const next = byId("next") as HTMLButtonElement;
  const el = (tag: string, text = "", className = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const key = (s: string) => s.normalize("NFC").toLowerCase();
  const size = 12;
  let page = 0;
  function render() {
    const search = key(query.value.trim());
    const matches = data.items.filter(
      ({ file, current, delta }) =>
        key(file).includes(search) &&
        (view.value === "all" ||
          view.value === current ||
          (view.value === "unavailable" && delta.unavailable)),
    );
    const list = byId("changes");
    list.replaceChildren();
    byId("found").textContent = matches.length
      ? `${matches.length}개 노트 · 제목을 눌러 차이를 확인하세요.`
      : "조건에 맞는 노트가 없습니다.";
    byId("pager").hidden = matches.length <= size;
    prev.disabled = page === 0;
    next.disabled = (page + 1) * size >= matches.length;
    byId("number").textContent = `${page + 1} / ${Math.max(1, Math.ceil(matches.length / size))}`;
    for (const [i, item] of matches.slice(page * size, page * size + size).entries()) {
      const { file, backup, current, delta } = item;
      const detail = document.createElement("details");
      const title = el("summary");
      const badge = backup === "valid" ? data.current[current] : "백업 " + data.backup[backup];
      title.append(
        el(
          "span",
          badge,
          "badge " + (delta.unavailable ? "error" : current === "edited" ? "review" : "ready"),
        ),
        el("bdi", file),
      );
      detail.open = i === 0;
      detail.append(title);
      const info = [`백업 ${data.backup[backup]}`, `현재 ${data.current[current]}`];
      if (delta.bom) info.push(delta.bom);
      if (delta.unavailable) info.push(delta.unavailable);
      else if (delta.rows.length) info.push(`원본 −${delta.removed}줄`, `현재 +${delta.added}줄`);
      else if (!delta.bom) info.push("내용이 같습니다.");
      detail.append(el("p", info.join(" · ")));
      if (delta.clipped)
        detail.append(el("p", "일부만 표시합니다. 양쪽 각각 최대 60줄, 한 줄에 240자까지 보입니다.", "warn"));
      for (const { side, line, text, eol } of delta.rows) {
        const row = el("div", "", "changed " + side);
        row.append(
          el("b", (side === "original" ? "− 원본 " : "+ 현재 ") + line),
          el("code", text),
          el("small", eol),
        );
        detail.append(row);
      }
      list.append(detail);
    }
  }
  function change(offset: number) {
    page += offset;
    render();
    byId("changes").querySelector("summary")?.focus();
    byId("found").scrollIntoView({ block: "start" });
  }
  prev.onclick = () => change(-1);
  next.onclick = () => change(1);
  query.oninput = view.onchange = () => {
    page = 0;
    render();
  };
  render();
}
