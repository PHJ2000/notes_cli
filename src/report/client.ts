import type { Snapshot, Finding, Card } from "./data.js";

// Embedded as a plain script. All untrusted text is read as JSON and escaped at the DOM boundary.
export function boot() {
  type Tag = { tag: string; paths: string[] };
  type Row = Tag | Card | Finding;
  type View = "notes" | "issues" | "tags";
  const get = (id: string) => document.getElementById(id)!;
  const input = get("query") as HTMLInputElement;
  const kind = get("kind") as HTMLSelectElement;
  const rule = get("rule") as HTMLSelectElement;
  const dialog = document.querySelector("dialog")!;
  const data: Snapshot = JSON.parse(get("data").textContent!);
  const escape = (s: string) =>
    s.replace(/[<>"&']/g, (c) => ({ '"': "&quot;", "'": "&#39;", "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  const labels: Record<string, string> = { TAG: "태그", FM: "머리말", LNK: "링크", NAM: "이름", AST: "첨부" };
  const notes = new Map(data.notes.map((note) => [note.path, note]));
  const allTags = new Map<string, Tag>();
  const repairs = new Map<string, Finding[]>();
  const problems = new Map<string, Finding[]>();
  for (const n of data.notes)
    for (const tag of n.tags) {
      if (!allTags.has(tag)) allTags.set(tag, { tag, paths: [] });
      allTags.get(tag)!.paths.push(n.path);
    }
  for (const issue of data.items) {
    if (!problems.has(issue.path)) problems.set(issue.path, []);
    problems.get(issue.path)!.push(issue);
    if (issue.repair) {
      if (!repairs.has(issue.path)) repairs.set(issue.path, []);
      repairs.get(issue.path)!.push(issue);
    }
  }
  const tags = [...allTags.values()].sort(
    (a, b) => b.paths.length - a.paths.length || a.tag.localeCompare(b.tag, "ko"),
  );
  const ordered = [...data.notes].sort((a, b) => b.to.length + b.from.length - a.to.length - a.from.length);
  const folders = [
    ...new Set(data.notes.map((n) => (n.path.includes("/") ? n.path.split("/")[0]! : "[최상위]"))),
  ].sort();
  const chosen = new Set<string>();
  const per = 12;
  let focusPath = "";
  let view: View = "issues",
    page = 0,
    visible: Row[] = [],
    selected: Row | undefined;
  const modes = {
    issues: {
      all: "전체 항목",
      error: "오류",
      repair: "수정 후보",
      manual: "직접 확인",
      chosen: "선택한 파일",
    },
    notes: {
      all: "모든 노트",
      solo: "연결 없음",
      some: "연결 있음",
      repair: "수정 가능",
      chosen: "선택한 파일",
    },
    tags: { all: "모든 태그", single: "노트 한 개", many: "노트 두 개 이상" },
  };
  const options = (values: Record<string, string>) =>
    Object.entries(values)
      .map(([v, name]) => `<option value="${escape(v)}">${escape(name)}</option>`)
      .join("");
  function change(to: View, filter = "all", term = "") {
    focusPath = "";
    view = to;
    input.value = term;
    page = 0;
    kind.innerHTML = options(modes[to]);
    kind.value = filter;
    rule.hidden = to === "tags";
    rule.innerHTML = options(
      to === "notes"
        ? { all: "전체 폴더", ...Object.fromEntries(folders.map((f, i) => ["f" + i, f])) }
        : { all: "전체 분류", ...labels },
    );
    for (const el of document.querySelectorAll<HTMLButtonElement>("[data-view]"))
      el.setAttribute("aria-pressed", String(el.dataset.view === view));
    render();
  }
  const reduce = (s: string) => s.normalize("NFC").toLocaleLowerCase();
  function filtered() {
    const terms = reduce(input.value).trim().split(/\s+/).filter(Boolean);
    const type = kind.value,
      key = rule.value;
    const pool: Row[] = view === "issues" ? data.items : view === "notes" ? ordered : tags;
    return pool.filter((item) => {
      let tokens: string[];
      if ("tag" in item) {
        if ((type === "single" && item.paths.length !== 1) || (type === "many" && item.paths.length < 2))
          return false;
        tokens = [item.tag, ...item.paths];
      } else {
        const note = notes.get(item.path);
        if (type === "chosen" && !chosen.has(item.path)) return false;
        if ("rule" in item) {
          if (focusPath && item.path !== focusPath) return false;
          if (key !== "all" && !item.rule.startsWith(key + "-")) return false;
          if (
            (type === "repair" && !item.repair) ||
            (type === "manual" && item.repair) ||
            (type === "error" && item.level !== "error")
          )
            return false;
          tokens = [
            item.path,
            item.label,
            item.before,
            item.after,
            item.info,
            item.rule,
            note?.title ?? "",
            ...(note?.tags ?? []),
          ];
        } else {
          const connected = item.from.length + item.to.length > 0;
          const folder = item.path.includes("/") ? item.path.split("/")[0] : "[최상위]";
          if (key !== "all" && folders[Number(key.slice(1))] !== folder) return false;
          if (
            (type === "solo" && connected) ||
            (type === "some" && !connected) ||
            (type === "repair" && !repairs.has(item.path))
          )
            return false;
          tokens = [item.title, item.path, ...item.tags];
        }
      }
      if (!terms.length) return true;
      const text = reduce(tokens.join(" "));
      return terms.every((term) => text.includes(term));
    });
  }
  const badge = (item: Finding) =>
    item.repair
      ? '<span class="badge ready">수정 후보</span>'
      : item.level === "error"
        ? '<span class="badge error">오류</span>'
        : '<span class="badge review">직접 확인</span>';
  const nav = (attr: string, value: string, label: string) =>
    `<button data-${attr}="${escape(value)}">${escape(label)}</button>`;
  function row(item: Row, i: number) {
    let left: string, right: string, head: string, tail: string;
    if ("tag" in item) {
      left = '<span class="icon">#</span>';
      head = "#" + escape(item.tag);
      tail =
        '<span class="bar"><i style="width:' +
        Math.max(2, (item.paths.length / (tags[0]?.paths.length || 1)) * 100) +
        '%"></i></span>';
      right = item.paths.length + "개 노트";
    } else {
      const checked = chosen.has(item.path);
      tail = escape(item.path);
      if ("rule" in item) {
        left = badge(item);
        head = escape(item.label);
        if (item.line) tail += " · " + item.line + "행";
        right = item.rule;
      } else {
        left = '<span class="icon">◎</span>';
        head = escape(item.title);
        right = "들어옴 " + item.from.length + " · 나감 " + item.to.length;
      }
      if (checked) head += '<strong class="chosen">✓ 선택</strong>';
    }
    return `<button class="row" data-pick="${i}" aria-pressed="${selected === item}">${left}<span class="summary"><b>${head}</b><span>${tail}</span></span><span class="hint">${right}</span></button>`;
  }
  const pathLink = (path: string) => nav("jump", path, path);
  function chooseButton(path: string) {
    const items = repairs.get(path) ?? [];
    if (!items.length) return "";
    const has = chosen.has(path);
    return `<button data-choose="${escape(path)}" class="${has ? "remove" : "primary"} wide">${has ? "이 파일 선택 해제" : "이 파일의 수정 " + items.length + "건 선택"}</button>`;
  }
  function compare(item: Finding) {
    if (!item.repair && !item.before) return "";
    return `<div class="delta"><p>${item.repair ? "변경 전" : "표시된 구간"}</p><pre>${escape(item.before) || "새로 추가"}</pre>
  ${item.repair ? `<p>변경 후</p><pre class="new">${escape(item.after)}</pre>` : ""}</div>`;
  }
  function related(paths: string[]) {
    return `<div class="links">${paths.map(pathLink).join("") || "<p>해당 노트가 없습니다.</p>"}</div>`;
  }
  function inspector(item: Row | undefined) {
    if (!item) return '<p class="empty">표시할 항목이 없습니다.</p>';
    if ("tag" in item)
      return `<p class="kicker">태그 · ${item.paths.length}개 노트</p><h2>#${escape(item.tag)}</h2>${related(item.paths)}`;
    const changes = repairs.get(item.path) ?? [];
    const others = changes.filter((c) => c !== item);
    const batch = others.length
      ? `<details><summary>같은 파일의 수정 후보 ${others.length}건</summary>${others.map((o) => "<h3>" + escape(o.label) + "</h3>" + compare(o)).join("")}</details>`
      : "";
    if ("rule" in item) {
      return `<div class="line">${badge(item)}<code>${item.rule}</code></div>
     <h2>${escape(item.label)}</h2><p class="explain">${escape(item.info)}</p>
     <h3>위치${item.line ? " · " + item.line + "행" : ""}</h3>
     ${notes.has(item.path) ? pathLink(item.path) : "<p>" + escape(item.path) + "</p>"}
     ${compare(item)}
     ${item.candidates.length ? "<h3>확인할 노트</h3>" + related(item.candidates) : ""}
     ${batch}
     ${item.repair ? chooseButton(item.path) : '<p class="manual">이 항목은 자동으로 바꾸지 않습니다.</p>'}`;
    }
    const count = problems.get(item.path)?.length ?? 0;
    return `<p class="kicker">노트</p><h2>${escape(item.title)}</h2><p class="explain">${escape(item.path)}</p>
   ${map(item)}
   <div class="tags">${item.tags.map((t) => nav("tag", t, "#" + t)).join("")}</div>
   ${count ? nav("issues", item.path, "관련 점검 항목 " + count + "개 보기") : ""}
   <h3>들어오는 연결 · ${item.from.length}</h3>${related(item.from)}
   <h3>나가는 연결 · ${item.to.length}</h3>${related(item.to)}
   ${batch}${chooseButton(item.path)}`;
  }
  function map(item: Card) {
    const peers = [...new Set([...item.from, ...item.to])].filter((p) => p !== item.path);
    if (!peers.length) return '<p class="empty">다른 노트와 연결되지 않았어요.</p>';
    const around = peers.slice(0, 8);
    let edges = "",
      nodes = "";
    around.forEach((p, i) => {
      const phi = (2 * Math.PI * i) / around.length - Math.PI / 2;
      const x = 164 + Math.cos(phi) * 116,
        y = 116 + Math.sin(phi) * 81;
      const label = notes.get(p)?.title || p;
      const short = Array.from(label);
      edges += `<path d="M164 116L${x.toFixed(1)} ${y.toFixed(1)}" stroke="${item.to.includes(p) ? "#7354cf" : "#399384"}" stroke-width="2" />`;
      nodes += `<g transform="translate(${x} ${y})"><circle r="6" fill="#554784"/><text y="${y < 100 ? -12 : 19}" stroke="#f6f6fb" stroke-width="4" paint-order="stroke">${escape(short.slice(0, 7).join("") + (short.length > 7 ? "…" : ""))}</text></g>`;
    });
    return `<figure><svg viewBox="0 0 328 235" aria-hidden="true"><g>${edges}</g>${nodes}<circle cx="164" cy="116" r="23" fill="#6046b8"/><text x="164" y="120" fill="white">현재</text></svg>
   <figcaption>들어옴 · 초록&nbsp; / &nbsp;나감·양방향 · 보라${peers.length > 8 ? " · 첫 8개" : ""}</figcaption></figure>`;
  }
  function matching() {
    return new Set(
      visible.flatMap((item) =>
        !("tag" in item) && repairs.has(item.path) && (!("rule" in item) || item.repair) ? [item.path] : [],
      ),
    );
  }
  function render(target?: Row) {
    visible = filtered();
    if (target && visible.includes(target)) page = Math.floor(visible.indexOf(target) / per);
    page = Math.max(0, Math.min(page, Math.ceil(visible.length / per) - 1));
    const start = page * per;
    selected = target && visible.includes(target) ? target : visible[start];
    const rows = visible.slice(start, start + per);
    get("list").innerHTML =
      rows.map((v, i) => row(v, i + start)).join("") ||
      '<p class="empty">맞는 항목이 없습니다. 검색어나 분류를 바꿔 보세요.</p>';
    get("pager").innerHTML =
      visible.length > per
        ? `<button id="prev" ${page === 0 ? "disabled" : ""}>이전</button><span>${page + 1} / ${Math.ceil(visible.length / per)}</span><button id="next" ${start + per >= visible.length ? "disabled" : ""}>다음</button>`
        : "";
    get("inspector").innerHTML = '<button id="return">↑ 목록으로</button>' + inspector(selected);
    get("inspector").scrollTop = 0;
    get("found").textContent =
      visible.length.toLocaleString("ko-KR") +
      "개" +
      (visible.length ? " 중 " + (start + 1) + "–" + (start + rows.length) + " 표시" : "");
    get("bulk").hidden = matching().size === 0;
    get("bulk").textContent = "검색된 수정 파일 " + matching().size + "개 선택";
    document.querySelector(".quantity")!.textContent = String(chosen.size);
    (get("csv") as HTMLButtonElement).disabled = !visible.length;
  }
  function reveal() {
    if (matchMedia("(max-width: 860px)").matches) {
      get("inspector").focus({ preventScroll: true });
      get("inspector").scrollIntoView({ block: "start" });
    }
  }
  function jump(to: View, item?: Row, term = "") {
    change(to, "all", term);
    render(item);
    get("found").scrollIntoView({ block: "start" });
    reveal();
  }
  function download(name: string, mime: string, text: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const clean = (s: string | number | null) => {
    const text = String(s ?? "");
    return (
      '"' +
      (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\r\n\t]/.test(text) ? "'" : "") +
      text.replaceAll('"', '""') +
      '"'
    );
  };
  function csv() {
    const rows: (string | number | null)[][] = [
      view === "issues"
        ? ["경로", "줄", "규칙", "항목", "조치", "선택"]
        : view === "notes"
          ? ["경로", "이름", "들어옴", "나감", "태그"]
          : ["태그", "노트 수"],
    ];
    for (const item of visible) {
      if ("tag" in item) rows.push([item.tag, item.paths.length]);
      else if ("rule" in item)
        rows.push([
          item.path,
          item.line,
          item.rule,
          item.label,
          item.repair ? "수정 후보" : "직접 확인",
          item.repair && chosen.has(item.path) ? "선택" : "",
        ]);
      else rows.push([item.path, item.title, item.from.length, item.to.length, item.tags.join(", ")]);
    }
    download(
      "maedeup-" + view + ".csv",
      "text/csv;charset=utf-8",
      "\ufeff" + rows.map((row) => row.map(clean).join(",")).join("\r\n") + "\r\n",
    );
  }
  function basket(help = false) {
    get("heading").textContent = help ? "보고서 사용 안내" : "수정 목록 · " + chosen.size + "개 파일";
    get("body").innerHTML =
      (help
        ? "<p>이 파일은 검사 시점의 결과입니다. 점검 항목에서 수정 전후를 보고 파일 단위로 선택하세요. 연결 지도와 태그에서도 노트를 찾아갈 수 있습니다. 링크 오류와 미사용 첨부는 직접 확인하세요.</p>"
        : `<p>선택한 파일에서 자동 수정이 가능한 항목만 모두 바꿉니다. 목록을 받아도 노트는 그대로입니다. 창을 닫으면 선택은 사라집니다.</p>
   <div class="picks">${
     [...chosen]
       .sort()
       .map(
         (p) => `<div><span>${escape(p)} · ${repairs.get(p)!.length}건</span>${nav("drop", p, "빼기")}</div>`,
       )
       .join("") || "<p>아직 선택한 파일이 없습니다.</p>"
   }</div>
   <div class="actions"><button id="save" class="primary" ${!chosen.size ? "disabled" : ""}>검토 JSON 받기</button><button id="clear">선택 지우기</button></div>`) +
      `<h3>터미널에서 적용하기</h3><p>원본을 따로 보관하세요. 검사할 때 사용한 작업 디렉터리와 --vault 경로를 유지합니다. 아래 예시의 VAULT와 JSON 위치를 맞춰 주세요.</p>
   <pre>notes plan --vault VAULT
notes apply --vault VAULT --selection maedeup.json --dry-run
notes apply --vault VAULT --selection maedeup.json</pre>
   <p>작업 후에는 기록에서 ID를 확인합니다. 복원할 때는 먼저 미리 보고 실제로 되돌릴 때만 --write를 붙입니다.</p>
   <pre>notes history --vault VAULT
notes restore ID --vault VAULT --inspect
notes restore ID --vault VAULT</pre>
   <p>다시 편집한 노트나 삭제한 노트가 있나요? VAULT 밖의 기존 폴더를 DEST로 지정하면 원본 사본을 따로 꺼낼 수 있습니다. 아래 명령은 미리보기입니다. 실제로 복사할 때만 --write를 붙이세요.</p>
   <pre>notes restore ID --vault VAULT --copy-to DEST</pre>
   <p>보고서와 검토 파일은 평문입니다. 로컬에서만 보관하세요.</p>`;
    if (!dialog.open) dialog.showModal();
  }
  for (const control of [input, kind, rule])
    control.addEventListener(control === input ? "input" : "change", () => {
      if (control === input) focusPath = "";
      page = 0;
      render();
    });
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.view) change(d.view as View);
    else if (d.goto) {
      change(d.goto === "solo" ? "notes" : "issues", d.goto);
      get("found").scrollIntoView({ block: "start" });
    } else if (d.pick !== undefined) {
      render(visible[Number(d.pick)]);
      document.querySelector<HTMLButtonElement>('[data-pick="' + d.pick + '"]')?.focus({ preventScroll: true });
      reveal();
    } else if (d.tag) jump("tags", allTags.get(d.tag));
    else if (d.jump) jump("notes", notes.get(d.jump));
    else if (d.issues) {
      change("issues", "all", d.issues);
      focusPath = d.issues;
      render();
      get("found").scrollIntoView({ block: "start" });
    } else if (d.choose) {
      if (chosen.has(d.choose)) chosen.delete(d.choose);
      else chosen.add(d.choose);
      render(selected);
      get("inspector").querySelector<HTMLButtonElement>("[data-choose]")?.focus({ preventScroll: true });
    } else if (d.drop) {
      chosen.delete(d.drop);
      render(selected);
      basket();
    } else if (b.id === "return") {
      const active = document.querySelector<HTMLButtonElement>(".row[aria-pressed=true]");
      if (active) {
        active.focus({ preventScroll: true });
        active.scrollIntoView({ block: "center" });
      } else get("found").scrollIntoView({ block: "start" });
    } else if (b.id === "reset") change(view);
    else if (b.id === "bulk") {
      for (const p of matching()) chosen.add(p);
      render(selected);
    } else if (b.id === "basket" || b.id === "help") basket(b.id === "help");
    else if (b.id === "clear") {
      chosen.clear();
      render(selected);
      basket();
    } else if (b.id === "save" && chosen.size)
      download(
        "maedeup.json",
        "application/json",
        JSON.stringify({ format: "maedeup/1", planId: data.planId, files: [...chosen].sort() }, null, 2),
      );
    else if (b.id === "close") dialog.close();
    else if (b.id === "prev" || b.id === "next") {
      page += b.id === "prev" ? -1 : 1;
      render();
      get("found").scrollIntoView({ block: "start" });
    } else if (b.id === "csv") csv();
  });
  change("issues");
}
