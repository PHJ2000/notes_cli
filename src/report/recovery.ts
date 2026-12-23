import path from "node:path";
import {
  backupLabels as backup,
  currentLabels as current,
  type Finding,
  externalParent,
  scanRecovery,
} from "../core/recovery.js";
import { readReceipt } from "../core/transaction.js";
import { writeNew } from "../core/vault.js";
import { difference, type Delta } from "./difference.js";
import { recoveryView, recoveryStyle } from "./recoveryView.js";
import { header, scriptData } from "./shell.js";

type Entry = Finding & { delta: Delta };
export type RecoveryPage = { items: Entry[]; backup: typeof backup; current: typeof current };

export async function writeComparison(root: string, id: string, out: string, selected?: string[]) {
  const name = path.basename(out);
  if (!/^[^/\\:\x00-\x1f]+\.html$/i.test(name) || /[\\/]$/.test(out))
    throw Error("새 .html 파일의 경로를 지정하세요.");
  const dest = path.join(await externalParent(root, path.dirname(out)), name);
  const items: Entry[] = [];
  let bytes = 0;
  const { writeLock, receipt } = await scanRecovery(root, id, selected, (check, original, live) => {
    const entry = { ...check, delta: difference(original, live) };
    bytes += Buffer.byteLength(scriptData(entry)) + 1;
    if (bytes > 16 * 1024 * 1024) throw Error("보고서 데이터가 16 MiB를 넘습니다. --file로 나누세요.");
    items.push(entry);
  });
  const edited = items.filter((x) => x.current === "edited").length;
  const unavailable = items.filter((x) => x.delta.unavailable).length;
  const data: RecoveryPage = { items, backup, current };
  const html = `${header("복원 전 비교", "복원 전 비교", recoveryStyle)}
    <span class="spacer"></span><span class="kicker">오프라인</span></div></header>
    <main class="wrap">
      <div class="intro"><div><div class="eyebrow">작업 ${id.slice(0, 12)} · ${items.length}개 노트</div>
      <h1>원본에서 달라진 줄</h1>
      <p>수정 전 백업과 보고서를 만들 때 읽은 노트를 비교했습니다. 매듭이 적용한 변경과 그 뒤의 편집이 함께 보입니다.</p>
      </div></div>
      ${writeLock ? '<p class="warn">쓰기 잠금이 있습니다. 작업이 끝나면 새로 비교하세요.</p>' : ""}
      <div class="filters">
        <input id="search" type="search" aria-label="경로 검색" placeholder="파일 이름이나 경로로 검색">
        <select id="view" aria-label="노트 상태">
          <option value="all">전체 노트 (${items.length})</option><option value="edited">추가 편집 (${edited})</option>
          <option value="unavailable">비교 불가 (${unavailable})</option>
          <option value="applied">적용 직후</option><option value="original">이미 원본</option>
        </select>
      </div>
      <div class="results"><span role="status" id="found"></span></div>
      <noscript>이 보고서는 JavaScript가 필요합니다.</noscript>
      <div id="changes"></div>
      <div id="pager"><button id="prev">이전</button><span id="number"></span><button id="next">다음</button></div>
      <section class="guide"><h2>복원 전에 확인할 점</h2>
      <p>추가 편집한 노트는 따로 보관하세요. 원본만 꺼내려면 <code>--copy-to</code>로 사본을 만든 뒤 두 내용을 합치세요.
      실제로 복원할 때는 <code>--inspect</code>로 작업 전체를 다시 점검하세요.</p></section>
      <footer>매듭 · 파일 경로와 본문 일부를 담은 평문 보고서입니다. 공유에 주의하세요.</footer>
    </main>
    <script type="application/json" id="data">${scriptData(data)}</script>
    <script>(${recoveryView.toString()})()</script></body></html>`;
  if ((await readReceipt(root, id)).checksum !== receipt.checksum)
    throw Error("비교 중 작업 기록이 변경되었습니다. 다시 비교하세요.");
  if ((await externalParent(root, path.dirname(out))) !== path.dirname(dest))
    throw Error("비교 중 저장 폴더가 변경되었습니다.");
  await writeNew(dest, html);
  return { planId: id, path: dest, count: items.length, edited, unavailable, writeLock };
}
