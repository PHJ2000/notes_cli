export const css = `
:root{font:15px/1.6 system-ui,"Noto Sans CJK KR","Apple SD Gothic Neo",sans-serif;color:#23253a;background:#f5f6fa;
--ink:#22263c;--sub:#60667c;--purple:#5536b7;--tint:#f0edff;--line:#dfe2ec;--red:#af303d;--teal:#177364;letter-spacing:-.015em}
*{box-sizing:border-box}
body,h1,h2,h3,p,figure{margin:0}body{word-break:keep-all;overflow-wrap:anywhere}
button,select,input{font:inherit;color:inherit;letter-spacing:inherit;border:1px solid #cfd3e1;border-radius:8px;padding:9px 15px;min-width:0;background:white}
button,select,summary{cursor:pointer}
button{font-weight:600;line-height:1.43}
button:hover:not(:disabled){border-color:#937ed5;background:#f8f7ff}
button:disabled{opacity:.55;cursor:default}
button:focus-visible,summary:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #8061df;outline-offset:2px}
button.primary{background:var(--purple);border-color:var(--purple);color:white}
button.primary:hover:not(:disabled){background:#462b97}
[hidden]{display:none!important}
.wrap{width:min(1180px,90%);margin:auto}
header{background:white;border-bottom:1px solid var(--line)}
header .wrap,.logo,.intro,.filters,.results,.line,.modal-top,.actions,#pager{display:flex;align-items:center;gap:12px}
header .wrap{height:72px}
.logo{font-size:1.4rem;letter-spacing:-.07em;gap:8px}
.logo svg{width:34px;height:34px}
.crumb{font-weight:550;color:var(--sub);border-left:1px solid var(--line);padding-left:19px;margin-left:7px}
.spacer{flex:1}
#help{border:0;color:var(--sub)}
.quantity{display:inline-block;padding:0 6px;margin-left:4px;border-radius:5px;background:#fff;color:var(--purple);font-size:.9rem}
.intro,.results,.modal-top,.line{justify-content:space-between}
.intro{margin:36px 0 24px}
.eyebrow,.kicker{color:var(--purple);font-weight:700;font-size:.92rem}
h1{font-size:clamp(1.9rem,3.2vw,2.45rem);line-height:1.32;letter-spacing:-.045em;margin:6px 0}
h2{font-size:1.38rem;letter-spacing:-.04em;line-height:1.5}
h3{font-size:1rem;margin-top:1.2rem;margin-bottom:.4rem}
.intro p,#pager,.explain,#found,footer,figcaption,.hint,code{color:var(--sub)}
#csv{flex:none;align-self:end}
.metrics{display:grid;grid-template-columns:1.35fr 1fr 1fr 1fr;gap:15px}
.metric{display:grid;grid-template-columns:1fr auto;text-align:left;align-items:baseline;gap:13px 8px;border:1px solid var(--line);background:white;padding:21px 24px;border-radius:14px;line-height:1.3}
.metric.main{background:#24263f;color:white;border-color:#24263f}
.metric span{display:flex;align-items:center;gap:7px;font-weight:600;grid-column:1/-1}
.metric strong{font-size:2.1rem;font-variant-numeric:tabular-nums;letter-spacing:-.04em}
.metric small{font-size:.84rem;font-weight:500;color:var(--sub)}
.metric span i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#b94143}
.metric[data-goto=solo] span i{background:var(--teal)}
.metric[data-goto=repair] span i{background:#7258ce}
.stack{display:flex;background:#505472;border-radius:5px;height:9px;gap:2px;align-self:center;overflow:hidden;width:100%}
.main{grid-template-columns:auto minmax(60px,1fr);column-gap:24px}
nav{display:flex;gap:26px;margin:24px 0 18px;border-bottom:1px solid #d5d8e1}
nav button{font-size:1.06rem;border-radius:0;border:0;background:none;padding:14px 2px;border-bottom:3px solid transparent;color:var(--sub)}
nav button[aria-pressed=true]{color:var(--purple);border-color:var(--purple)}
.filters{flex-wrap:wrap;gap:10px}
.query{position:relative;min-width:0;flex:1}
.query input{width:100%;padding-left:42px}
.query svg{width:19px;position:absolute;left:14px;top:12px;color:var(--sub)}
.filters select{min-width:135px;max-width:28%}
.results{min-height:60px;font-size:.93rem;scroll-margin-top:12px}
#bulk{background:transparent;border:0;padding:9px 0;color:var(--purple);font-size:.93rem}
.columns{display:grid;grid-template-columns:minmax(0,1.72fr) minmax(344px,1fr);align-items:start;column-gap:21px}
#list,#inspector{background:white;border:1px solid var(--line);border-radius:14px;min-width:0}
#list{overflow:hidden}
.row{border:0;border-radius:0;background:transparent;display:grid;gap:16px;grid-template-columns:80px minmax(0,1fr) 105px;text-align:left;width:100%;padding:17px 21px;align-items:center}
.row+.row{border-top:1px solid var(--line)}
.row[aria-pressed=true],.row[aria-pressed=true]:hover{background:var(--tint);box-shadow:inset 4px 0 var(--purple)}
.row:focus-visible{outline-offset:-3px}
.badge,.chosen{display:inline-flex;font-size:.81rem;width:max-content;border-radius:5px;padding:4px 8px;white-space:nowrap;line-height:1.5;font-weight:650}
.chosen{color:var(--teal);padding:0 0 0 10px}
.error{color:var(--red);background:#ffe8e9}
.review{color:#885114;background:#fff0d0}
.ready{color:var(--purple);background:#ece6ff}
.summary{display:flex;flex-direction:column;gap:4px}
.summary b{font-size:1.02rem}
.summary>span,.hint{font-size:.88rem;color:var(--sub);font-weight:500}
.hint{text-align:right;font-variant-numeric:tabular-nums}
.icon{background:#e7f1ed;color:var(--teal);font-size:1.2rem;width:38px;height:38px;display:grid;place-items:center;border-radius:9px}
.bar{width:100%;border-radius:6px;background:#eaeef6;overflow:hidden}
.bar i{height:7px;display:block;background:#7960d3;border-radius:6px}
#pager{margin:18px 0 0;justify-content:center}
#inspector{position:sticky;top:18px;max-height:calc(100vh - 36px);overflow:auto;box-shadow:0 4px 14px #34345506;padding:25px;scroll-margin-top:16px}
#inspector:focus{outline:0}
#inspector h2{margin:15px 0 7px}
#inspector .explain{line-height:1.8}
.trail,.trail-buttons{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.trail{margin:16px 0;justify-content:space-between;border:1px solid var(--line);border-radius:12px;padding:13px}
.trail.active{display:grid;gap:13px;background:#fbfaff;grid-template-columns:minmax(0,1fr)}
.trail .origin{color:var(--sub);margin-bottom:5px}
.trail ol{margin:0;padding-left:1.8em}
.trail li+li{margin-top:7px}
.trail li span{font-size:.82rem;color:var(--teal);margin-right:7px}
.trail button{font-size:.91rem;padding:7px 10px;line-height:1.55;overflow-wrap:anywhere}
.trail [aria-pressed=true]{color:var(--purple);background:var(--tint);border-color:var(--purple)}
.links,.tags{display:flex;flex-wrap:wrap;gap:7px}
.links{flex-direction:column;align-items:start}
.links p,.empty{color:var(--sub)}
.empty{text-align:center;padding:2rem 1rem}
#inspector [data-jump]{border:0;color:var(--purple);text-align:left;padding:0;max-width:100%;font-size:.96rem}
#inspector [data-jump]:hover{text-decoration:underline}
#inspector [data-issues]{margin:10px 0;padding:9px 0;border:none;color:var(--purple)}
.tags button{background:var(--tint);color:#5032a9;font-size:.89rem;border:0;padding:6px 10px}
.delta{padding:16px;margin:16px 0;border-radius:10px;border:1px solid var(--line)}
.delta p{color:var(--sub);font-size:.84rem}
pre{font: .93rem/1.7 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border-radius:6px;background:#f1f2f8}
.delta pre{margin:7px 0 13px}.delta pre:last-child{margin-bottom:0}.delta .new{background:#e7f5ec;color:#11594c}
details{margin-top:18px}summary{font-size:.93rem;color:var(--sub)}
.destinations{padding:0 14px 16px;border:1px solid var(--line);border-radius:12px;margin-top:18px}
.destinations button{display:block;margin:9px 0 0;width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere}
.destinations button[aria-pressed=true]{color:var(--purple);border-color:var(--purple);background:var(--tint)}
#routes{color:var(--purple)}
.picks>div>span{min-width:0}.picks>div>button{flex-shrink:0}
.wide,.manual{width:100%;margin-top:19px}
.remove{color:var(--purple)}
.manual{padding-top:16px;border-top:1px solid var(--line);color:var(--sub);font-size:.91rem}
figure{margin:18px 0;border-radius:12px;background:#f6f6fb;padding:14px 5px;text-align:center}
figure svg{display:block;width:100%;font-size:12px;text-anchor:middle;font-weight:550}
figcaption{font-size:.83rem;padding-top:5px}
footer{font-size:.9rem;margin:45px 0 60px;border-top:1px solid var(--line);padding-top:22px}
dialog{border:0;padding:0;width:min(93vw,615px);border-radius:18px;color:inherit;box-shadow:0 20px 80px #13163844;max-height:86vh;max-height:86dvh}
dialog::backdrop{background:#17173470}
.modal-top{padding:17px 22px;position:sticky;top:0;border-bottom:1px solid var(--line);background:white}
#body{padding:23px}
#body p{color:var(--sub);margin-bottom:12px}
.picks{max-height:240px;overflow:auto;margin-bottom:14px}
.picks>div{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}.picks button{flex:none}
.actions{flex-wrap:wrap}
#return{display:none}
@media(max-width:1050px){
.metric{grid-template-columns:1fr;gap:6px}.main{grid-template-columns:auto 1fr}.row{grid-template-columns:75px minmax(0,1fr);gap:6px 12px}.row .hint{grid-column:2;text-align:left}.columns{gap:14px}
}
@media(max-width:860px){
 #return{display:block;margin:0 0 18px;color:var(--purple)}.columns{display:flex;flex-direction:column;gap:18px}.left,#inspector{width:100%}
 #inspector{position:static;max-height:none;overflow:visible}
 figure svg{max-height:290px}.metrics{grid-template-columns:1fr 1fr;gap:11px}
 .metric{grid-template-columns:1fr auto;padding:15px 17px;gap:10px}
 .metric.main{grid-template-columns:auto 1fr}
 .row{grid-template-columns:72px minmax(0,1fr) 95px}.row .hint{grid-column:auto;text-align:right}
 .query{flex:1 1 100%}.filters select{flex:1;max-width:none;min-width:0}
 .intro{margin:25px 0 20px}.wrap{width:92%}
}
@media(max-width:600px){
 .crumb{display:none}input,select{font-size:16px}
 header .wrap{height:62px;gap:5px}
 .logo{font-size:1.2rem;gap:5px}.logo svg{width:30px}
 button{font-size:.92rem;padding:9px 11px}
 #help{padding:6px}
 .intro{align-items:start;flex-direction:column;gap:10px}.intro p{font-size:.91rem}
 .intro #csv{align-self:start;font-size:.88rem}
 .metric{grid-template-columns:1fr;padding:15px;gap:6px}
 .metric span{font-size:.91rem}
 .metric strong{font-size:1.7rem}.metric small{font-size:.82rem}
 nav{margin:14px 0;gap:0;justify-content:space-between}nav button{font-size:1rem}
 .filters{gap:7px}.filters select{padding:7px}
 .row{grid-template-columns:74px minmax(0,1fr);padding:15px;align-items:start}
 .row .hint{grid-column:2;text-align:left}
 #inspector{padding:18px}
 .results{flex-wrap:wrap;gap:4px;padding:10px 0}
 #bulk,#found{font-size:.87rem}
}
@media(max-width:359px){
 .metric span{letter-spacing:-.06em;font-size:.86rem}.metric{padding:11px}
 .filters select{flex:1 1 100%}.row{padding:14px 11px;gap:6px}
}
@media print{body{background:white}header,.filters,#bulk,#csv,footer,.metrics small,#pager,.actions,.wide,nav button:not([aria-pressed=true]){display:none!important}
.wrap{width:100%}.metrics{grid-template-columns:repeat(4,1fr)}.metric{padding:10px;display:block}
.metric strong{font-size:1.2rem}.main{background:white!important;color:black!important}
#inspector{position:static;max-height:none;overflow:visible}
.columns{display:block}#inspector{margin-top:12px}#list{overflow:visible}.row,.delta,figure{break-inside:avoid}.row{padding:9px 15px}}
`;
