import { css } from "./style.js";
export function scriptData(data: unknown) {
  return JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}
export function header(title: string, crumb: string, extra = "") {
  return `<!doctype html><html lang="ko">
 <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <meta name="referrer" content="no-referrer">
 <title>매듭 · ${title}</title><style>${css}${extra}</style></head>
 <body>
 <header><div class="wrap"><strong class="logo"><svg aria-hidden="true" viewBox="0 0 36 36"><g fill="none" stroke-width="5" transform="rotate(-45 18 18)"><rect x="1" y="11" width="21" height="14" rx="7" stroke="#8969e7"/><rect x="14" y="11" width="21" height="14" rx="7" stroke="#4f369f"/></g></svg>매듭</strong>
 <span class="crumb">${crumb}</span>
`;
}
