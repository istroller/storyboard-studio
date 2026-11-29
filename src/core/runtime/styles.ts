import type { Theme } from '../../shared/types.ts';

/**
 * Stylesheet for the generated course.
 *
 * Follows the interaction rules storyboards normally specify: every clickable
 * option has default / hover / selected states distinguished by more than
 * colour, and correct-vs-incorrect feedback always pairs colour with an icon.
 */
export function playerCss(theme: Theme): string {
  return `:root{
  --primary:${theme.primary};
  --secondary:${theme.secondary};
  --accent:${theme.accent};
  --dark-bg:${theme.darkBg};
  --light-bg:${theme.lightBg};
  --text-dark:${theme.textDark};
  --text-light:${theme.textLight};
  --correct:${theme.correct};
  --incorrect:${theme.incorrect};
  --font-head:${theme.headingFont};
  --font-body:${theme.bodyFont};
  --radius:${theme.radius}px;
  --shadow:0 2px 8px rgba(16,22,55,.08),0 12px 32px rgba(16,22,55,.10);
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;font-family:var(--font-body);color:var(--text-dark);background:#EEF1F8;
  -webkit-font-smoothing:antialiased;font-size:16px;line-height:1.6}
button{font-family:inherit;font-size:inherit}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:4px}

/* ---------- shell ---------- */
.app{display:flex;flex-direction:column;height:100vh;max-width:1180px;margin:0 auto;
  background:var(--light-bg);box-shadow:var(--shadow)}
.topbar{display:flex;align-items:center;gap:16px;padding:12px 24px;background:var(--primary);
  color:var(--text-light);flex:0 0 auto}
.topbar h1{font-family:var(--font-head);font-size:17px;margin:0;font-weight:600;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.topbar .spacer{flex:1}
.iconbtn{background:rgba(255,255,255,.12);color:var(--text-light);border:1px solid rgba(255,255,255,.22);
  border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px;transition:background .2s}
.iconbtn:hover{background:rgba(255,255,255,.24)}
.iconbtn[aria-pressed="true"]{background:var(--accent);color:#22201A;border-color:transparent}

/* ---------- progress ---------- */
.progress{display:flex;gap:3px;padding:0 24px 10px;background:var(--primary);flex:0 0 auto}
.progress .seg{height:4px;flex:1;border-radius:2px;background:rgba(255,255,255,.22);transition:background .3s}
.progress .seg.done{background:var(--accent)}
.progress .seg.current{background:var(--secondary)}

/* ---------- stage ---------- */
.stage{position:relative;flex:1 1 auto;overflow-y:auto;padding:40px 56px 32px}
.stage.dark{background:var(--dark-bg);color:var(--text-light)}
.stage.dark .badge{background:rgba(255,255,255,.14);color:var(--secondary)}
.stage.dark .block-paragraph{color:#DCE4F7}
.screen{max-width:760px;margin:0 auto;animation:rise .32s ease-out}
.stage.wide .screen{max-width:920px}
@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.screen{animation:none}*{transition:none!important}}

.badge{display:inline-block;font-size:11px;letter-spacing:.10em;text-transform:uppercase;
  font-weight:700;padding:5px 11px;border-radius:100px;background:#EDF1FB;color:var(--primary);
  margin-bottom:18px}
h2.screen-title{font-family:var(--font-head);font-size:34px;line-height:1.22;margin:0 0 6px;font-weight:700}
.stage.dark h2.screen-title{color:#fff}
h3.screen-heading{font-family:var(--font-head);font-size:19px;margin:22px 0 10px;
  color:var(--primary);letter-spacing:.02em}
.stage.dark h3.screen-heading{color:var(--accent)}

.block-paragraph{margin:0 0 14px}
.block-subheading{font-family:var(--font-head);font-size:15px;font-weight:700;letter-spacing:.08em;
  text-transform:uppercase;color:var(--primary);margin:24px 0 8px}
.stage.dark .block-subheading{color:var(--accent)}
ul.blocks{margin:0 0 16px;padding-left:0;list-style:none}
ul.blocks li{position:relative;padding-left:28px;margin-bottom:9px}
ul.blocks li::before{content:"";position:absolute;left:6px;top:.62em;width:7px;height:7px;
  border-radius:50%;background:var(--accent)}
.block-button{display:inline-block;margin:4px 8px 4px 0;padding:9px 16px;border-radius:8px;
  border:1.5px dashed var(--secondary);color:var(--primary);font-size:14px;background:#F7F9FE}
.stage.dark .block-button{background:rgba(255,255,255,.06);color:var(--secondary)}

/* ---------- captions ---------- */
/* A subtitle-style overlay pinned to the bottom of the visible stage — plain
   running text, no "CC" chrome. Anchors to .stage (below), not the page, so it
   stays put while the body copy above it scrolls. */
.cc-overlay{position:absolute;left:0;right:0;bottom:0;padding:18px 32px 22px;
  display:flex;justify-content:center;pointer-events:none;
  background:linear-gradient(to top,rgba(10,12,24,.78),rgba(10,12,24,0))}
.cc-text{margin:0;max-width:720px;text-align:center;font-size:17px;line-height:1.45;
  color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.55);min-height:1.45em}

/* ---------- quiz progress ---------- */
.quiz-progress{display:flex;align-items:center;gap:7px;margin:4px 0 18px}
.qdot{width:9px;height:9px;border-radius:50%;background:var(--secondary);opacity:.55}
.qdot.is-current{opacity:1;transform:scale(1.35);background:var(--primary)}
.qdot.is-correct{background:var(--correct);opacity:1}
.qdot.is-wrong{background:var(--incorrect);opacity:1}
.qcount{margin-left:8px;font-size:12.5px;color:var(--primary);opacity:.75;font-weight:600}
.stage.dark .qcount{color:var(--secondary)}
.stage.dark .qdot.is-current{background:var(--accent)}
/* A wired button is a real control and has to look like one. The dashed
   placeholder above is deliberately unlike it, so an author can see at a glance
   which buttons the storyboard asked for but nobody has connected yet. */
button.block-button.is-live{cursor:pointer;border-style:solid;border-color:var(--primary);
  background:var(--primary);color:#fff;font-family:inherit;font-weight:600}
button.block-button.is-live:hover{filter:brightness(1.12)}
button.block-button.is-live:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.stage.dark button.block-button.is-live{background:var(--accent);color:#1A1A2E;border-color:var(--accent)}

.screen-image{max-width:100%;height:auto;border-radius:var(--radius);margin:18px 0;box-shadow:var(--shadow)}

/* ---------- image blocks ---------- */
figure.block-image{margin:22px 0}
figure.block-image img{display:block;width:100%;height:auto;border-radius:var(--radius);box-shadow:var(--shadow)}
figure.block-image.size-medium{max-width:70%}
figure.block-image.size-small{max-width:45%}
figure.block-image figcaption{margin-top:9px;font-size:13.5px;color:#5B667F;line-height:1.5}
.stage.dark figure.block-image figcaption{color:#C6D0E8}
.image-placeholder{display:flex;align-items:center;gap:11px;margin:20px 0;padding:22px 20px;
  border:2px dashed var(--secondary);border-radius:var(--radius);background:#F7F9FE;
  color:#5B667F;font-size:14px;line-height:1.5}
.stage.dark .image-placeholder{background:rgba(255,255,255,.05);color:#C6D0E8}
.image-placeholder .ip-icon{font-size:20px;color:var(--secondary);flex:0 0 auto}

/* ---------- section divider ---------- */
.divider-screen{text-align:center;padding:52px 0}
.divider-screen .kicker{font-size:13px;letter-spacing:.24em;text-transform:uppercase;
  color:var(--accent);font-weight:700;margin-bottom:14px}
.divider-screen h2.screen-title{font-size:42px}
.divider-screen .lede{max-width:560px;margin:16px auto 0;font-size:18px;color:#D6DEF4}

/* ---------- options (quiz / scenario / branch) ---------- */
.options{list-style:none;padding:0;margin:20px 0 0;display:grid;gap:11px}
.option{display:flex;gap:13px;align-items:flex-start;width:100%;text-align:left;padding:15px 17px;
  border:2px solid #DCE3F2;border-radius:var(--radius);background:#fff;cursor:pointer;
  transition:border-color .18s,box-shadow .18s,transform .18s;color:inherit}
.option:hover:not(:disabled){border-color:var(--primary);transform:translateY(-1px);
  box-shadow:0 4px 14px rgba(30,39,97,.13)}
.option[aria-checked="true"]{border-color:var(--primary);background:#F4F7FF;
  box-shadow:inset 0 0 0 1px var(--primary)}
.option:disabled{cursor:default;opacity:.72}
.option .marker{flex:0 0 auto;width:22px;height:22px;border-radius:50%;border:2px solid #B9C4DD;
  margin-top:1px;display:grid;place-items:center;font-size:12px;font-weight:700;color:#fff}
.option[aria-checked="true"] .marker{border-color:var(--primary);background:var(--primary)}
.option[aria-checked="true"] .marker::after{content:"";width:8px;height:8px;border-radius:50%;background:#fff}
.option.is-correct{border-color:var(--correct);background:#F1FAF5}
.option.is-correct .marker{border-color:var(--correct);background:var(--correct)}
.option.is-wrong{border-color:var(--incorrect);background:#FDF3F2}
.option.is-wrong .marker{border-color:var(--incorrect);background:var(--incorrect)}
.option .letter{flex:0 0 auto;font-weight:700;color:var(--primary);min-width:18px}

.q-unfinished{margin:10px 0 0;padding:11px 14px;border-radius:var(--radius);font-size:14px;
  background:#FFF8E6;border:1px dashed var(--accent);color:#7A5A12}

/* ---------- branch cards ---------- */
.branch-cards{display:grid;gap:14px;margin-top:22px}
@media(min-width:820px){.branch-cards{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}}
.branch-card{border:2px solid #DCE3F2;border-left:6px solid var(--accent);border-radius:var(--radius);
  background:#fff;padding:18px;text-align:left;cursor:pointer;transition:transform .18s,box-shadow .18s;
  display:flex;flex-direction:column;gap:8px}
.branch-card:hover{transform:translateY(-3px);box-shadow:0 8px 22px rgba(30,39,97,.16)}
.branch-card .path-label{font-family:var(--font-head);font-weight:700;color:var(--primary);
  letter-spacing:.06em;text-transform:uppercase;font-size:13px}
.branch-card .path-text{font-size:15px;line-height:1.5}

/* ---------- tabs ---------- */
.tabbar{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 0}
.tab{padding:10px 16px;border-radius:100px;border:2px solid #DCE3F2;background:#fff;cursor:pointer;
  font-size:14px;font-weight:600;color:var(--primary);transition:all .18s;display:flex;align-items:center;gap:7px}
.tab:hover{border-color:var(--primary)}
.tab[aria-selected="true"]{background:var(--primary);color:#fff;border-color:var(--primary)}
.tab .seen{width:16px;height:16px;border-radius:50%;background:var(--correct);color:#fff;
  font-size:10px;display:grid;place-items:center}
.tabpanel{margin-top:16px;padding:22px;border-radius:var(--radius);background:#F7F9FE;
  border:1px solid #E2E8F5;animation:rise .25s ease-out}
.tabpanel h4{font-family:var(--font-head);margin:0 0 8px;color:var(--primary);font-size:18px}
.tabcount{font-size:13px;color:#5B667F;margin-top:10px}

/* ---------- reflection ---------- */
.field{margin-top:18px}
.field label{display:block;font-weight:600;margin-bottom:7px;color:var(--primary)}
.field textarea{width:100%;min-height:96px;padding:13px;border:2px solid #DCE3F2;border-radius:var(--radius);
  font-family:inherit;font-size:15px;line-height:1.55;resize:vertical;background:#fff;color:inherit}
.field textarea:focus{border-color:var(--primary);outline:none}

/* ---------- feedback ---------- */
.feedback{display:flex;gap:12px;align-items:flex-start;margin-top:18px;padding:15px 17px;
  border-radius:var(--radius);animation:rise .25s ease-out;font-size:15px}
.feedback.correct{background:#F1FAF5;border:1px solid var(--correct);color:#12603E}
.feedback.incorrect{background:#FDF3F2;border:1px solid var(--incorrect);color:#8E2F27}
.feedback .fb-icon{flex:0 0 auto;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;
  color:#fff;font-weight:700;font-size:14px}
.feedback.correct .fb-icon{background:var(--correct)}
.feedback.incorrect .fb-icon{background:var(--incorrect)}

/* ---------- simulation: consequence timeline ---------- */
.feedback > div{min-width:0;flex:1}
.timeline{list-style:none;margin:12px 0 0;padding:0 0 0 14px;border-left:2px solid currentColor;
  display:grid;gap:10px;color:var(--text-dark, #1A1A2E)}
.timeline li{position:relative;display:grid;grid-template-columns:minmax(78px,auto) 1fr;gap:10px;align-items:baseline}
.timeline li::before{content:"";position:absolute;left:-20px;top:6px;width:10px;height:10px;border-radius:50%;
  background:#fff;border:2px solid currentColor}
.feedback.correct .timeline{border-color:var(--correct)}
.feedback.incorrect .timeline{border-color:var(--incorrect)}
.feedback.correct .timeline li::before{border-color:var(--correct)}
.feedback.incorrect .timeline li::before{border-color:var(--incorrect)}
.tl-when{font-weight:700;font-size:13px;white-space:nowrap;letter-spacing:.02em}
.tl-text{color:#26324A;line-height:1.45}
.tl-rule{margin:12px 0 0;padding:9px 12px;border-radius:8px;background:rgba(255,255,255,.7);color:#26324A;font-size:14px}
.tl-rule span{font-weight:700;margin-right:4px}
.fb-retry{margin:10px 0 0;font-weight:600}
.option.is-tried{opacity:.55;text-decoration:line-through;cursor:not-allowed}
@media (max-width:520px){.timeline li{grid-template-columns:1fr;gap:2px}}

/* ---------- results ---------- */
.results{text-align:center;padding:28px;border-radius:var(--radius);background:#F7F9FE;border:1px solid #E2E8F5}
.results .score{font-family:var(--font-head);font-size:52px;font-weight:700;color:var(--primary);line-height:1}
.results .verdict{font-size:18px;font-weight:600;margin-top:8px}
.results .verdict.pass{color:var(--correct)}
.results .verdict.fail{color:var(--incorrect)}

/* ---------- narration volume ---------- */
/* One toggle: narration is on, or it isn't. No separate Play/scrubber — audio
   auto-starts per screen and this is the learner's only control over it. */
.vo{display:flex;align-items:center;gap:11px;margin-top:26px}
.vo-volume{flex:0 0 auto;width:42px;height:42px;border-radius:50%;border:none;cursor:pointer;
  display:flex;align-items:center;justify-content:center;font-size:17px;
  background:var(--primary);color:#fff;transition:transform .16s,background .16s}
.vo-volume:hover{transform:translateY(-1px)}
.vo-volume.is-muted{background:#E4E9F5;color:var(--primary);opacity:.75}
.stage.dark .vo-volume{background:var(--accent);color:#241F12}
.stage.dark .vo-volume.is-muted{background:rgba(255,255,255,.14);color:var(--text-light)}
.vo-icon{line-height:1}
.vo-label{font-size:13px;font-weight:600;color:var(--primary);margin-right:auto}
.stage.dark .vo-label{color:var(--secondary)}

/* An explicit button, not a disclosure triangle — the transcript is reference
   material one asks for, not something to notice was collapsed. */
.transcript-btn{flex:0 0 auto;font:700 12.5px/1 inherit;letter-spacing:.02em;padding:8px 14px;
  border-radius:100px;border:1.5px solid var(--secondary);background:#fff;color:var(--primary);cursor:pointer;
  transition:background .16s,border-color .16s}
.transcript-btn:hover{border-color:var(--primary)}
.transcript-btn[aria-expanded="true"]{background:var(--primary);border-color:var(--primary);color:#fff}
.stage.dark .transcript-btn{background:transparent;border-color:rgba(255,255,255,.3);color:var(--text-light)}
.stage.dark .transcript-btn[aria-expanded="true"]{background:var(--accent);border-color:var(--accent);color:#241F12}

/* ---------- transcript ---------- */
.transcript{margin-top:16px;padding:18px 20px;border-left:4px solid var(--secondary);
  background:#F7F9FE;border-radius:0 var(--radius) var(--radius) 0}
.transcript.is-collapsed{display:none}
.stage.dark .transcript{background:rgba(255,255,255,.06);border-left-color:var(--accent)}
.transcript p{margin:0;font-style:italic;color:#414D69}
.stage.dark .transcript p{color:#D6DEF4}

/* ---------- footer nav ---------- */
.navbar{display:flex;align-items:center;gap:12px;padding:14px 24px;border-top:1px solid #E2E8F5;
  background:#fff;flex:0 0 auto}
.navbar .count{font-size:13px;color:#5B667F}
.navbar .spacer{flex:1}
.btn{padding:11px 24px;border-radius:100px;border:none;cursor:pointer;font-weight:700;font-size:15px;
  transition:transform .16s,box-shadow .16s,opacity .16s}
.btn:hover:not(:disabled){transform:translateY(-1px)}
.btn-primary{background:var(--accent);color:#241F12;box-shadow:0 3px 10px rgba(216,169,74,.38)}
.btn-ghost{background:transparent;color:var(--primary);border:2px solid #DCE3F2}
.btn:disabled{opacity:.42;cursor:not-allowed;transform:none;box-shadow:none}
.locknote{font-size:13px;color:#8892A8;margin-right:4px}

/* ---------- menu ---------- */
.menu{position:absolute;inset:0;background:rgba(20,27,68,.55);display:none;z-index:20}
.menu.open{display:block}
.menu-inner{background:#fff;max-width:420px;height:100%;overflow-y:auto;padding:22px;
  box-shadow:var(--shadow);animation:slide .24s ease-out}
@keyframes slide{from{transform:translateX(-24px);opacity:0}to{transform:none;opacity:1}}
.menu h2{font-family:var(--font-head);margin:0 0 14px;font-size:20px;color:var(--primary)}
.menu ol{list-style:none;margin:0;padding:0}
.menu li button{width:100%;text-align:left;padding:11px 13px;border:none;background:none;border-radius:8px;
  cursor:pointer;font-size:14px;display:flex;gap:10px;align-items:center;color:var(--text-dark)}
.menu li button:hover:not(:disabled){background:#F0F4FD}
.menu li button:disabled{opacity:.4;cursor:not-allowed}
.menu li .num{font-weight:700;color:var(--primary);min-width:30px;font-size:12px}
.menu li .tick{margin-left:auto;color:var(--correct);font-weight:700}

/* ---------- resources ---------- */
.menu li a{display:flex;gap:11px;align-items:center;padding:11px 13px;border-radius:8px;
  text-decoration:none;color:var(--text-dark);font-size:14px}
.menu li a:hover{background:#F0F4FD}
.menu li .res-icon{flex:0 0 auto;font-size:17px}
.menu li .res-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.menu li .res-empty{padding:11px 13px;color:#8892A8;font-size:14px}

@media(max-width:720px){
  .stage{padding:26px 20px}
  h2.screen-title{font-size:26px}
  .divider-screen h2.screen-title{font-size:30px}
  .topbar h1{font-size:15px}
}
.app{position:relative}
`;
}
