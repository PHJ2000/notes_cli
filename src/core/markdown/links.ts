import type { AttachmentRef, Link, NotesConfig } from "../../shared/types.js";
import { isInsideMergedSpans, normalizePosixPath, type StringSpan } from "./spans.js";

// Keep the original string range for tag exclusion. The parser converts it
// once to a UTF-8 byte span when publishing a Link.
type SourceLink = Omit<Link, "span"> & { span: StringSpan };

export function extractLinks(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
): SourceLink[] {
  const links: SourceLink[] = [];
  const merged = protectedSpans;

  // wiki links
  let idx = bodyStartIndex;
  while (idx < text.length) {
    const start = text.indexOf("[[", idx);
    if (start === -1) break;
    if (isInsideMergedSpans(merged, start)) {
      idx = start + 2;
      continue;
    }
    const end = text.indexOf("]]", start + 2);
    if (end === -1) break;
    if (
      text[start - 1] === "\\" ||
      text.slice(start, end).includes("\n") ||
      isInsideMergedSpans(merged, end)
    ) {
      idx = start + 2;
      continue;
    }
    const isEmbed = start > 0 && text[start - 1] === "!" && !isInsideMergedSpans(merged, start - 1);
    const rawStart = isEmbed ? start - 1 : start;
    const rawEnd = end + 2;
    const raw = text.slice(rawStart, rawEnd);
    const inner = text.slice(start + 2, end);
    const { targetRaw, anchorRaw, aliasText } = parseWikiInner(inner);
    links.push({
      type: "wiki",
      raw,
      targetRaw,
      anchorRaw,
      aliasText,
      embed: isEmbed,
      span: { start: rawStart, end: rawEnd },
    });
    idx = rawEnd;
  }

  // autolinks
  const autoRe = /<https?:\/\/[^>\s]+>/g;
  for (const m of text.slice(bodyStartIndex).matchAll(autoRe)) {
    const start = bodyStartIndex + (m.index ?? 0);
    const end = start + m[0]!.length;
    if (isInsideMergedSpans(merged, start)) continue;
    const url = m[0]!.slice(1, -1);
    links.push({
      type: "autolink",
      raw: m[0]!,
      targetRaw: url,
      span: { start, end },
      resolved: { status: "external", url },
    });
  }

  // markdown links / images and ref-style
  links.push(...extractMarkdownAndRefLinks(text, bodyStartIndex, merged));

  return links.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
}

function parseWikiInner(inner: string): {
  targetRaw: string;
  anchorRaw: string | null;
  aliasText: string | null;
} {
  const pipe = inner.indexOf("|");

  const aliasText = pipe !== -1 ? inner.slice(pipe + 1) : null;
  const beforeAlias = pipe !== -1 ? inner.slice(0, pipe) : inner;
  const hash = beforeAlias.indexOf("#");
  const anchorRaw = hash !== -1 ? beforeAlias.slice(hash + 1) : null;
  const targetRaw = hash !== -1 ? beforeAlias.slice(0, hash) : beforeAlias;
  return { targetRaw, anchorRaw, aliasText };
}

function extractMarkdownAndRefLinks(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
): SourceLink[] {
  const out: SourceLink[] = [];

  let idx = bodyStartIndex;
  while (idx < text.length) {
    const openBracket = text.indexOf("[", idx);
    if (openBracket === -1) break;
    if (isInsideMergedSpans(protectedSpans, openBracket)) {
      idx = openBracket + 1;
      continue;
    }

    const isImage =
      openBracket > 0 &&
      text[openBracket - 1] === "!" &&
      !isInsideMergedSpans(protectedSpans, openBracket - 1);
    const start = isImage ? openBracket - 1 : openBracket;

    const closeBracket = text.indexOf("]", openBracket + 1);
    if (closeBracket === -1) break;

    if (text[openBracket + 1] === "[" || text[closeBracket + 1] === "]") {
      idx = closeBracket + 1;
      continue;
    }
    if (text[openBracket - 1] === "\\") {
      idx = closeBracket + 1;
      continue;
    }
    const nested = text.lastIndexOf("[", closeBracket);
    if (nested > openBracket) {
      idx = nested;
      continue;
    }
    const next = text[closeBracket + 1] ?? "";
    if (next === "(") {
      let closeParen = -1,
        level = 1;
      for (let k = closeBracket + 2; k < text.length && text[k] !== "\n"; k++) {
        if (text[k] === "\\") {
          k++;
          continue;
        }
        if (text[k] === "(") level++;
        if (text[k] === ")" && --level === 0) {
          closeParen = k;
          break;
        }
      }
      if (closeParen === -1) {
        idx = closeBracket + 1;
        continue;
      }
      const rawEnd = closeParen + 1;
      const raw = text.slice(start, rawEnd);
      const targetRaw = text.slice(closeBracket + 2, closeParen);
      const type = isImage ? "image" : "md";
      out.push({
        type,
        raw,
        targetRaw,
        span: { start, end: rawEnd },
        resolved: isExternalUrl(targetRaw.trim())
          ? { status: "external", url: targetRaw.trim() }
          : { status: "ignored" },
      });
      idx = rawEnd;
      continue;
    }

    if (next === "[") {
      const closeRef = text.indexOf("]", closeBracket + 2);
      if (closeRef === -1) {
        idx = closeBracket + 1;
        continue;
      }
      const rawEnd = closeRef + 1;
      const raw = text.slice(start, rawEnd);
      const refId = text.slice(closeBracket + 2, closeRef);
      out.push({
        type: "ref",
        raw,
        targetRaw: refId,
        span: { start, end: rawEnd },
        resolved: { status: "ignored" },
      });
      idx = rawEnd;
      continue;
    }

    idx = closeBracket + 1;
  }

  return out;
}

function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export function extractAttachments(links: Link[], config: NotesConfig): AttachmentRef[] {
  const assetsDir = config.assets.assets_dir.replaceAll("\\", "/").replaceAll(/\/+$/g, "");
  const out: AttachmentRef[] = [];
  for (const link of links) {
    if (link.resolved?.status === "external") continue;
    if (link.type === "image") {
      const p = normalizePosixPath(
        link.targetRaw
          .trim()
          .replace(/^<([^>]+)>.*$/, "$1")
          .replace(/\s+["'][^"']*["']$/, "")
          .split(/[?#]/)[0]!,
      );
      if (/^[a-z][\w+.-]*:|^\/\//i.test(p)) continue;
      if (p.length === 0) continue;
      out.push({ path: p, exists: false, kind: "image", span: link.span });
      continue;
    }
    if (link.type === "wiki" && link.embed) {
      const target = normalizePosixPath(link.targetRaw.trim());
      if (!target) continue;
      const isAsset =
        target.startsWith(`${assetsDir}/`) || /\.(png|jpg|jpeg|gif|webp|svg|pdf)$/i.test(target);
      if (!isAsset) continue;
      out.push({ path: target, exists: false, kind: "image", span: link.span });
    }
  }
  return out;
}
