import { isMap, isScalar, parseDocument, visit } from "yaml";

// Edit scalar ranges only. Refuse ambiguous YAML, aliases and complex keys.
export function yamlMap(text: string) {
  if (text.length > 256 * 1024) throw Error("YAML 머리말을 256 KiB 이하로 줄여 주세요.");
  const doc = parseDocument(text, { strict: true, uniqueKeys: true, prettyErrors: false, version: "1.2" });
  if (doc.errors.length || doc.warnings.length || (doc.contents && !isMap(doc.contents)))
    throw Error("YAML 맵을 확인하세요.");
  visit(doc, {
    Node(_, node, parents) {
      if (parents.length > 40 || node.anchor) throw Error("복잡한 YAML은 수동으로 확인하세요.");
    },
    Pair(_, pair) {
      if (!isScalar(pair.key) || typeof pair.key.value !== "string")
        throw Error("YAML 키는 문자열만 지원합니다.");
    },
    Alias() {
      throw Error("YAML 별칭은 수동으로 확인하세요.");
    },
  });
  return doc;
}
