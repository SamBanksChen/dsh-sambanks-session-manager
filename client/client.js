window.__ModuleLoader__.load({ id: "dsh-sambanks-session-manager", factory: (require) => {
  var module = { exports: {} };
  var exports = module.exports;
  (function (module, exports, require) {
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// client/src/client.js
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(client_exports);

// client/src/styles.css
var styles_default = '.sm-sec{display:flex;flex-direction:column;gap:10px;}\r\n.sm-counts{font-size:12px;color:var(--dsw-alias-label-secondary);}\r\n.sm-actions{position:relative;display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:30px;}\r\n.sm-spacer{flex:1;}\r\n.sm-btn{font-size:12px;height:28px;padding:0 10px;border-radius:var(--dsw-radius-sm);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer;}\r\n.sm-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);}\r\n.sm-btn:disabled{opacity:.4;cursor:not-allowed;}\r\n.sm-btn[data-kind="danger"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);}\r\n.sm-btn[data-kind="ghost"]{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);}\r\n.sm-notice{font-size:12px;padding:6px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}\r\n.sm-notice[data-failed="true"]{color:var(--dsw-alias-state-error-primary);}\r\n.sm-ws{border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);overflow:hidden;}\r\n.sm-ws-head{display:flex;align-items:center;gap:8px;width:100%;padding:9px 12px;border:0;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;font:inherit;}\r\n.sm-ws-head:hover{background:var(--dsw-alias-bg-layer-2);}\r\n.sm-ws-title{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\r\n.sm-ws-path{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\r\n.sm-ws-count{font-size:11px;color:var(--dsw-alias-label-secondary);margin-left:auto;white-space:nowrap;}\r\n.sm-chev{width:14px;height:14px;flex:none;transition:transform 150ms ease;color:var(--dsw-alias-label-secondary);}\r\n.sm-chev[data-open="true"]{transform:rotate(90deg);}\r\n.sm-group{border-top:0.5px solid var(--dsw-alias-border-l1);}\r\n.sm-group-head{display:flex;align-items:center;gap:6px;width:100%;padding:6px 12px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;text-align:left;}\r\n.sm-group-head:hover{color:var(--dsw-alias-label-primary);}\r\n.sm-row{display:flex;align-items:center;gap:8px;padding:7px 12px;border-top:0.5px solid var(--dsw-alias-border-l1);}\r\n.sm-row:hover{background:var(--dsw-alias-bg-layer-2);}\r\n.sm-tree{border-top:0.5px solid var(--dsw-alias-border-l1);}\r\n.sm-tree-row{border-top:0;padding-top:6px;padding-bottom:6px;border-radius:var(--dsw-radius-sm);}\r\n.sm-tree-row[draggable="true"]{cursor:grab;}\r\n.sm-folder-row{cursor:pointer;color:var(--dsw-alias-label-secondary);}\r\n.sm-folder-row .sm-title{color:var(--dsw-alias-label-primary);font-weight:500;}\r\n.sm-tree .sm-row + .sm-row{border-top:0.5px solid var(--dsw-alias-border-l1);}\r\n.sm-row[data-archived="true"] .sm-title{color:var(--dsw-alias-label-secondary);}\r\n.sm-check{flex:none;width:14px;height:14px;accent-color:var(--dsw-alias-brand-primary);}\r\n.sm-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary);}\r\n.sm-meta{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8a8a);white-space:nowrap;}\r\n.sm-tag{font-size:10px;padding:1px 6px;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;}\r\n.sm-empty{padding:14px 12px;font-size:12px;color:var(--dsw-alias-label-tertiary,#8a8a8a);}\r\n.sm-import-panel{position:fixed;right:24px;bottom:76px;z-index:2147482000;width:360px;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:var(--dsw-radius-lg);border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv3);font-size:12px;color:var(--dsw-alias-label-primary);}\r\n.sm-import-title{font-size:13px;font-weight:600;}\r\n.sm-import-list{max-height:80px;overflow:auto;color:var(--dsw-alias-label-secondary);line-height:18px;word-break:break-all;}\r\n.sm-import-check{display:flex;align-items:flex-start;gap:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);cursor:pointer;}\r\n.sm-import-hint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8a8a8a);}\r\n.sm-import-check input{flex:none;margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);}\r\n.sm-import-field{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--dsw-alias-label-secondary);}\r\n.sm-import-field span{flex:none;}\r\n.sm-import-select{flex:1;min-width:0;height:28px;padding:0 6px;border-radius:var(--dsw-radius-sm);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;}\r\n.sm-list{position:relative;display:flex;flex-direction:column;gap:10px;user-select:none;}\r\n.sm-marquee{position:absolute;z-index:2;pointer-events:none;border:1px solid var(--dsw-alias-brand-primary);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);border-radius:2px;}\r\n.sm-import-actions{display:flex;justify-content:flex-end;gap:8px;}\r\n.sm-toast{position:fixed;right:24px;bottom:24px;z-index:2147482000;max-width:420px;display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:var(--dsw-radius-md);border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv3);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);}\r\n.sm-toast[data-failed="true"]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);}\r\n.sm-toast-text{max-height:120px;overflow:auto;word-break:break-word;}\r\n.sm-toast-close{flex:none;width:18px;height:18px;padding:0;border:0;background:transparent;color:inherit;cursor:pointer;font-size:16px;line-height:16px;opacity:.7;}\r\n.sm-ds-modal-box{width:560px;max-height:70vh;display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv3);}\r\n.sm-ds-path{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\r\n.sm-ds-all{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);}\r\n.sm-ds-list{display:flex;flex-direction:column;gap:2px;max-height:46vh;overflow:auto;border-top:0.5px solid var(--dsw-alias-border-l1);border-bottom:0.5px solid var(--dsw-alias-border-l1);padding:4px 0;}\r\n.sm-ds-item{display:flex;align-items:center;gap:8px;padding:6px 4px;border-radius:var(--dsw-radius-sm);cursor:pointer;}\r\n.sm-ds-item:hover{background:var(--dsw-alias-bg-layer-2);}\r\n.sm-ds-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary);}\r\n.sm-ds-meta{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8a8a);white-space:nowrap;}\r\n.sm-ds-actions{display:flex;justify-content:flex-end;gap:8px;}\r\n.sm-sync-box{--sm-blue:#3e8bff;--sm-teal:#12a594;--sm-red:#f2555a;--sm-amber:#f79009;width:620px;max-height:84vh;display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:14px;border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv3);}\r\n.sm-sync-top{display:flex;flex-direction:column;gap:3px;}\r\n.sm-sync-path{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\r\n.sm-sync-bar{display:flex;align-items:center;gap:8px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);}\r\n.sm-sync-dir{color:var(--dsw-alias-label-secondary);}\r\n.sm-sync-dir strong{color:var(--dsw-alias-label-primary);font-weight:600;}\r\n.sm-sync-bulk{display:inline-flex;align-items:center;gap:6px;padding-right:13px;}\r\n.sm-sync-note{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8a8a8a);}\r\n.sm-sync-warn{font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary);}\r\n.sm-sync-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);}\r\n.sm-sync-spacer{flex:1;}\r\n.sm-sync-list{display:flex;flex-direction:column;gap:6px;max-height:54vh;overflow:auto;padding-right:2px;}\r\n.sm-sync-entry{display:flex;flex-direction:column;gap:4px;}\r\n.sm-sync-card{display:flex;flex-direction:column;padding:8px 10px;border-radius:10px;border:1px solid color-mix(in srgb,var(--sm-tone) 28%,transparent);background:color-mix(in srgb,var(--sm-tone) 11%,var(--dsw-alias-bg-layer-1));transition:background-color 120ms ease,border-color 120ms ease;}\r\n.sm-sync-card[data-clickable="true"]{cursor:pointer;}\r\n.sm-sync-card[data-tone="export"]{--sm-tone:var(--sm-blue);}\r\n.sm-sync-card[data-tone="import"]{--sm-tone:var(--sm-teal);}\r\n.sm-sync-card[data-tone="drop"]{--sm-tone:var(--sm-red);}\r\n.sm-sync-card[data-tone="ok"]{--sm-tone:var(--dsw-alias-label-quaternary,#b8b8b8);background:transparent;border-color:var(--dsw-alias-border-l1);}\r\n.sm-sync-card[data-tone="ok"] .sm-sync-card-title{color:var(--dsw-alias-label-tertiary,#8a8a8a);}\r\n.sm-sync-card-main{display:flex;align-items:center;gap:8px;min-height:20px;}\r\n.sm-sync-card-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary);}\r\n.sm-sync-card-meta{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8a8a8a);white-space:nowrap;}\r\n.sm-sync-chips{flex:none;display:inline-flex;gap:4px;}\r\n.sm-sync-chip{appearance:none;font:inherit;font-size:11px;line-height:16px;padding:2px 9px;border-radius:999px;border:1px solid color-mix(in srgb,var(--sm-tone,var(--dsw-alias-border-l2)) 45%,transparent);background:transparent;color:var(--sm-tone,var(--dsw-alias-label-secondary));cursor:pointer;white-space:nowrap;transition:background-color 120ms ease,color 120ms ease;}\r\n.sm-sync-chip[data-tone="export"]{--sm-tone:var(--sm-blue);}\r\n.sm-sync-chip[data-tone="import"]{--sm-tone:var(--sm-teal);}\r\n.sm-sync-chip[data-tone="drop"]{--sm-tone:var(--sm-red);}\r\n.sm-sync-chip[data-tone="ok"]{--sm-tone:var(--dsw-alias-label-tertiary,#8a8a8a);}\r\n.sm-sync-chip:hover:not(:disabled){background:color-mix(in srgb,var(--sm-tone) 14%,transparent);}\r\n.sm-sync-chip[data-active="true"]{background:var(--sm-tone);color:#fff;border-color:var(--sm-tone);font-weight:600;}\r\n.sm-sync-chip[data-active="true"][data-tone="ok"]{background:transparent;color:var(--dsw-alias-label-tertiary,#8a8a8a);border-color:transparent;font-weight:400;}\r\n.sm-sync-chip:disabled{opacity:.55;cursor:default;}\r\n.sm-sync-child-list{display:flex;flex-direction:column;gap:4px;padding-left:14px;}\r\n.sm-sync-card-child{padding:6px 10px;}\r\n.sm-sync-child-mark{color:var(--dsw-alias-label-tertiary,#8a8a8a);margin-right:2px;}\r\n.sm-sync-result{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);}\r\n.sm-sync-result[data-failed="true"]{color:var(--dsw-alias-state-error-primary);}\r\n.sm-sync-actions{display:flex;align-items:center;gap:8px;}\r\n.sm-menu-icon{width:14px;height:14px;flex:none;}\r\n.smt-root{position:relative;display:flex;flex-direction:column;font-size:13px;color:var(--dsw-alias-label-primary);}\r\n.smt-chip{position:fixed;left:12px;bottom:72px;z-index:70;padding:6px 10px;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;cursor:pointer;box-shadow:var(--dsw-shadow-lv2);pointer-events:auto;}\r\n.smt-head{flex:none;display:flex;align-items:center;gap:4px;height:36px;padding:0 8px;box-sizing:border-box;color:var(--dsw-alias-label-tertiary);}\r\n.smt-head-title{font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary);overflow:hidden;white-space:nowrap;}\r\n.smt-spacer{flex:1;}\r\n.smt-icon-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}\r\n.smt-icon-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}\r\n.smt-icon-btn:disabled{opacity:.4;cursor:not-allowed;}\r\n.smt-icon-btn:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px;}\r\n.smt-scroll{flex:none;padding:0 0 8px;}\r\n.smt-ws{margin:0 0 2px;}\r\n.smt-row{position:relative;display:flex;align-items:center;gap:6px;height:32px;padding:0 8px;border-radius:var(--dsw-radius-md);cursor:pointer;color:var(--dsw-alias-label-primary);font-size:14px;line-height:20px;box-sizing:border-box;-webkit-user-select:none;user-select:none;transition:background-color 120ms ease;}\r\n.smt-row:hover{background-color:var(--dsw-alias-interactive-bg-hover);}\r\n.smt-row[data-dragover="true"]{outline:1px dashed var(--dsw-alias-brand-primary);}\r\n.smt-row[data-archived="true"] .smt-label{color:var(--dsw-alias-label-caption);}\r\n.smt-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\r\n.smt-ws-title{font-weight:600;}\r\n.smt-slot{flex:none;width:16px;height:20px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);}\r\n.smt-status{flex:none;width:16px;height:20px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);}\r\n.smt-chevron{color:var(--dsw-alias-label-caption);}\r\n.smt-arrow{transition:transform 150ms var(--ds-ease-in-out, ease);}\r\n.smt-arrow.is-open{transform:rotate(90deg);}\r\n.smt-row .smt-chevron{display:none;}\r\n@media (hover:hover){.smt-row:hover .smt-chevron{display:inline-flex;}.smt-row:hover .smt-folder{display:none;}}\r\n@media (hover:none){.smt-row .smt-chevron{display:inline-flex;}.smt-row .smt-folder{display:none;}}\r\n.smt-row.is-active .smt-folder{color:var(--dsw-alias-state-business-primary);}\r\n.smt-time{flex:none;font-size:10px;line-height:16px;color:var(--dsw-alias-label-tertiary);margin-inline-end:2px;}\r\n@media (hover:hover){.smt-row:hover .smt-time{display:none;}}\r\n.smt-acts{flex:none;display:none;align-items:center;gap:2px;}\r\n@media (hover:hover){.smt-row:hover .smt-acts{display:inline-flex;}}\r\n@media (hover:none){.smt-acts{display:inline-flex;}}\r\nhtml[data-input-modality="keyboard"] .smt-row:focus-within .smt-acts{display:inline-flex;}\r\nhtml[data-input-modality="keyboard"] .smt-row:focus-within .smt-time{display:none;}\r\n.smt-row .smt-icon-btn{width:24px;height:24px;}\r\n/* 颜色一律先和侧栏底色混成不透明色再铺：半透明叠半透明会混出第三种颜色。 */\r\n.smt-row.smt-colored{background-color:color-mix(in srgb, var(--smt-row-bg) 14%, var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base)));}\r\n.smt-row.smt-colored::before{content:"";position:absolute;left:2px;top:7px;bottom:7px;width:2.5px;border-radius:2px;background:var(--smt-row-bg);}\r\n@media (hover:hover){.smt-row.smt-colored:hover{background-color:color-mix(in srgb, var(--smt-row-bg) 24%, var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base)));}}\r\n.smt-row.smt-reject{background-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);}\r\n.smt-row.is-current .smt-label{color:var(--dsw-alias-state-business-primary);}\r\n.smt-row.is-current .smt-session{color:var(--dsw-alias-state-business-primary);}\r\n/* 文件夹框：设了色的文件夹用框把子树包起来，子项跟着这个颜色；子项自设颜色仍在框内显示自己的颜色。\r\n   框底色 = 侧栏底色 + 该颜色（不透明混色），所以框套框时不会叠出第三种颜色。\r\n   左边距 14px 正好一级缩进，子项水平位置与原来的树缩进一致。 */\r\n.smt-frame{\r\n  margin:0 8px 2px 14px;\r\n  padding:2px 0;\r\n  border-radius:6px;\r\n  background:color-mix(in srgb, var(--smt-frame-color) 9%, var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base)));\r\n  box-shadow:0 0 0 1px color-mix(in srgb, var(--smt-frame-color) 32%, transparent);\r\n}\r\n.smt-empty{padding:6px 12px;color:var(--dsw-alias-label-tertiary);font-size:12px;}\r\n.smt-err{position:absolute;left:8px;right:8px;top:40px;z-index:6;padding:6px 10px;border-radius:var(--dsw-radius-md);border:.5px solid var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv2);color:var(--dsw-alias-state-error-primary);font-size:12px;}\r\n.smt-hover{display:flex;flex-direction:column;gap:8px;max-width:280px;}\r\n.smt-hover-title{font-size:14px;line-height:20px;color:var(--dsw-alias-hovercard-label-primary);overflow-wrap:break-word;}\r\n.smt-hover-meta{font-size:12px;line-height:16px;color:var(--dsw-alias-hovercard-label-secondary);word-break:break-all;}\r\n.smt-hover-status{display:flex;align-items:center;gap:8px;font-size:12px;line-height:20px;color:var(--dsw-alias-hovercard-label-tertiary);}\r\n.smt-view-menu{min-width:200px;}\r\n.smt-modal{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;pointer-events:auto;}\r\n.smt-modal-box{width:360px;padding:16px;border-radius:12px;border:0.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv3);display:flex;flex-direction:column;gap:12px;pointer-events:auto;}\r\n.smt-modal-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary);}\r\n.smt-modal-text{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);white-space:pre-line;}\r\n.smt-modal-box input{height:32px;padding:0 10px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;}\r\n.smt-modal-box input:focus{outline:none;border-color:var(--dsw-alias-brand-primary);}\r\n.smt-modal-actions{display:flex;justify-content:flex-end;gap:8px;}\r\n.smt-modal-actions .sm-btn{height:32px;padding:0 14px;}\r\n.smt-swatches{display:grid;grid-template-columns:repeat(8,1fr);gap:7px;}\r\n.smt-swatch{position:relative;display:flex;align-items:center;justify-content:center;height:30px;padding:0;border:0;border-radius:var(--dsw-radius-md);cursor:pointer;}\r\n.smt-swatch[data-selected="true"]{box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1),0 0 0 4px var(--dsw-alias-brand-primary);}\r\n.smt-swatch-none{height:30px;border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;cursor:pointer;}\r\n.smt-swatch-none[data-selected="true"]{box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1),0 0 0 4px var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);}\r\n.smt-color-custom{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary);}\r\n.smt-color-custom input{width:36px;height:28px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:transparent;cursor:pointer;}\r\n.smt-color-custom code{font-size:11px;color:var(--dsw-alias-label-tertiary);}\r\n.smt-row.smt-drop-before{box-shadow:inset 0 2px 0 var(--dsw-alias-state-business-primary);}\r\n.smt-row.smt-drop-after{box-shadow:inset 0 -2px 0 var(--dsw-alias-state-business-primary);}\r\n.sm-rewind-action{width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;}\r\n.sm-rewind-action:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}\r\n.sm-rewind-action:disabled{opacity:.45;cursor:default;}\r\n.sm-rewind-action:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px;}\r\n.sm-rewind-fallback-row{display:flex;justify-content:flex-end;margin:2px 0 0;}\r\n[data-turn-tail]:has(.sm-rewind-action) .sm-rewind-fallback-row{display:none;}\r\n.sm-rewind-fallback{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:16px;cursor:pointer;}\r\n.sm-rewind-fallback:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}\r\n.sm-rewind-fallback:disabled{opacity:.45;cursor:default;}\r\n.sm-rewind-fallback:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px;}\r\n/* 原生操作行是 flex：copy / feedback / ... / fork / 回溯 / usage+time。 */\r\n[data-turn-tail] div:has(> .sm-rewind-action) > button:last-of-type{order:1;}\r\n[data-turn-tail] div:has(> .sm-rewind-action) > .sm-rewind-action{order:2;}\r\n[data-turn-tail] div:has(> .sm-rewind-action) > span:last-child{order:3;}\r\n';

// client/src/api.js
var API = {
  overview: "/api/session-manager/overview",
  action: "/api/session-manager/action",
  export: "/api/session-manager/export",
  tree: "/api/session-manager/tree",
  turnTree: "/api/session-manager/turn-tree",
  rewindOptions: "/api/session-manager/rewind-options",
  importUpload: "/api/session-manager/import-upload",
  deepseekUpload: "/api/session-manager/deepseek-upload",
  syncPlan: "/api/session-manager/sync-plan",
  syncApply: "/api/session-manager/sync-apply"
};
var TRUST = { "x-session-manager": "1" };
async function call(path, init) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: { ...TRUST, ...init && init.headers ? init.headers : {} }
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    payload = null;
  }
  if (!response.ok || !payload || payload.ok !== true) {
    throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`);
  }
  return payload.data;
}
var loadOverview = () => call(API.overview);
var act = (action, ids, extra) => {
  const body = { action, ids };
  if (extra && typeof extra === "object" && !Array.isArray(extra)) Object.assign(body, extra);
  return call(API.action, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
};
var doExport = (ids) => call(API.export, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ ids })
});
var loadTree = (workspaceId) => call(`${API.tree}?workspaceId=${encodeURIComponent(workspaceId)}`);
var loadRewindOptions = (id, turn, messageId) => call(`${API.rewindOptions}?id=${encodeURIComponent(id)}${Number.isInteger(turn) ? `&turn=${turn}` : ""}${messageId ? `&messageId=${encodeURIComponent(messageId)}` : ""}`);
var editTree = (body) => call(API.tree, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
var loadSyncPlan = (target) => {
  const params = new URLSearchParams();
  if (target.workspaceId) params.set("workspaceId", target.workspaceId);
  if (target.nodeId) params.set("nodeId", target.nodeId);
  if (target.sessionId) params.set("sessionId", target.sessionId);
  return call(`${API.syncPlan}?${params.toString()}`);
};
var applySync = (target, overrides) => call(API.syncApply, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    workspaceId: target.workspaceId || "",
    nodeId: target.nodeId || "",
    sessionId: target.sessionId || "",
    overrides: overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {}
  })
});

// client/src/host.js
function hostRequire(id) {
  try {
    return typeof require === "function" ? require(id) : null;
  } catch {
    return null;
  }
}

// client/src/react.js
var ReactModule = hostRequire("react") || {};
var React = ReactModule.default || ReactModule;
var h = React.createElement;
var ReactDOM = hostRequire("react-dom");

// client/src/ui.js
var UI = hostRequire("@deepseek-ai/dsh-client-ui-primitives") || {};
function portalToBody(node) {
  if (ReactDOM && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined") {
    return ReactDOM.createPortal(node, document.body);
  }
  return node;
}
function FallbackGlyph(props) {
  const size = props && props.size ? props.size : 14;
  return h(
    "svg",
    { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
    h("rect", { x: 3, y: 3, width: 10, height: 10, rx: 2, stroke: "currentColor", strokeWidth: 1.2 })
  );
}
var glyph = (name2) => typeof UI[name2] === "function" ? UI[name2] : FallbackGlyph;
var IconFolderClose = glyph("IconFolderCloseRegular");
var IconFolderOpen = glyph("IconFolderOpenRegular");
var IconArrow = glyph("IconTriangleRightFillRegular");
var IconNewChat = glyph("IconNewChatOutlineRegular");
var IconEllipsis = glyph("IconEllipsisOutlineRegular");
var IconSliders = glyph("IconSlidersTwoOutlineRegular");
var IconProjectAdd = glyph("IconProjectAddOutlineRegular");
var IconArchive = glyph("IconArchiveOutlineRegular");
var IconUnarchive = glyph("IconUnarchiveOutlineRegular");
var IconArchiveOff = glyph("IconArchiveOffOutlineRegular");
var IconQueue = glyph("IconQueueOutlineRegular");
var IconRefresh = glyph("IconRefreshOutlineRegular");
var IconClock = glyph("IconClockOutlineRegular");
var IconChevronsUpDown = glyph("IconChevronsUpDownOutlineRegular");
var IconFolderAdd = glyph("IconProjectAddOutlineRegular");
var IconEdit = glyph("IconEditOutlineRegular");
var IconTrash = glyph("IconTrashOutlineRegular");
var StateDot = typeof UI.StateDot === "function" ? UI.StateDot : null;
var HoverCard = typeof UI.HoverCard === "function" ? UI.HoverCard : null;
var MenuUi = typeof UI.Menu === "function" ? UI.Menu : null;
var TooltipUi = typeof UI.Tooltip === "function" ? UI.Tooltip : null;
function SessionIcon(props) {
  const size = props && props.size ? props.size : 16;
  return h(
    "svg",
    { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
    h("path", {
      d: "M3.4 3.6h9.2a1.1 1.1 0 0 1 1.1 1.1v5a1.1 1.1 0 0 1-1.1 1.1H7.6L5 13.1v-2.3H3.4a1.1 1.1 0 0 1-1.1-1.1v-5a1.1 1.1 0 0 1 1.1-1.1Z",
      stroke: "currentColor",
      strokeWidth: 1.2,
      strokeLinejoin: "round"
    })
  );
}
var COLOR_PALETTE = [
  { label: "海蓝", value: "#3e8bff" },
  { label: "靛蓝", value: "#5b5bd6" },
  { label: "紫罗兰", value: "#8e4ec6" },
  { label: "桃粉", value: "#e93d82" },
  { label: "珊瑚红", value: "#f2555a" },
  { label: "琥珀橙", value: "#f79009" },
  { label: "柠檬黄", value: "#f5d90a" },
  { label: "青柠", value: "#b6e05a" },
  { label: "森林绿", value: "#3fa45b" },
  { label: "松石青", value: "#12a594" },
  { label: "咖啡棕", value: "#a18072" },
  { label: "石板灰", value: "#8b8d98" },
  { label: "天蓝", value: "#38bdf8" },
  { label: "青碧", value: "#2dd4bf" },
  { label: "草绿", value: "#84cc16" },
  { label: "橄榄", value: "#a3a635" },
  { label: "沙金", value: "#d4a72c" },
  { label: "砖红", value: "#c2410c" },
  { label: "玫红", value: "#f43f5e" },
  { label: "藕紫", value: "#c084fc" },
  { label: "深紫", value: "#7c3aed" },
  { label: "石墨", value: "#4b5563" },
  { label: "雾灰", value: "#9ca3af" },
  { label: "奶油", value: "#fde68a" }
];
function isHexColor(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}
function ColorDotIcon() {
  return h(
    "svg",
    { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" },
    h("circle", { cx: 8, cy: 4.9, r: 2.2, fill: "#f2555a" }),
    h("circle", { cx: 4.9, cy: 9.8, r: 2.2, fill: "#3fa45b" }),
    h("circle", { cx: 11.1, cy: 9.8, r: 2.2, fill: "#3e8bff" })
  );
}

// client/src/buses.js
function makeBus() {
  return {
    listeners: /* @__PURE__ */ new Set(),
    pending: null,
    send(payload) {
      if (this.listeners.size === 0) {
        this.pending = payload;
        return false;
      }
      for (const listener of this.listeners) listener(payload);
      return true;
    },
    subscribe(listener) {
      this.listeners.add(listener);
      if (this.pending) {
        const pending = this.pending;
        this.pending = null;
        listener(pending);
      }
      return () => this.listeners.delete(listener);
    }
  };
}
var SHARED_BUS_KEY = "__dshSambanksSessionManagerBuses";
var sharedBuses = (() => {
  const existing = globalThis[SHARED_BUS_KEY];
  const created = existing && existing.color && existing.confirm && existing.folder ? existing : { color: makeBus(), confirm: makeBus(), folder: { run: null } };
  if (!created.sync) created.sync = makeBus();
  globalThis[SHARED_BUS_KEY] = created;
  return created;
})();
var colorBus = sharedBuses.color;
var confirmBus = sharedBuses.confirm;
var folderMenuBus = sharedBuses.folder;
var syncBus = sharedBuses.sync;
var repairing = /* @__PURE__ */ new Set();
var currentSessionRef = { id: "" };
var pluginContext = { ctx: null };
function requestConfirm(request) {
  if (confirmBus.send(request)) return;
  if (typeof window !== "undefined" && typeof window.confirm === "function") {
    if (window.confirm(request.message || request.title || "确认？")) {
      if (typeof request.onOk === "function") void request.onOk();
    }
  }
}
function requestInfo(title, message) {
  if (confirmBus.send({ title, message, cancelLabel: null, confirmLabel: "确定", danger: false })) return;
  if (typeof window !== "undefined" && typeof window.alert === "function") window.alert(message || title);
}
var FOLDER_TARGET = "session-manager.folder";

// client/src/sessionView.js
async function afterSessionsDeleted(ids, options = {}) {
  const ctx = pluginContext.ctx;
  const wanted = (Array.isArray(ids) ? ids : [ids]).map((id) => String(id || "")).filter(Boolean);
  if (!ctx || wanted.length === 0 || typeof ctx.get !== "function") return;
  const sessions = ctx.get("sessions");
  let remaining = [];
  try {
    if (sessions && typeof sessions.refresh === "function") await sessions.refresh();
    const snapshot = sessions && sessions.list && typeof sessions.list.getSnapshot === "function" ? sessions.list.getSnapshot() : null;
    if (snapshot && Array.isArray(snapshot.ids)) remaining = snapshot.ids.slice();
  } catch {
  }
  if (options.wasCurrent !== true) return;
  const next = remaining.find((id) => !wanted.includes(id));
  if (!next) return;
  const uiWorkspace = ctx.get("uiWorkspace");
  try {
    if (uiWorkspace && typeof uiWorkspace.openSession === "function") uiWorkspace.openSession(next);
  } catch {
  }
}

// client/src/sidebar/ConfirmDialogHost.js
function ConfirmDialogHost() {
  const [request, setRequest] = React.useState(null);
  React.useEffect(
    () => confirmBus.subscribe((next) => setRequest({ cancelLabel: "取消", confirmLabel: "确定", ...next })),
    []
  );
  if (!request) return null;
  const close = () => setRequest(null);
  const accept = async () => {
    const current = request;
    setRequest(null);
    if (typeof current.onOk === "function") await current.onOk();
  };
  return portalToBody(
    h(
      "div",
      { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: close },
      h(
        "div",
        { className: "smt-modal-box", onClick: (event) => event.stopPropagation() },
        h("div", { className: "smt-modal-title" }, request.title || "确认"),
        request.message ? h("div", { className: "smt-modal-text" }, request.message) : null,
        h(
          "div",
          { className: "smt-modal-actions" },
          request.cancelLabel === null ? null : h("button", { className: "sm-btn", type: "button", onClick: close }, request.cancelLabel || "取消"),
          h(
            "button",
            { className: "sm-btn", type: "button", "data-kind": request.danger ? "danger" : void 0, onClick: accept },
            request.confirmLabel || "确定"
          )
        )
      )
    )
  );
}

// client/src/format.js
function formatTime(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function formatSize(bytes) {
  if (typeof bytes !== "number" || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function sameFsPath(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length === 0 || right.length === 0) return false;
  const norm = (value) => value.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
  return norm(left) === norm(right);
}
function shortTime(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  const delta = Date.now() - value;
  if (delta < 60 * 1e3) return "刚刚";
  if (delta < 60 * 60 * 1e3) return `${Math.floor(delta / 6e4)}分钟`;
  if (delta < 24 * 60 * 60 * 1e3) return `${Math.floor(delta / 36e5)}小时`;
  if (delta < 7 * 24 * 60 * 60 * 1e3) return `${Math.floor(delta / 864e5)}天`;
  const date = new Date(value);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
function longTime(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "";
  const delta = Date.now() - value;
  if (delta < 60 * 1e3) return "刚刚";
  if (delta < 60 * 60 * 1e3) return `${Math.floor(delta / 6e4)}分钟前`;
  if (delta < 24 * 60 * 60 * 1e3) return `${Math.floor(delta / 36e5)}小时前`;
  if (delta < 7 * 24 * 60 * 60 * 1e3) return `${Math.floor(delta / 864e5)}天前`;
  const date = new Date(value);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

// client/src/sidebar/TreeSidebar.js
function TreeSidebar(props) {
  const [state, setState] = React.useState({ error: null, workspaces: [], trees: {}, sessions: /* @__PURE__ */ new Map(), colors: {} });
  const [collapsedWs, setCollapsedWs] = React.useState(() => /* @__PURE__ */ new Set());
  const [collapsedNodes, setCollapsedNodes] = React.useState(() => /* @__PURE__ */ new Set());
  const [dragOver, setDragOver] = React.useState(null);
  const [dragPayload, setDragPayload] = React.useState(null);
  const [wsDrop, setWsDrop] = React.useState(null);
  const [rowDrop, setRowDrop] = React.useState(null);
  const [rejectId, setRejectId] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [visible, setVisible] = React.useState(true);
  const [dialog, setDialog] = React.useState(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const [sortRecent, setSortRecent] = React.useState(true);
  const [sortMenu, setSortMenu] = React.useState(false);
  const [wsMenu, setWsMenu] = React.useState(null);
  const [picker, setPicker] = React.useState(null);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const rejectTimer = React.useRef(0);
  const viewLoaded = React.useRef(false);
  const contextMenu = typeof props.useContextMenu === "function" ? props.useContextMenu() : null;
  const getTriggerProps = contextMenu && typeof contextMenu.getTriggerProps === "function" ? contextMenu.getTriggerProps : null;
  const nativeMenu = (target, fallback) => {
    const native = getTriggerProps ? getTriggerProps(target) : null;
    const base = native || fallback || {};
    const original = base.onContextMenu;
    const originalKey = base.onKeyDown;
    const closeCustom = () => {
      setWsMenu(null);
      setSortMenu(false);
    };
    return {
      ...base,
      onContextMenu: (event) => {
        closeCustom();
        if (typeof original === "function") original(event);
        else if (fallback && typeof fallback.onContextMenu === "function") fallback.onContextMenu(event);
      },
      ...typeof originalKey === "function" ? {
        onKeyDown: (event) => {
          closeCustom();
          originalKey(event);
        }
      } : {}
    };
  };
  const statuses = typeof props.useSessionStatus === "function" ? props.useSessionStatus((snapshot) => snapshot) : null;
  const currentSessionId = typeof props.useSessions === "function" ? props.useSessions((snapshot) => {
    const rows = snapshot && snapshot.byId ? Object.values(snapshot.byId) : [];
    const hit = rows.find((row) => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0);
    return hit ? hit.id : "";
  }) : "";
  currentSessionRef.id = currentSessionId || "";
  const blankKey = typeof props.useSessions === "function" ? props.useSessions((snapshot) => {
    const rows = snapshot && snapshot.byId ? Object.values(snapshot.byId) : [];
    const hit = rows.find(
      (row) => row && row.blank === true && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0
    );
    return hit ? `${hit.id}\0${hit.cwd || ""}` : "";
  }) : "";
  const [blankSessionId, blankCwd] = blankKey ? blankKey.split("\0") : ["", ""];
  const refresh = React.useCallback(async () => {
    try {
      const overview = await call(API.overview);
      if (overview.view && !viewLoaded.current) {
        viewLoaded.current = true;
        setSortRecent(overview.view.sort !== "manual");
        setShowArchived(overview.view.showArchived === true);
      }
      const workspaces = overview.workspaces || [];
      const trees = {};
      await Promise.all(
        workspaces.map(async (workspace) => {
          try {
            trees[workspace.id] = (await loadTree(workspace.id)).tree;
          } catch {
            trees[workspace.id] = { nodes: [] };
          }
        })
      );
      const sessions = /* @__PURE__ */ new Map();
      for (const workspace of workspaces) for (const item of workspace.sessions) sessions.set(item.id, { ...item, workspaceId: workspace.id });
      for (const item of overview.ungrouped || []) sessions.set(item.id, { ...item, workspaceId: null });
      const repairs = [];
      for (const workspace of workspaces) {
        const tree = trees[workspace.id];
        if (!tree || !Array.isArray(tree.nodes)) continue;
        const prune = (nodes) => {
          const out = [];
          for (const node of nodes) {
            if (!node || typeof node !== "object") continue;
            if (node.type === "session" && node.sessionId) {
              const meta = sessions.get(node.sessionId);
              if (meta && meta.workspaceId !== void 0 && meta.workspaceId !== workspace.id) {
                const key = `${workspace.id}:${node.sessionId}`;
                if (!repairing.has(key)) {
                  repairing.add(key);
                  repairs.push({ workspaceId: workspace.id, sessionId: node.sessionId });
                }
                continue;
              }
              out.push(node);
              continue;
            }
            if (node.type === "folder") {
              out.push({ ...node, children: prune(Array.isArray(node.children) ? node.children : []) });
              continue;
            }
            out.push(node);
          }
          return out;
        };
        tree.nodes = prune(tree.nodes);
      }
      if (repairs.length > 0) {
        void Promise.all(
          repairs.map(
            (repair) => editTree({ workspaceId: repair.workspaceId, op: "removeSession", sessionId: repair.sessionId }).catch(() => void 0).finally(() => repairing.delete(`${repair.workspaceId}:${repair.sessionId}`))
          )
        );
      }
      setState({ error: null, workspaces, trees, sessions, colors: overview.colors || {} });
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
  }, []);
  const archivedKey = typeof props.useWorkspaces === "function" ? props.useWorkspaces((snapshot) => Array.isArray(snapshot.archivedSessionIds) ? snapshot.archivedSessionIds.join(",") : "") : "";
  const titlesKey = typeof props.useSessions === "function" ? props.useSessions((snapshot) => {
    if (!snapshot || !Array.isArray(snapshot.ids)) return "";
    return snapshot.ids.map((id) => `${id}:${snapshot.byId && snapshot.byId[id] ? snapshot.byId[id].title || "" : ""}`).join("\n");
  }) : "";
  React.useEffect(() => {
    const timer = setTimeout(() => refresh(), 120);
    return () => clearTimeout(timer);
  }, [archivedKey, refresh]);
  React.useEffect(() => {
    const timer = setTimeout(() => refresh(), 400);
    return () => clearTimeout(timer);
  }, [titlesKey, refresh]);
  React.useEffect(() => {
    const timer = setInterval(() => refresh(), 8e3);
    return () => clearInterval(timer);
  }, [refresh]);
  React.useEffect(() => {
    refresh();
  }, [refresh]);
  React.useEffect(() => {
    const handler = () => refresh();
    window.addEventListener("session-manager:refresh", handler);
    return () => window.removeEventListener("session-manager:refresh", handler);
  }, [refresh]);
  React.useEffect(
    () => colorBus.subscribe((target) => {
      const known = target.kind === "folder" ? target.color : stateRef.current.colors[target.sessionId];
      setPicker({ ...target, draft: known || "" });
    }),
    []
  );
  React.useEffect(() => {
    if (!state.error) return void 0;
    const timer = setTimeout(() => setState((current) => ({ ...current, error: null })), 4e3);
    return () => clearTimeout(timer);
  }, [state.error]);
  React.useEffect(() => () => clearTimeout(rejectTimer.current), []);
  const applyTree = (workspaceId, data) => {
    setState((current) => ({
      ...current,
      trees: { ...current.trees, [workspaceId]: data.tree || { nodes: [] } },
      colors: data.colors || current.colors
    }));
  };
  const run = async (workspaceId, body) => {
    setBusy(true);
    try {
      const data = await editTree({ workspaceId, ...body });
      if (data.tree) applyTree(workspaceId, data);
      else if (data.colors) setState((current) => ({ ...current, colors: data.colors }));
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    } finally {
      setBusy(false);
    }
  };
  const startDrag = (event, payload) => {
    setDragPayload(payload);
    try {
      event.dataTransfer.setData("text/plain", JSON.stringify(payload));
      event.dataTransfer.effectAllowed = "move";
    } catch {
    }
  };
  const endDrag = () => {
    setDragPayload(null);
    setWsDrop(null);
    setRowDrop(null);
    setDragOver(null);
  };
  const askText = (title, value, onOk) => {
    setWsMenu(null);
    setSortMenu(false);
    setDialog({ title, value: value || "", onOk });
  };
  const askConfirm = (request) => requestConfirm(request);
  const menuAction = async (action, ids, extra) => {
    setBusy(true);
    try {
      await act(action, ids, extra);
      await refresh();
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    } finally {
      setBusy(false);
    }
  };
  const toggleArchive = (sessionId, archived) => {
    if (busy) return;
    void menuAction(archived ? "unarchive" : "archive", [sessionId]);
  };
  const renameSession = (sessionId, title) => {
    askText("重命名会话", title, (next) => {
      if (!next || next === title) return;
      void menuAction("rename", [sessionId], { title: next });
    });
  };
  const openPoint = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: rect.left, y: rect.bottom + 2 };
  };
  const openSessionMenu = (event, sessionId, title) => {
    event.preventDefault();
    event.stopPropagation();
    setWsMenu(null);
    setSortMenu(false);
    if (typeof props.openSessionMenu === "function") props.openSessionMenu(sessionId, title, openPoint(event));
  };
  const openWorkspaceMenu = (event, workspace) => {
    event.preventDefault();
    event.stopPropagation();
    if (typeof props.closeContextMenus === "function") props.closeContextMenus();
    setSortMenu(false);
    const rect = event.currentTarget && typeof event.currentTarget.getBoundingClientRect === "function" ? event.currentTarget.getBoundingClientRect() : null;
    setWsMenu({
      workspace,
      x: event.clientX || (rect ? rect.left : 12),
      y: event.clientY || (rect ? rect.bottom + 2 : 80)
    });
  };
  const openFolderMenu = (event, node, workspaceId) => {
    event.preventDefault();
    event.stopPropagation();
    setWsMenu(null);
    setSortMenu(false);
    if (typeof props.openFolderMenu === "function") {
      props.openFolderMenu(
        { workspaceId, nodeId: node.id, title: node.title || "文件夹", color: node.color || "" },
        openPoint(event)
      );
    }
  };
  React.useEffect(() => {
    folderMenuBus.run = (action, value) => {
      if (!value) return;
      if (action === "newFolder") {
        askText("新建文件夹", "新建文件夹", (title) => run(value.workspaceId, { op: "createFolder", parentId: value.nodeId, title }));
      } else if (action === "newWorkspaceFolder") {
        askText("新建文件夹", "新建文件夹", (title) => run(value.workspaceId, { op: "createFolder", parentId: null, title }));
      } else if (action === "rename") {
        askText("重命名文件夹", value.title || "", (title) => {
          if (title && title !== value.title) run(value.workspaceId, { op: "rename", nodeId: value.nodeId, title });
        });
      } else if (action === "delete") {
        askConfirm({
          title: "删除文件夹",
          message: `删除「${value.title || "文件夹"}」？里面的内容会移到上一层，不会被删除。`,
          confirmLabel: "删除",
          danger: true,
          onOk: () => run(value.workspaceId, { op: "delete", nodeId: value.nodeId })
        });
      } else if (action === "color") {
        colorBus.send({ kind: "folder", workspaceId: value.workspaceId, nodeId: value.nodeId, title: value.title, color: value.color });
      }
    };
  });
  const parseDrop = (event) => {
    try {
      return JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch {
      return null;
    }
  };
  const findNodeIn = (nodes, id) => {
    for (const node of nodes || []) {
      if (!node || typeof node !== "object") continue;
      if (node.id === id) return node;
      if (Array.isArray(node.children)) {
        const hit = findNodeIn(node.children, id);
        if (hit) return hit;
      }
    }
    return null;
  };
  const subtreeContains = (node, id) => {
    if (!node || !Array.isArray(node.children)) return false;
    for (const child of node.children) {
      if (!child || typeof child !== "object") continue;
      if (child.id === id || child.type === "session" && child.sessionId === id || subtreeContains(child, id)) return true;
    }
    return false;
  };
  const flashReject = (nodeId) => {
    clearTimeout(rejectTimer.current);
    setRejectId(nodeId);
    rejectTimer.current = setTimeout(() => setRejectId(null), 700);
  };
  const onDropInto = (event, workspaceId, parentId) => {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(null);
    const payload = parseDrop(event);
    if (!payload) return;
    if ((payload.kind === "session" || payload.kind === "folder") && payload.fromWorkspaceId && payload.fromWorkspaceId !== workspaceId) {
      flashReject(payload.sessionId || payload.nodeId);
      return;
    }
    if (payload.nodeId) {
      const nodes = stateRef.current.trees[workspaceId] ? stateRef.current.trees[workspaceId].nodes : [];
      const dragged = findNodeIn(nodes, payload.nodeId);
      if (parentId && dragged && (parentId === payload.nodeId || subtreeContains(dragged, parentId))) {
        flashReject(payload.nodeId);
        return;
      }
      run(workspaceId, { op: "move", nodeId: payload.nodeId, parentId });
    } else if (payload.sessionId) {
      run(workspaceId, { op: "addSession", sessionId: payload.sessionId, parentId });
    }
  };
  const siblingsOf = (workspaceId, parentId) => {
    const nodes = (stateRef.current.trees[workspaceId] || { nodes: [] }).nodes;
    if (!parentId) return nodes;
    const parent = findNodeIn(nodes, parentId);
    return parent && Array.isArray(parent.children) ? parent.children : null;
  };
  const orderSiblings = (list) => [...list || []].sort(
    (left, right) => (left && left.type === "folder" ? 1 : 0) - (right && right.type === "folder" ? 1 : 0)
  );
  const dropBesideIndex = (workspaceId, parentId, targetId, edge, draggedId) => {
    const list = siblingsOf(workspaceId, parentId);
    if (!list) return void 0;
    const rest = list.filter((node) => !node || node.id !== draggedId);
    if (!targetId) return 0;
    const ordered = orderSiblings(list);
    const at = ordered.findIndex((node) => node && node.id === targetId);
    if (at < 0) return 0;
    const anchor = edge === "after" ? ordered.slice(at + 1).find((node) => node && node.id !== draggedId) : ordered[at];
    if (!anchor || anchor.id === draggedId) return rest.length;
    const index = rest.findIndex((node) => node && node.id === anchor.id);
    return index < 0 ? rest.length : index;
  };
  const edgeOf = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
  };
  const dropZone = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = (event.clientY - rect.top) / (rect.height || 1);
    if (offset < 0.25) return "before";
    if (offset > 0.75) return "after";
    return "into";
  };
  const rowDropKey = (workspaceId, key) => `${workspaceId}:${key}`;
  const onDropBeside = (event, workspaceId, parentId, targetId, edge) => {
    event.preventDefault();
    event.stopPropagation();
    setRowDrop(null);
    setDragOver(null);
    const payload = parseDrop(event) || dragPayload;
    if (!payload || payload.kind === "workspace") return;
    if (payload.fromWorkspaceId && payload.fromWorkspaceId !== workspaceId) {
      flashReject(payload.sessionId || payload.nodeId);
      return;
    }
    const draggedId = payload.nodeId || (payload.sessionId ? `node-${payload.sessionId}` : "");
    if (!draggedId || draggedId === targetId) return;
    const index = dropBesideIndex(workspaceId, parentId, targetId, edge, draggedId);
    if (index === void 0) return;
    if (payload.nodeId) run(workspaceId, { op: "move", nodeId: payload.nodeId, parentId, index });
    else if (payload.sessionId) run(workspaceId, { op: "addSession", sessionId: payload.sessionId, parentId, index });
  };
  const reorderWorkspace = async (draggedId, targetId, edge) => {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const list = stateRef.current.workspaces.filter((workspace) => workspace.id !== draggedId);
    const at = list.findIndex((workspace) => workspace.id === targetId);
    if (at < 0) return;
    const beforeId = edge === "after" ? list[at + 1] ? list[at + 1].id : void 0 : list[at].id;
    setBusy(true);
    try {
      await props.moveWorkspace(draggedId, beforeId);
      await refresh();
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    } finally {
      setBusy(false);
    }
  };
  const sessionMeta = (sessionId) => state.sessions.get(sessionId);
  const isSubagentSession = (sessionId) => {
    const meta = sessionMeta(sessionId);
    return Boolean(meta && meta.origin === "subagent");
  };
  const sessionTitle = (sessionId) => {
    const meta = sessionMeta(sessionId);
    return meta && meta.title ? meta.title : sessionId;
  };
  const statusOf = (sessionId) => {
    const entry = statuses && typeof statuses.get === "function" ? statuses.get(sessionId) : void 0;
    if (!entry) return null;
    if (entry.pendingInteraction) return { state: "warning", label: "待处理" };
    if (entry.running === true) return { state: "ongoing", label: "运行中" };
    if (entry.completionUnread === true) {
      return entry.completionFailed === true ? { state: "error", label: "运行出错" } : { state: "done", label: "未读" };
    }
    return null;
  };
  const statusDot = (status, size) => StateDot && status ? h(StateDot, { state: status.state, size: size || (status.state === "ongoing" ? 14 : 10) }) : null;
  const rowPaint = (color, archived) => {
    if (archived || !isHexColor(color)) return null;
    return { className: " smt-colored", style: { "--smt-row-bg": color } };
  };
  const hoverCard = (anchor, content, copyText) => {
    if (!HoverCard) return anchor;
    return h(HoverCard, {
      anchor,
      content,
      openDelayMs: 700,
      copyText,
      copyLabel: "复制路径",
      copiedLabel: "已复制"
    });
  };
  const renderSessionRow = (sessionId, workspaceId, depth, parentId) => {
    const meta = sessionMeta(sessionId);
    if (!meta) return null;
    if (meta.origin === "subagent") return null;
    if (workspaceId && meta.workspaceId !== void 0 && meta.workspaceId !== workspaceId) return null;
    if (meta.archived && !showArchived) return null;
    const title = meta.title || sessionId;
    const archived = meta.archived === true;
    const status = statusOf(sessionId);
    const paint = rowPaint(state.colors[sessionId], archived);
    const dropKey = rowDropKey(workspaceId, sessionId);
    const row = h(
      "div",
      {
        key: `session:${sessionId}`,
        className: `smt-row${paint ? paint.className : ""}${sessionId === currentSessionId ? " is-current" : ""}${rejectId === sessionId ? " smt-reject" : ""}${rowDrop && rowDrop.key === dropKey ? ` smt-drop-${rowDrop.edge}` : ""}`,
        style: { paddingLeft: `${20 + depth * 14}px`, ...paint ? paint.style : {} },
        draggable: true,
        "data-archived": archived ? "true" : "false",
        "data-dragover": dragOver === `${workspaceId}:${sessionId}` ? "true" : "false",
        onDragStart: (event) => startDrag(event, { kind: "session", sessionId, fromWorkspaceId: workspaceId }),
        onDragEnd: endDrag,
        onDragOver: (event) => {
          if (!dragPayload || dragPayload.kind === "workspace") return;
          event.preventDefault();
          event.stopPropagation();
          const edge = edgeOf(event);
          if (!rowDrop || rowDrop.key !== dropKey || rowDrop.edge !== edge) setRowDrop({ key: dropKey, edge });
        },
        onDragLeave: () => setRowDrop((current) => current && current.key === dropKey ? null : current),
        onDrop: (event) => {
          const edge = edgeOf(event);
          onDropBeside(event, workspaceId, parentId ?? null, `node-${sessionId}`, edge);
        },
        ...nativeMenu(
          { kind: "session", value: { sessionId, displayTitle: title } },
          { onContextMenu: (event) => openSessionMenu(event, sessionId, title) }
        ),
        onClick: () => {
          if (archived) {
            if (typeof props.notifyToast === "function") props.notifyToast("已归档的会话不能打开，请先在右键菜单里取消归档。");
            return;
          }
          props.openSession(sessionId);
        }
      },
      h("span", { className: "smt-slot smt-session" }, status ? statusDot(status, status.state === "ongoing" ? 14 : 12) : h(SessionIcon, { size: 16 })),
      h(
        "span",
        {
          className: "smt-label",
          onDoubleClick: (event) => {
            event.stopPropagation();
            renameSession(sessionId, title);
          }
        },
        title
      ),
      h("span", { className: "smt-time" }, shortTime(meta.createdAt)),
      h(
        "span",
        { className: "smt-acts" },
        h(
          "button",
          {
            className: "smt-icon-btn",
            type: "button",
            title: archived ? "取消归档" : "归档",
            onClick: (event) => {
              event.stopPropagation();
              toggleArchive(sessionId, archived);
            }
          },
          h(archived ? IconUnarchive : IconArchive, { size: 14 })
        ),
        h(
          "button",
          {
            className: "smt-icon-btn",
            type: "button",
            title: "更多",
            onClick: (event) => openSessionMenu(event, sessionId, title)
          },
          h(IconEllipsis, { size: 14 })
        )
      )
    );
    const card = h(
      "div",
      { className: "smt-hover" },
      h("div", { className: "smt-hover-title" }, title),
      meta.cwd ? h("div", { className: "smt-hover-meta" }, meta.cwd) : null,
      meta.createdAt ? h("div", { className: "smt-hover-meta" }, longTime(meta.createdAt)) : null,
      h("div", { className: "smt-hover-status" }, statusDot(status || { state: "idle", label: "空闲" }, 10), status && status.label || "空闲"),
      archived ? h("div", { className: "smt-hover-status" }, h(IconArchive, { size: 14 }), "已归档") : null
    );
    return hoverCard(row, card, meta.cwd);
  };
  const renderFolderRow = (workspaceId, node, depth, parentId) => {
    const collapsed = collapsedNodes.has(node.id);
    const children = Array.isArray(node.children) ? node.children : [];
    const orderedChildren = [...children].sort((left, right) => (left.type === "folder" ? 1 : 0) - (right.type === "folder" ? 1 : 0));
    const frameColor = isHexColor(node.color) ? node.color : "";
    const paint = rowPaint(node.color, false);
    const active = currentSessionId ? subtreeContains(node, currentSessionId) : false;
    const dropKey = rowDropKey(workspaceId, node.id);
    return h(
      "div",
      { key: `${workspaceId}:${node.id}`, className: "smt-node" },
      h(
        "div",
        {
          className: `smt-row smt-folder-row${paint ? paint.className : ""}${active ? " is-active" : ""}${rejectId === node.id ? " smt-reject" : ""}${rowDrop && rowDrop.key === dropKey ? ` smt-drop-${rowDrop.edge}` : ""}`,
          style: { paddingLeft: `${20 + depth * 14}px`, ...paint ? paint.style : {} },
          draggable: true,
          role: "treeitem",
          "aria-expanded": collapsed ? "false" : "true",
          "data-dragover": dragOver === `${workspaceId}:${node.id}` ? "true" : "false",
          onDragStart: (event) => startDrag(event, { kind: "folder", nodeId: node.id, fromWorkspaceId: workspaceId }),
          onDragEnd: endDrag,
          onDragOver: (event) => {
            if (dragPayload && dragPayload.kind === "workspace") return;
            event.preventDefault();
            event.stopPropagation();
            const zone = dropZone(event);
            if (zone !== "into") {
              setDragOver((current) => current === `${workspaceId}:${node.id}` ? null : current);
              if (!rowDrop || rowDrop.key !== dropKey || rowDrop.edge !== zone) setRowDrop({ key: dropKey, edge: zone });
              return;
            }
            setRowDrop((current) => current && current.key === dropKey ? null : current);
            if (dragOver !== `${workspaceId}:${node.id}`) setDragOver(`${workspaceId}:${node.id}`);
          },
          onDragLeave: () => {
            setDragOver((current) => current === `${workspaceId}:${node.id}` ? null : current);
            setRowDrop((current) => current && current.key === dropKey ? null : current);
          },
          onDrop: (event) => {
            if (dragPayload && dragPayload.kind === "workspace") return;
            const zone = dropZone(event);
            if (zone !== "into") {
              onDropBeside(event, workspaceId, parentId ?? null, node.id, zone);
              return;
            }
            setRowDrop(null);
            onDropInto(event, workspaceId, node.id);
          },
          ...nativeMenu(
            { kind: FOLDER_TARGET, value: { workspaceId, nodeId: node.id, title: node.title || "文件夹", color: node.color || "" } },
            { onContextMenu: (event) => openFolderMenu(event, node, workspaceId) }
          ),
          onClick: () => setCollapsedNodes((current) => {
            const next = new Set(current);
            if (next.has(node.id)) next.delete(node.id);
            else next.add(node.id);
            return next;
          })
        },
        h("span", { className: "smt-slot smt-folder" }, h(collapsed ? IconFolderClose : IconFolderOpen, { size: 16 })),
        h("span", { className: "smt-slot smt-chevron" }, h(IconArrow, { size: 12, className: `smt-arrow${collapsed ? "" : " is-open"}` })),
        h("span", { className: "smt-label" }, node.title || "文件夹"),
        h(
          "span",
          { className: "smt-acts" },
          h(
            "button",
            {
              className: "smt-icon-btn",
              type: "button",
              title: "新建子文件夹",
              onClick: (event) => {
                event.stopPropagation();
                askText("新建文件夹", "新建文件夹", (title) => run(workspaceId, { op: "createFolder", parentId: node.id, title }));
              }
            },
            h(IconFolderAdd, { size: 14 })
          ),
          h(
            "button",
            {
              className: "smt-icon-btn",
              type: "button",
              title: "更多",
              onClick: (event) => openFolderMenu(event, node, workspaceId)
            },
            h(IconEllipsis, { size: 14 })
          )
        )
      ),
      collapsed ? null : frameColor && orderedChildren.length > 0 ? (
        // 框自带 14px 左缩进，所以子项深度不 +1，最终水平位置与原缩进一致。
        h(
          "div",
          { className: "smt-frame", style: { "--smt-frame-color": frameColor } },
          orderedChildren.map((child) => renderNode(workspaceId, child, depth, node.id))
        )
      ) : orderedChildren.map((child) => renderNode(workspaceId, child, depth + 1, node.id))
    );
  };
  const renderNode = (workspaceId, node, depth, parentId) => {
    if (!node || typeof node !== "object") return null;
    if (node.type === "folder") return renderFolderRow(workspaceId, node, depth, parentId);
    if (node.type === "session" && node.sessionId) {
      if (isSubagentSession(node.sessionId)) return null;
      return renderSessionRow(node.sessionId, workspaceId, depth, parentId);
    }
    return null;
  };
  const renderBlankRow = (workspaceId, sessionId) => h(
    "div",
    {
      key: `blank:${sessionId}`,
      className: "smt-row is-current is-blank",
      style: { paddingLeft: "20px" },
      onClick: () => props.openSession(sessionId),
      title: "新会话（发出首轮对话后成为正式会话）"
    },
    h("span", { className: "smt-slot smt-session" }, h(SessionIcon, { size: 16 })),
    h("span", { className: "smt-label" }, "新会话")
  );
  const renderWorkspace = (workspace) => {
    const tree = state.trees[workspace.id] || { nodes: [] };
    const open = !collapsedWs.has(workspace.id);
    const inTree = /* @__PURE__ */ new Set();
    const walk = (nodes) => {
      for (const node of nodes || []) {
        if (node.type === "session" && node.sessionId) inTree.add(node.sessionId);
        if (Array.isArray(node.children)) walk(node.children);
      }
    };
    walk(tree.nodes);
    const loose = (workspace.sessions || []).filter((item) => !inTree.has(item.id) && (showArchived || !item.archived)).sort((left, right) => sortRecent ? (right.createdAt || 0) - (left.createdAt || 0) : 0);
    const orderedNodes = tree.nodes.filter((node) => !(node && node.type === "session" && isSubagentSession(node.sessionId))).sort((left, right) => (left.type === "folder" ? 1 : 0) - (right.type === "folder" ? 1 : 0));
    const dropKey = `${workspace.id}:root`;
    const blankHere = Boolean(blankSessionId && blankCwd && sameFsPath(blankCwd, workspace.path));
    const active = blankHere || !!currentSessionId && ((workspace.sessions || []).some((item) => item.id === currentSessionId) || tree.nodes.some((node) => subtreeContains(node, currentSessionId) || node.type === "session" && node.sessionId === currentSessionId));
    return h(
      "div",
      { className: "smt-ws", key: workspace.id },
      h(
        "div",
        {
          className: `smt-row smt-workspace${active ? " is-active" : ""}${wsDrop && wsDrop.id === workspace.id ? ` smt-drop-${wsDrop.edge}` : ""}`,
          role: "treeitem",
          "aria-expanded": open ? "true" : "false",
          draggable: true,
          "data-dragover": dragOver === dropKey ? "true" : "false",
          onDragStart: (event) => startDrag(event, { kind: "workspace", workspaceId: workspace.id }),
          onDragEnd: endDrag,
          onDragOver: (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (dragPayload && dragPayload.kind === "workspace") {
              if (dragPayload.workspaceId === workspace.id) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const edge = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
              if (!wsDrop || wsDrop.id !== workspace.id || wsDrop.edge !== edge) setWsDrop({ id: workspace.id, edge });
              return;
            }
            if (dragOver !== dropKey) setDragOver(dropKey);
          },
          onDragLeave: () => {
            setDragOver((current) => current === dropKey ? null : current);
            setWsDrop((current) => current && current.id === workspace.id ? null : current);
          },
          onDrop: (event) => {
            const payload = parseDrop(event);
            if (payload && payload.kind === "workspace") {
              event.preventDefault();
              event.stopPropagation();
              const drop = wsDrop && wsDrop.id === workspace.id ? wsDrop : { id: workspace.id, edge: "before" };
              setWsDrop(null);
              setDragPayload(null);
              reorderWorkspace(payload.workspaceId, workspace.id, drop.edge);
              return;
            }
            onDropInto(event, workspace.id, null);
          },
          onContextMenu: (event) => openWorkspaceMenu(event, workspace),
          onClick: () => setCollapsedWs((current) => {
            const next = new Set(current);
            if (next.has(workspace.id)) next.delete(workspace.id);
            else next.add(workspace.id);
            return next;
          })
        },
        h("span", { className: "smt-slot smt-folder" }, h(open ? IconFolderOpen : IconFolderClose, { size: 16 })),
        h("span", { className: "smt-slot smt-chevron" }, h(IconArrow, { size: 12, className: `smt-arrow${open ? " is-open" : ""}` })),
        h("span", { className: "smt-label smt-ws-title" }, workspace.title || workspace.id),
        h(
          "span",
          { className: "smt-acts" },
          h(
            "button",
            {
              className: "smt-icon-btn",
              type: "button",
              title: "新建会话",
              onClick: (event) => {
                event.stopPropagation();
                setCollapsedWs((current) => {
                  if (!current.has(workspace.id)) return current;
                  const next = new Set(current);
                  next.delete(workspace.id);
                  return next;
                });
                props.startSession(workspace.id);
              }
            },
            h(IconNewChat, { size: 14 })
          ),
          h(
            "button",
            {
              className: "smt-icon-btn",
              type: "button",
              title: "更多",
              onClick: (event) => openWorkspaceMenu(event, workspace)
            },
            h(IconEllipsis, { size: 14 })
          )
        )
      ),
      open ? h(
        "div",
        null,
        orderedNodes.length === 0 && loose.length === 0 && !blankHere ? h("div", { className: "smt-empty" }, "还没有会话") : null,
        blankHere ? renderBlankRow(workspace.id, blankSessionId) : null,
        ...loose.map((item) => renderSessionRow(item.id, workspace.id, 0, null)),
        ...orderedNodes.map((node) => renderNode(workspace.id, node, 0, null))
      ) : null
    );
  };
  const applyView = (patch) => {
    if (patch.sort) setSortRecent(patch.sort !== "manual");
    if (typeof patch.showArchived === "boolean") setShowArchived(patch.showArchived);
    editTree({ op: "view", ...patch }).catch(
      (error) => setState((current) => ({ ...current, error: error.message }))
    );
  };
  const menuItems = [
    { type: "label", id: "sort-label", text: "排序" },
    { id: "recent", label: "最近更新", icon: h(IconClock, { size: 14 }) },
    { id: "manual", label: "手动", icon: h(IconChevronsUpDown, { size: 14 }) },
    { type: "separator", id: "sort-separator" },
    { id: "archived", label: "已归档", icon: h(IconArchive, { size: 14 }) }
  ];
  const tooltip = (label, node) => TooltipUi ? h(TooltipUi, { label, side: "bottom", delayMs: 500, portal: true }, node) : node;
  const viewMenuButton = h(
    "button",
    {
      className: "smt-icon-btn",
      type: "button",
      title: "视图选项",
      "aria-label": "视图选项",
      onClick: () => {
        if (typeof props.closeContextMenus === "function") props.closeContextMenus();
        setWsMenu(null);
        setSortMenu((open) => !open);
      }
    },
    h(IconSliders, { size: 16 })
  );
  const head = h(
    "div",
    { className: "smt-head" },
    h("span", { className: "smt-head-title" }, "工作区"),
    h("span", { className: "smt-spacer" }),
    MenuUi ? h(MenuUi, {
      open: sortMenu,
      onClose: () => setSortMenu(false),
      items: menuItems,
      selectedIds: [sortRecent ? "recent" : "manual", ...showArchived ? ["archived"] : []],
      onSelect: (id) => {
        if (id === "recent") applyView({ sort: "recent" });
        else if (id === "manual") applyView({ sort: "manual" });
        else if (id === "archived") applyView({ showArchived: !showArchived });
        setSortMenu(false);
      },
      align: "end",
      dense: true,
      portal: true,
      anchor: viewMenuButton,
      listClassName: "smt-view-menu"
    }) : viewMenuButton,
    tooltip(
      "新建工作区",
      h(
        "button",
        {
          className: "smt-icon-btn",
          type: "button",
          "aria-label": "新建工作区",
          disabled: busy,
          onClick: async () => {
            try {
              if (typeof props.pickWorkspace === "function") {
                const created = await props.pickWorkspace();
                if (created) await refresh();
              }
            } catch (error) {
              setState((current) => ({ ...current, error: error.message }));
            }
          }
        },
        h(IconProjectAdd, { size: 16 })
      )
    )
  );
  const workspaceMenu = wsMenu ? MenuUi ? h(MenuUi, {
    open: true,
    onClose: () => setWsMenu(null),
    anchor: null,
    anchorPoint: { x: wsMenu.x, y: wsMenu.y },
    contextual: true,
    autoFocus: true,
    portal: true,
    dense: true,
    items: [
      { id: "new-session", label: "新建会话", icon: h(IconNewChat, { size: 14 }) },
      { id: "new-folder", label: "新建文件夹", icon: h(IconFolderAdd, { size: 14 }) },
      { type: "separator", id: "ws-separator" },
      { id: "rename", label: "重命名工作区", icon: h(IconEdit, { size: 14 }) },
      { id: "delete", label: "删除工作区", icon: h(IconTrash, { size: 14 }), danger: true }
    ],
    onSelect: (id) => {
      const workspace = wsMenu.workspace;
      setWsMenu(null);
      if (id === "new-session") props.startSession(workspace.id);
      else if (id === "new-folder") {
        askText("新建文件夹", "新建文件夹", (title) => run(workspace.id, { op: "createFolder", parentId: null, title }));
      } else if (id === "rename") {
        const current = workspace.title || workspace.id;
        askText("重命名工作区", current, async (title) => {
          if (!title || title === current) return;
          try {
            await props.renameWorkspace(workspace.id, title);
            await refresh();
          } catch (error) {
            setState((stateNow) => ({ ...stateNow, error: error.message }));
          }
        });
      } else if (id === "delete") {
        askConfirm({
          title: "删除工作区",
          message: `从列表移除「${workspace.title || workspace.id}」？目录和会话日志都不会被删除。`,
          confirmLabel: "删除",
          danger: true,
          onOk: async () => {
            try {
              await props.deleteWorkspace(workspace.id);
              await refresh();
            } catch (error) {
              setState((stateNow) => ({ ...stateNow, error: error.message }));
            }
          }
        });
      }
    }
  }) : null : null;
  const submitDialog = () => {
    if (!dialog) return;
    const value = String(dialog.value || "").trim();
    const handler = dialog.onOk;
    setDialog(null);
    if (value && typeof handler === "function") handler(value);
  };
  const submitPicker = async () => {
    if (!picker) return;
    const target = picker;
    const color = isHexColor(target.draft) ? target.draft : "";
    setPicker(null);
    if (target.kind === "folder") {
      await run(target.workspaceId, { op: "color", nodeId: target.nodeId, color });
      return;
    }
    setBusy(true);
    try {
      const data = await call(API.tree, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "color", sessionId: target.sessionId, color })
      });
      setState((current) => ({ ...current, colors: data.colors || current.colors }));
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    } finally {
      setBusy(false);
    }
  };
  const pickerColor = picker ? isHexColor(picker.draft) ? picker.draft : "" : "";
  const colorDialog = picker ? portalToBody(
    h(
      "div",
      { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: () => setPicker(null) },
      h(
        "div",
        { className: "smt-modal-box smt-color-box", onClick: (event) => event.stopPropagation() },
        h("div", { className: "smt-modal-title" }, "颜色"),
        h(
          "div",
          { className: "smt-swatches" },
          ...COLOR_PALETTE.map(
            (entry) => h("button", {
              key: entry.value,
              type: "button",
              className: "smt-swatch",
              title: entry.label,
              "aria-label": entry.label,
              "data-selected": picker.draft === entry.value ? "true" : "false",
              style: { background: entry.value },
              onClick: () => setPicker({ ...picker, draft: entry.value })
            })
          )
        ),
        h(
          "button",
          {
            type: "button",
            className: "smt-swatch-none",
            "data-selected": pickerColor === "" ? "true" : "false",
            onClick: () => setPicker({ ...picker, draft: "" })
          },
          "无颜色"
        ),
        h(
          "label",
          { className: "smt-color-custom" },
          h("input", {
            type: "color",
            value: pickerColor || "#3e8bff",
            onChange: (event) => setPicker({ ...picker, draft: event.target.value })
          }),
          "自定义颜色",
          h("code", null, pickerColor || "默认")
        ),
        h(
          "div",
          { className: "smt-modal-actions" },
          h("button", { className: "sm-btn", type: "button", onClick: () => setPicker(null) }, "取消"),
          h("button", { className: "sm-btn", type: "button", onClick: submitPicker }, "确定")
        )
      )
    )
  ) : null;
  if (!visible) {
    return h("button", { className: "smt-chip", type: "button", onClick: () => setVisible(true) }, "工作区树");
  }
  return h(
    "div",
    { className: "smt-root" },
    head,
    state.error ? h("div", { className: "smt-err" }, state.error) : null,
    h("div", { className: "smt-scroll" }, ...state.workspaces.map(renderWorkspace)),
    workspaceMenu,
    dialog ? portalToBody(
      h(
        "div",
        { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: () => setDialog(null) },
        h(
          "div",
          { className: "smt-modal-box", onClick: (event) => event.stopPropagation() },
          h("div", { className: "smt-modal-title" }, dialog.title),
          h("input", {
            autoFocus: true,
            value: dialog.value,
            onChange: (event) => setDialog({ ...dialog, value: event.target.value }),
            onKeyDown: (event) => {
              if (event.key === "Enter") submitDialog();
              if (event.key === "Escape") setDialog(null);
            }
          }),
          h(
            "div",
            { className: "smt-modal-actions" },
            h("button", { className: "sm-btn", type: "button", onClick: () => setDialog(null) }, "取消"),
            h("button", { className: "sm-btn", type: "button", onClick: submitDialog }, "确定")
          )
        )
      )
    ) : null,
    colorDialog
  );
}

// client/src/settings/parts.js
function Chevron(props) {
  return h(
    "svg",
    { className: "sm-chev", viewBox: "0 0 16 16", fill: "none", "data-open": props.open ? "true" : "false", "aria-hidden": "true" },
    h("path", { d: "M6 3l5 5-5 5", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" })
  );
}
function FolderIcon() {
  return h(
    "svg",
    { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", style: { flex: "none", color: "var(--dsw-alias-label-secondary)" } },
    h("path", {
      d: "M1.75 4.5A1.75 1.75 0 0 1 3.5 2.75h2.1c.46 0 .9.18 1.22.5l.9.9h4.78a1.75 1.75 0 0 1 1.75 1.75v5.6a1.75 1.75 0 0 1-1.75 1.75H3.5a1.75 1.75 0 0 1-1.75-1.75z",
      stroke: "currentColor",
      strokeWidth: 1.3,
      strokeLinejoin: "round"
    })
  );
}
function SessionRow(props) {
  const row = props.row;
  return h(
    "div",
    { className: "sm-row", "data-archived": row.archived ? "true" : "false", "data-session-id": row.id, onContextMenu: (event) => {
      if (typeof props.onContextMenu === "function") props.onContextMenu(event, row.id);
    } },
    h("input", {
      className: "sm-check",
      type: "checkbox",
      checked: props.selected,
      onChange: () => props.onSelect(row.id),
      "aria-label": `选择会话 ${row.title || row.id}`
    }),
    h("span", { className: "sm-title", title: row.title || row.id }, row.title || "(无标题)"),
    row.archived ? h("span", { className: "sm-tag" }, "已归档") : null,
    h("span", { className: "sm-meta" }, [formatTime(row.createdAt), formatSize(row.bytes)].filter(Boolean).join(" · "))
  );
}
function WorkspaceGroup(props) {
  const group = props.group;
  const archivedOpen = props.archivedOpen;
  const active = (group.sessions || []).filter((row2) => !row2.archived);
  const archived = (group.sessions || []).filter((row2) => row2.archived);
  const row = (item) => h(SessionRow, {
    key: item.id,
    row: item,
    selected: props.selected.has(item.id),
    onSelect: props.onSelect,
    onContextMenu: props.onContextMenu
  });
  return h(
    "section",
    { className: "sm-ws" },
    h(
      "button",
      { className: "sm-ws-head", type: "button", onClick: props.onToggle },
      h(Chevron, { open: props.open }),
      h(FolderIcon),
      h("span", { className: "sm-ws-title" }, group.title || group.id || "未命名工作区"),
      h("span", { className: "sm-ws-path" }, group.path || ""),
      h("span", { className: "sm-ws-count" }, `${active.length} 个会话${archived.length > 0 ? ` · ${archived.length} 已归档` : ""}`)
    ),
    props.open ? h(
      "div",
      { className: "sm-group" },
      active.length === 0 && archived.length === 0 ? h("div", { className: "sm-empty" }, "这个工作区还没有会话") : null,
      ...active.map(row),
      archived.length > 0 ? h(
        "div",
        null,
        h(
          "button",
          { className: "sm-group-head", type: "button", onClick: props.onToggleArchived },
          h(Chevron, { open: archivedOpen }),
          `已归档 ${archived.length}`
        ),
        archivedOpen ? h("div", null, ...archived.map(row)) : null
      ) : null
    ) : null
  );
}

// client/src/settings/Section.js
function SessionManagerSection() {
  const [state, setState] = React.useState({ error: null, data: null });
  const [selected, setSelected] = React.useState(() => /* @__PURE__ */ new Set());
  const [collapsed, setCollapsed] = React.useState(() => /* @__PURE__ */ new Set());
  const [archivedOpen, setArchivedOpen] = React.useState(() => /* @__PURE__ */ new Set());
  const [rowMenu, setRowMenu] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState(null);
  const [pendingDelete, setPendingDelete] = React.useState(null);
  const [importFiles, setImportFiles] = React.useState(null);
  const [overwriteImport, setOverwriteImport] = React.useState(false);
  const [importWorkspace, setImportWorkspace] = React.useState("");
  const [deepseekScan, setDeepseekScan] = React.useState(null);
  const [marquee, setMarquee] = React.useState(null);
  const listRef = React.useRef(null);
  const marqueeDrag = React.useRef(null);
  const suppressBlankClick = React.useRef(false);
  const refresh = React.useCallback(() => {
    loadOverview().then((data) => setState({ error: null, data })).catch((error) => setState((current) => ({ error: error.message, data: current.data })));
  }, []);
  React.useEffect(() => {
    refresh();
  }, [refresh]);
  React.useEffect(() => {
    const timer = setInterval(refresh, 1e4);
    return () => clearInterval(timer);
  }, [refresh]);
  const groups = React.useMemo(() => {
    const data = state.data;
    if (!data) return [];
    const trees = data.trees || {};
    const list = (data.workspaces || []).map((workspace) => ({
      ...workspace,
      nodes: Array.isArray(trees[workspace.id]) ? trees[workspace.id] : []
    }));
    if (Array.isArray(data.ungrouped) && data.ungrouped.length > 0) {
      list.push({ id: "__ungrouped__", title: "未分组", path: "", sessions: data.ungrouped, nodes: [] });
    }
    return list;
  }, [state.data]);
  const workspaceChoices = React.useMemo(
    () => groups.filter((group) => typeof group.path === "string" && group.path.length > 0),
    [groups]
  );
  const activeImportWorkspace = importWorkspace && workspaceChoices.some((group) => group.path === importWorkspace) ? importWorkspace : workspaceChoices[0] && workspaceChoices[0].path || "";
  const toggle = (setter, id) => setter((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  React.useEffect(() => {
    const onMove = (event) => {
      const drag = marqueeDrag.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.active) {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        drag.active = true;
      }
      const container = listRef.current;
      if (!container) return;
      const bounds = container.getBoundingClientRect();
      const left = Math.min(drag.startX, event.clientX);
      const top = Math.min(drag.startY, event.clientY);
      const right = Math.max(drag.startX, event.clientX);
      const bottom = Math.max(drag.startY, event.clientY);
      setMarquee({
        left: left - bounds.left + container.scrollLeft,
        top: top - bounds.top + container.scrollTop,
        width: right - left,
        height: bottom - top
      });
      const next = new Set(drag.baseline);
      for (const row of container.querySelectorAll("[data-session-id]")) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom >= top && rect.top <= bottom && rect.right >= left && rect.left <= right) {
          const id = row.getAttribute("data-session-id");
          if (drag.mode === "subtract") next.delete(id);
          else next.add(id);
        }
      }
      setSelected(next);
      if (event.clientY < 24) window.scrollBy(0, -14);
      else if (event.clientY > window.innerHeight - 24) window.scrollBy(0, 14);
    };
    const onUp = () => {
      const drag = marqueeDrag.current;
      if (!drag) return;
      if (drag.active) {
        suppressBlankClick.current = true;
        window.setTimeout(() => {
          suppressBlankClick.current = false;
        }, 0);
      }
      marqueeDrag.current = null;
      setMarquee(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };
  }, []);
  const startMarquee = (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target && typeof target.closest === "function" && target.closest('button, a, input, textarea, select, label, [contenteditable="true"], [role="button"]')) return;
    event.preventDefault();
    const mode = event.ctrlKey || event.metaKey ? "subtract" : event.shiftKey ? "add" : "replace";
    marqueeDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      mode,
      baseline: mode === "replace" ? /* @__PURE__ */ new Set() : new Set(selected)
    };
  };
  const clearSelectionOnBlank = (event) => {
    const target = event.target;
    if (target && typeof target.closest === "function" && target.closest(".sm-row, button, input, textarea, select, label, a")) return;
    if (suppressBlankClick.current) {
      suppressBlankClick.current = false;
      return;
    }
    setSelected(/* @__PURE__ */ new Set());
  };
  const openRowMenu = (event, sessionId) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const ids = selected.has(sessionId) ? [...selected] : [sessionId];
    if (!selected.has(sessionId)) setSelected(/* @__PURE__ */ new Set([sessionId]));
    setRowMenu({ x: event.clientX, y: event.clientY, ids });
  };
  const renderWorkspaceSelect = (value, onChange) => h(
    "label",
    { className: "sm-import-field" },
    h("span", null, "导入到工作区"),
    h(
      "select",
      { className: "sm-import-select", value: value || "", onChange: (event) => onChange(event.target.value) },
      ...workspaceChoices.map(
        (group) => h("option", { key: group.id, value: group.path }, group.title || group.path)
      )
    )
  );
  const importInputRef = React.useRef(null);
  const deepseekInputRef = React.useRef(null);
  const pickImport = () => {
    setPendingDelete(null);
    setOverwriteImport(false);
    if (importInputRef.current) importInputRef.current.click();
  };
  const onImportPicked = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = "";
    if (picked.length === 0) return;
    setPendingDelete(null);
    setOverwriteImport(false);
    setImportFiles(picked);
  };
  const runImport = async () => {
    if (!importFiles || importFiles.length === 0) return;
    setBusy(true);
    setNotice(null);
    const workspace = activeImportWorkspace;
    if (!workspace) {
      setBusy(false);
      setNotice({ failed: true, text: "没有可导入的工作区" });
      return;
    }
    let imported = 0;
    let overwritten = 0;
    const failures = [];
    try {
      for (const file of importFiles) {
        try {
          const buffer = await file.arrayBuffer();
          const response = await fetch(API.importUpload, {
            method: "POST",
            credentials: "same-origin",
            headers: {
              ...TRUST,
              "content-type": "application/octet-stream",
              "x-session-manager-name": encodeURIComponent(file.name),
              "x-session-manager-workspace": encodeURIComponent(workspace),
              "x-session-manager-overwrite": overwriteImport ? "1" : "0"
            },
            body: buffer
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok || !payload || payload.ok !== true) {
            throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`);
          }
          const data = payload.data || {};
          imported += Number(data.importedCount) || 0;
          overwritten += Number(data.overwrittenCount) || 0;
          if (Array.isArray(data.failures)) {
            for (const failure of data.failures) failures.push({ file: file.name, reason: failure.reason });
          }
        } catch (error) {
          failures.push({ file: file.name, reason: error.message });
        }
      }
      const parts = [`已导入 ${imported} 个会话`];
      if (overwritten > 0) parts.push(`其中覆盖 ${overwritten} 个同 id 会话`);
      if (failures.length > 0) parts.push(`${failures.length} 个失败：${failures[0].reason}`);
      setNotice({ failed: failures.length > 0 || imported === 0, text: parts.join("；") });
      setImportFiles(null);
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const pickDeepseek = () => {
    setPendingDelete(null);
    setImportFiles(null);
    setNotice(null);
    if (deepseekInputRef.current) deepseekInputRef.current.click();
  };
  const onDeepseekPicked = async (event) => {
    const file = (event.target.files || [])[0];
    event.target.value = "";
    if (!file) return;
    const workspace = activeImportWorkspace;
    if (!workspace) {
      setNotice({ failed: true, text: "没有可导入的工作区" });
      return;
    }
    let uploadedPath = "";
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(API.deepseekUpload, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          ...TRUST,
          "content-type": "application/octet-stream",
          "x-session-manager-name": encodeURIComponent(file.name),
          "x-session-manager-workspace": encodeURIComponent(workspace)
        },
        body: await file.arrayBuffer()
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`);
      }
      const result = payload.data || {};
      uploadedPath = typeof result.path === "string" ? result.path : "";
      const conversations = Array.isArray(result.conversations) ? result.conversations : [];
      if (conversations.length === 0) throw new Error("官网包里没有可导入的对话");
      setDeepseekScan({
        archive: result.path,
        name: result.name || file.name,
        workspace,
        conversations,
        selected: new Set(conversations.map((row) => row.id))
      });
    } catch (error) {
      if (uploadedPath) act("deepseek-cleanup", [], { path: uploadedPath }).catch(() => {
      });
      setNotice({ failed: true, text: error.message });
    } finally {
      setBusy(false);
    }
  };
  const closeDeepseek = () => {
    const current = deepseekScan;
    setDeepseekScan(null);
    if (current && current.archive) act("deepseek-cleanup", [], { path: current.archive }).catch(() => {
    });
  };
  const runDeepseekImport = async () => {
    if (!deepseekScan) return;
    const ids = [...deepseekScan.selected];
    if (ids.length === 0) {
      setNotice({ failed: true, text: "请至少选择一个对话" });
      return;
    }
    if (!deepseekScan.workspace) {
      setNotice({ failed: true, text: "请选择导入到哪个工作区" });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await act("deepseek-import", [], {
        path: deepseekScan.archive,
        workspace: deepseekScan.workspace,
        ids
      });
      const imported = Number(result.importedCount) || 0;
      const failures = Array.isArray(result.failures) ? result.failures : [];
      setNotice({
        failed: imported === 0 && failures.length > 0,
        text: `官网包导入：${imported} 个对话${failures.length > 0 ? `；${failures.length} 个失败：${failures[0].reason}` : ""}`
      });
      setDeepseekScan(null);
      refresh();
    } catch (error) {
      setNotice({ failed: true, text: error.message });
    } finally {
      setBusy(false);
    }
  };
  const run = async (action, ids, backup) => {
    if (ids.length === 0) return;
    setRowMenu(null);
    setBusy(true);
    setNotice(null);
    try {
      const result = await act(action, ids, backup);
      const failures = result && Array.isArray(result.failures) ? result.failures : [];
      if (action === "delete" && failures.length === 0) {
        await afterSessionsDeleted(ids, {});
      }
      setNotice({
        failed: failures.length > 0,
        text: failures.length > 0 ? `完成，${failures.length} 项失败：${failures[0].reason || ""}` : `完成（${ids.length} 项）`
      });
      setSelected(/* @__PURE__ */ new Set());
      setPendingDelete(null);
      refresh();
    } catch (error) {
      setNotice({ failed: true, text: error.message });
    } finally {
      setBusy(false);
    }
  };
  const runDoctor = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await act("doctor", [], {});
      const issues = typeof result.issueCount === "number" ? result.issueCount : 0;
      const detail = issues > 0 && result.issues && result.issues[0] ? `；${result.issues[0].kind || ""} ${result.issues[0].reason || (result.issues[0].errors || []).join("；")}` : "";
      setNotice({
        failed: issues > 0,
        text: `自检：${result.checked || 0} 个日志，${issues} 个问题${detail}`
      });
    } catch (error) {
      setNotice({ failed: true, text: error.message });
    } finally {
      setBusy(false);
    }
  };
  const runExport = async (ids) => {
    if (ids.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await doExport(ids);
      const exported = typeof result.exportedCount === "number" ? result.exportedCount : 0;
      const failures = Array.isArray(result.failures) ? result.failures : [];
      const dirs = Array.isArray(result.dirs) ? result.dirs.filter(Boolean) : [];
      const where = dirs.length > 0 ? dirs.join("、") : "（没有生成文件）";
      if (exported === 0) {
        setNotice({
          failed: true,
          text: `导出失败：${failures.length > 0 ? failures[0].reason : "没有可导出的会话"}`
        });
      } else if (failures.length > 0) {
        setNotice({
          failed: true,
          text: `已导出 ${exported} 个会话到 ${where}；${failures.length} 个失败：${failures[0].reason}`
        });
      } else {
        setNotice({ failed: false, text: `已导出 ${exported} 个会话到 ${where}` });
      }
    } catch (error) {
      setNotice({ failed: true, text: error.message });
    } finally {
      setBusy(false);
    }
  };
  const counts = state.data && state.data.counts ? state.data.counts : { sessions: 0, archived: 0, blank: 0, workspaces: 0 };
  const selectedIds = [...selected];
  const allIds = groups.flatMap((group) => group.sessions.map((row) => row.id));
  const allSelected = allIds.length > 0 && selectedIds.length === allIds.length;
  const noSelection = selectedIds.length === 0;
  const sessionById = /* @__PURE__ */ new Map();
  for (const group of groups) for (const row of group.sessions || []) sessionById.set(row.id, row);
  const rowMenuRows = rowMenu ? rowMenu.ids.map((id) => sessionById.get(id)).filter(Boolean) : [];
  const rowMenuCanArchive = rowMenuRows.some((row) => !row.archived);
  const rowMenuCanUnarchive = rowMenuRows.some((row) => row.archived);
  const toast = notice || (state.error ? { failed: true, text: `加载失败：${state.error}` } : null);
  return h(
    "div",
    { className: "sm-sec" },
    h(
      "div",
      { className: "sm-counts" },
      `会话 ${counts.sessions} · 已归档 ${counts.archived} · 工作区 ${counts.workspaces}`
    ),
    h(
      "div",
      { className: "sm-actions" },
      !allSelected && allIds.length > 0 ? h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: () => setSelected(new Set(allIds)) }, "全选") : null,
      !noSelection ? h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: () => setSelected(/* @__PURE__ */ new Set()) }, "取消选择") : null,
      h("span", { className: "sm-spacer" }),
      h("button", { className: "sm-btn", type: "button", disabled: busy || allIds.length === 0, onClick: () => runExport(allIds) }, "全部导出"),
      h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: pickImport }, "导入"),
      h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: pickDeepseek }, "官网包导入")
    ),
    h(
      "div",
      { className: "sm-list", ref: listRef, onMouseDown: startMarquee, onClick: clearSelectionOnBlank },
      ...groups.map(
        (group) => h(WorkspaceGroup, {
          key: group.id,
          group,
          open: !collapsed.has(group.id),
          archivedOpen: archivedOpen.has(group.id),
          selected,
          onToggle: () => toggle(setCollapsed, group.id),
          onToggleArchived: () => toggle(setArchivedOpen, group.id),
          onSelect: (id) => toggle(setSelected, id),
          onContextMenu: openRowMenu
        })
      ),
      marquee ? h("div", {
        className: "sm-marquee",
        style: {
          left: `${marquee.left}px`,
          top: `${marquee.top}px`,
          width: `${marquee.width}px`,
          height: `${marquee.height}px`
        }
      }) : null
    ),
    h("input", {
      ref: importInputRef,
      type: "file",
      multiple: true,
      accept: ".jsonl,.zst,.zstd",
      style: { display: "none" },
      onChange: onImportPicked
    }),
    h("input", {
      ref: deepseekInputRef,
      type: "file",
      accept: ".zip,application/zip",
      style: { display: "none" },
      onChange: onDeepseekPicked
    }),
    importFiles ? portalToBody(h(
      "div",
      { className: "sm-import-panel" },
      h("div", { className: "sm-import-title" }, `导入 ${importFiles.length} 个文件`),
      h(
        "div",
        { className: "sm-import-list" },
        importFiles.slice(0, 6).map((file) => file.name).join("、") + (importFiles.length > 6 ? " …" : "")
      ),
      renderWorkspaceSelect(activeImportWorkspace, setImportWorkspace),
      h(
        "label",
        { className: "sm-import-check" },
        h("input", {
          type: "checkbox",
          checked: overwriteImport,
          onChange: (event) => setOverwriteImport(event.target.checked)
        }),
        "覆盖同 id 的已有会话（直接替换，不备份；不勾选则新建副本）"
      ),
      h(
        "div",
        { className: "sm-import-actions" },
        h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: runImport }, "确认导入"),
        h("button", { className: "sm-btn", type: "button", "data-kind": "ghost", disabled: busy, onClick: () => setImportFiles(null) }, "取消")
      )
    )) : null,
    deepseekScan ? portalToBody(h(
      "div",
      { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: closeDeepseek },
      h(
        "div",
        { className: "sm-ds-modal-box", onClick: (event) => event.stopPropagation() },
        h("div", { className: "smt-modal-title" }, `官网包导入：${deepseekScan.conversations.length} 个对话`),
        h("div", { className: "sm-ds-path", title: deepseekScan.archive }, deepseekScan.name || deepseekScan.archive),
        renderWorkspaceSelect(deepseekScan.workspace, (value) => {
          setImportWorkspace(value);
          setDeepseekScan((current) => current ? { ...current, workspace: value } : current);
        }),
        h(
          "label",
          { className: "sm-ds-all" },
          h("input", {
            type: "checkbox",
            checked: deepseekScan.selected.size === deepseekScan.conversations.length,
            onChange: () => {
              setDeepseekScan((current) => {
                if (!current) return current;
                const all = current.selected.size === current.conversations.length;
                return { ...current, selected: all ? /* @__PURE__ */ new Set() : new Set(current.conversations.map((row) => row.id)) };
              });
            }
          }),
          "全选"
        ),
        h(
          "div",
          { className: "sm-ds-list" },
          ...deepseekScan.conversations.map(
            (row) => h(
              "label",
              { className: "sm-ds-item", key: row.id },
              h("input", {
                type: "checkbox",
                checked: deepseekScan.selected.has(row.id),
                onChange: () => setDeepseekScan((current) => {
                  if (!current) return current;
                  const next = new Set(current.selected);
                  if (next.has(row.id)) next.delete(row.id);
                  else next.add(row.id);
                  return { ...current, selected: next };
                })
              }),
              h("span", { className: "sm-ds-title", title: row.title }, row.title || row.id),
              h("span", { className: "sm-ds-meta" }, `${row.messageCount} 条 · ${formatTime(row.updatedAt)}`)
            )
          )
        ),
        h(
          "div",
          { className: "sm-ds-actions" },
          h("button", { className: "sm-btn", type: "button", "data-kind": "ghost", disabled: busy, onClick: closeDeepseek }, "取消"),
          h("button", { className: "sm-btn", type: "button", disabled: busy, onClick: runDeepseekImport }, `导入选中（${deepseekScan.selected.size}）`)
        )
      )
    )) : null,
    pendingDelete ? portalToBody(h(
      "div",
      { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: () => setPendingDelete(null) },
      h(
        "div",
        { className: "smt-modal-box", onClick: (event) => event.stopPropagation() },
        h("div", { className: "smt-modal-title" }, `确认删除 ${pendingDelete.length} 个会话？`),
        h("div", { className: "smt-modal-text" }, "删除会移除日志文件，不可撤销。"),
        h("div", { className: "sm-import-hint" }, "删除会连同 SessionsExport 里对应的同步包一起删掉，不留备份；要留副本请先「导出」。"),
        h(
          "div",
          { className: "smt-modal-actions" },
          h("button", { className: "sm-btn", type: "button", "data-kind": "ghost", disabled: busy, onClick: () => setPendingDelete(null) }, "取消"),
          h("button", {
            className: "sm-btn",
            type: "button",
            "data-kind": "danger",
            disabled: busy,
            onClick: () => {
              const ids = pendingDelete;
              setPendingDelete(null);
              void run("delete", ids);
            }
          }, "确认删除")
        )
      )
    )) : null,
    rowMenu && MenuUi ? h(MenuUi, {
      open: true,
      onClose: () => setRowMenu(null),
      anchor: null,
      anchorPoint: { x: rowMenu.x, y: rowMenu.y },
      contextual: true,
      autoFocus: true,
      portal: true,
      dense: true,
      items: [
        { id: "archive", label: "归档", icon: h(IconArchive, { size: 14 }), disabled: busy || !rowMenuCanArchive },
        { id: "unarchive", label: "取消归档", icon: h(IconUnarchive, { size: 14 }), disabled: busy || !rowMenuCanUnarchive },
        { id: "export", label: "导出", icon: h(IconQueue, { size: 14 }), disabled: busy },
        { type: "separator", id: "row-menu-separator" },
        { id: "delete", label: "删除", icon: h(IconTrash, { size: 14 }), danger: true, disabled: busy }
      ],
      onSelect: (id) => {
        const ids = rowMenu.ids;
        setRowMenu(null);
        if (ids.length === 0) return;
        if (id === "delete") {
          setImportFiles(null);
          setPendingDelete(ids);
          return;
        }
        if (id === "export") {
          void runExport(ids);
          return;
        }
        if (id === "archive" || id === "unarchive") void run(id, ids);
      }
    }) : null,
    toast ? portalToBody(h(
      "div",
      { className: "sm-toast", "data-failed": toast.failed ? "true" : "false", role: toast.failed ? "alert" : "status" },
      h("span", { className: "sm-toast-text" }, toast.text),
      h(
        "button",
        { className: "sm-toast-close", type: "button", title: "关闭", onClick: () => {
          setNotice(null);
          setState((current) => ({ ...current, error: null }));
        } },
        "×"
      )
    )) : null
  );
}

// client/src/sync/SyncDialog.js
var DIRECTION_LABEL = {
  export: "写包",
  import: "导回",
  mixed: "混合（按每项自己走）",
  none: "没有要同步的内容"
};
var ACTION_LABEL = { export: "写包", import: "导回", "drop-package": "删包", skip: "一致" };
var ACTION_TONE = { export: "export", import: "import", "drop-package": "drop", skip: "ok" };
var BULK_ORDER = ["export", "import"];
function shortClock(ms) {
  const text = formatTime(ms);
  return text ? text.slice(5) : "";
}
function contentClock(side) {
  if (!side) return 0;
  return Number.isFinite(side.contentTimeMs) && side.contentTimeMs > 0 ? side.contentTimeMs : side.mtimeMs;
}
function timeLine(item) {
  const local = item.local ? shortClock(contentClock(item.local)) || "内存中" : "无";
  const pkg = item.package ? shortClock(contentClock(item.package)) || "—" : "无";
  return `本地 ${local} · 包 ${pkg}`;
}
function childNote(entry) {
  const count = Array.isArray(entry.children) ? entry.children.length : 0;
  return count > 0 ? ` · ${count} 个子会话跟随` : "";
}
function choiceChips(item, current, busy, onPick) {
  return h(
    "span",
    { className: "sm-sync-chips" },
    ...item.actions.map(
      (option) => h(
        "button",
        {
          key: option.action,
          type: "button",
          className: "sm-sync-chip",
          "data-tone": option.tone,
          "data-active": current === option.action ? "true" : "false",
          "data-noop": option.noop === true ? "true" : "false",
          title: option.noop === true ? "包里没有这个会话，选了也不会执行" : option.action,
          disabled: busy === true,
          onClick: (event) => {
            event.stopPropagation();
            onPick(item, option.action);
          }
        },
        option.label
      )
    )
  );
}
function actionCard(entry, action, cardTone, busy, onPick) {
  const options = Array.isArray(entry.actions) ? entry.actions : [];
  const decision = options.length > 1;
  const flip = () => {
    if (!decision || busy) return;
    const other = options.find((option) => option.action !== action);
    if (other) onPick(entry, other.action);
  };
  return h(
    "div",
    {
      className: "sm-sync-card",
      key: entry.sessionId,
      "data-tone": cardTone,
      "data-clickable": decision ? "true" : "false",
      onClick: flip,
      title: decision ? "点一行换方向" : void 0
    },
    h(
      "div",
      { className: "sm-sync-card-main" },
      h("span", { className: "sm-sync-card-title" }, entry.title || entry.sessionId),
      h("span", { className: "sm-sync-card-meta" }, timeLine(entry) + childNote(entry)),
      decision ? choiceChips(entry, action, busy, onPick) : h("span", { className: "sm-sync-chip", "data-tone": ACTION_TONE[action] || "ok", "data-active": "true" }, ACTION_LABEL[action] || action)
    )
  );
}
function childRows(entry, overrides, busy, onPick) {
  const children = Array.isArray(entry.children) ? entry.children : [];
  const list = entry.status === "same" && children.length > 0 ? children.filter((child) => child.status !== "same") : [];
  if (list.length === 0) return null;
  return h(
    "div",
    { className: "sm-sync-child-list" },
    ...list.map(
      (child) => h(
        "div",
        { className: "sm-sync-card sm-sync-card-child", key: child.sessionId, "data-tone": ACTION_TONE[child.action] || "ok" },
        h(
          "div",
          { className: "sm-sync-card-main" },
          h("span", { className: "sm-sync-card-title" }, h("span", { className: "sm-sync-child-mark" }, "↳"), child.title || child.sessionId),
          h("span", { className: "sm-sync-card-meta" }, timeLine(child)),
          Array.isArray(child.actions) && child.actions.length > 1 ? choiceChips(child, overrides[child.sessionId] || child.action, busy, onPick) : h("span", { className: "sm-sync-chip", "data-tone": ACTION_TONE[child.action] || "ok", "data-active": "true" }, ACTION_LABEL[child.action] || "一致")
        )
      )
    )
  );
}
function SyncDialogHost() {
  const [request, setRequest] = React.useState(null);
  const [state, setState] = React.useState({ loading: false, error: null, plan: null, busy: false, result: null });
  const [overrides, setOverrides] = React.useState({});
  const [armed, setArmed] = React.useState(false);
  React.useEffect(() => syncBus.subscribe((payload) => setRequest({ ...payload })), []);
  React.useEffect(() => {
    if (!request) return void 0;
    let cancelled = false;
    setState({ loading: true, error: null, plan: null, busy: false, result: null });
    setOverrides({});
    setArmed(false);
    loadSyncPlan(request).then((plan2) => {
      if (!cancelled) setState({ loading: false, error: null, plan: plan2, busy: false, result: null });
    }).catch((error) => {
      if (!cancelled) setState({ loading: false, error: error.message, plan: null, busy: false, result: null });
    });
    return () => {
      cancelled = true;
    };
  }, [request]);
  if (!request) return null;
  const close = () => {
    if (state.busy) return;
    setRequest(null);
    setOverrides({});
    setArmed(false);
    setState({ loading: false, error: null, plan: null, busy: false, result: null });
  };
  const plan = state.plan;
  const rows = plan ? plan.entries || [] : [];
  const direction = plan && plan.summary ? plan.summary.direction : "none";
  const cardTone = direction === "import" ? "import" : direction === "export" ? "export" : "";
  const toneOf = (item, action) => item.status === "same" ? "ok" : cardTone || ACTION_TONE[action] || "ok";
  const actionOf = (item) => {
    const wanted = overrides[item.sessionId];
    const options = Array.isArray(item.actions) ? item.actions : [];
    if (typeof wanted === "string" && options.some((option) => option.action === wanted)) return wanted;
    return item.action || "skip";
  };
  const defaultOf = (item) => typeof item.defaultAction === "string" ? item.defaultAction : "skip";
  const effectiveOf = (item) => {
    const action = actionOf(item);
    const option = (Array.isArray(item.actions) ? item.actions : []).find((entry) => entry.action === action);
    return option && option.noop === true ? "skip" : action;
  };
  const reversed = rows.filter((entry) => effectiveOf(entry) !== "skip" && actionOf(entry) !== defaultOf(entry));
  const pending = rows.filter((entry) => effectiveOf(entry) !== "skip").length;
  const pick = (item, action) => {
    if (state.busy) return;
    const option = (Array.isArray(item.actions) ? item.actions : []).find((entry) => entry.action === action);
    if (!option) return;
    setArmed(false);
    setOverrides((current) => ({ ...current, [item.sessionId]: action }));
  };
  const setAll = (directionWanted) => {
    if (state.busy) return;
    setArmed(false);
    setOverrides((current) => {
      const next = { ...current };
      for (const entry of rows) {
        const options = Array.isArray(entry.actions) ? entry.actions : [];
        const target = directionWanted === "import" ? "import" : entry.status === "package-only" ? "drop-package" : "export";
        const can = options.some((option) => option.action === target);
        if (can) next[entry.sessionId] = target;
      }
      return next;
    });
  };
  const run = async () => {
    if (state.busy || !plan || pending === 0) return;
    if (reversed.length > 0 && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setState((current) => ({ ...current, busy: true, error: null, result: null }));
    try {
      const result2 = await applySync(request, overrides);
      window.dispatchEvent(new Event("session-manager:refresh"));
      const next = await loadSyncPlan(request).catch(() => null);
      setOverrides({});
      setState((current) => ({ ...current, busy: false, plan: next || current.plan, result: result2 }));
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }));
    }
  };
  const result = state.result;
  const failures = result && Array.isArray(result.failures) ? result.failures : [];
  const doneParts = [];
  if (result) {
    if (result.exported && result.exported.length > 0) doneParts.push(`写包 ${result.exported.length}`);
    if (result.imported && result.imported.length > 0) doneParts.push(`导回 ${result.imported.length}`);
    if (result.deletedPackages && result.deletedPackages.length > 0) doneParts.push(`删包 ${result.deletedPackages.length}`);
    if (failures.length > 0) doneParts.push(`${failures.length} 个失败`);
    if (doneParts.length === 0) doneParts.push("没有需要同步的内容");
  }
  const buttonLabel = state.busy ? "同步中…" : pending === 0 ? "已是最新" : reversed.length > 0 && !armed ? `同步（${pending} 项）` : reversed.length > 0 ? `确认反向同步（${pending} 项）` : `同步（${pending} 项）`;
  return portalToBody(
    h(
      "div",
      { className: "smt-modal", style: { zIndex: 2147483e3 }, onClick: close },
      h(
        "div",
        { className: "sm-sync-box", onClick: (event) => event.stopPropagation() },
        h(
          "div",
          { className: "sm-sync-top" },
          h("div", { className: "smt-modal-title" }, `同步「${request.title || "会话"}」`),
          h("div", { className: "sm-sync-path", title: plan ? plan.scope.dir : "" }, plan ? plan.scope.dir : "")
        ),
        plan ? h(
          "div",
          { className: "sm-sync-bar" },
          h("span", { className: "sm-sync-dir" }, "方向 ", h("strong", null, DIRECTION_LABEL[direction] || direction)),
          h("span", { className: "sm-sync-spacer" }),
          h(
            "span",
            { className: "sm-sync-bulk" },
            h("span", { className: "sm-sync-note" }, "全部"),
            h(
              "span",
              { className: "sm-sync-chips" },
              ...BULK_ORDER.map(
                (action) => h(
                  "button",
                  {
                    key: action,
                    className: "sm-sync-chip",
                    type: "button",
                    "data-tone": ACTION_TONE[action],
                    disabled: state.busy,
                    onClick: () => setAll(action)
                  },
                  ACTION_LABEL[action]
                )
              )
            )
          )
        ) : null,
        reversed.length > 0 ? h(
          "div",
          { className: "sm-sync-warn" },
          `${reversed.length} 项与判断方向相反${armed ? "，再点一次「确认反向同步」执行" : "，执行前需要再确认一次"}`
        ) : null,
        state.loading ? h("div", { className: "sm-sync-note" }, "正在比对本地日志与导出包…") : null,
        state.error ? h("div", { className: "sm-sync-error" }, state.error) : null,
        plan && rows.length > 0 ? h(
          "div",
          { className: "sm-sync-list" },
          ...rows.map(
            (entry) => h(
              "div",
              { className: "sm-sync-entry", key: entry.sessionId },
              actionCard(entry, actionOf(entry), toneOf(entry, actionOf(entry)), state.busy, pick),
              childRows(entry, overrides, state.busy, pick)
            )
          )
        ) : plan ? h("div", { className: "sm-sync-note" }, "这个范围里还没有可同步的会话或包。") : null,
        result ? h(
          "div",
          { className: "sm-sync-result", "data-failed": failures.length > 0 ? "true" : "false" },
          `已完成：${doneParts.join(" · ")}${failures.length > 0 ? `；第一个失败：${failures[0].title || failures[0].id}：${failures[0].reason}` : ""}`
        ) : null,
        h(
          "div",
          { className: "sm-sync-actions" },
          h("span", { className: "sm-sync-spacer" }),
          h("button", { className: "sm-btn", type: "button", "data-kind": "ghost", disabled: state.busy, onClick: close }, result ? "关闭" : "取消"),
          h(
            "button",
            {
              className: "sm-btn",
              type: "button",
              "data-kind": reversed.length > 0 && armed ? "danger" : void 0,
              disabled: state.busy || state.loading || !plan || pending === 0,
              onClick: run
            },
            buttonLabel
          )
        )
      )
    )
  );
}

// client/src/rewind/pending.js
var KEY = "__dshSambanksRewindDrafts";
var TTL_MS = 10 * 60 * 1e3;
var queue = globalThis[KEY] instanceof Map ? globalThis[KEY] : /* @__PURE__ */ new Map();
globalThis[KEY] = queue;
function queueRewindDraft(sessionId, text) {
  if (typeof sessionId !== "string" || sessionId.length === 0) return;
  if (typeof text !== "string" || text.length === 0) return;
  queue.set(sessionId, { text, at: Date.now() });
}
function takeRewindDraft(sessionId) {
  if (typeof sessionId !== "string" || sessionId.length === 0) return null;
  const entry = queue.get(sessionId);
  if (!entry) return null;
  queue.delete(sessionId);
  if (Date.now() - entry.at > TTL_MS) return null;
  return entry;
}

// client/src/rewind/RewindTurnAction.js
var messageOf = (error) => error && error.message ? error.message : String(error);
function focusComposer() {
  if (typeof document === "undefined") return;
  const editors = [...document.querySelectorAll('[contenteditable="true"]')].filter((element) => element instanceof HTMLElement && element.offsetParent !== null);
  const editor = editors.at(-1);
  if (!editor) return;
  try {
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  } catch {
  }
}
function RewindIcon() {
  return h(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: 17,
      height: 17,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    },
    h("path", { d: "M9 14 4 9l5-5" }),
    h("path", { d: "M4 9h9a6 6 0 0 1 0 12h-3" })
  );
}
async function startRewind({ sessionId, messageId, turn, openSession, setBusy }) {
  setBusy(true);
  let data;
  try {
    data = await loadRewindOptions(sessionId, Number.isInteger(turn) ? turn : null, messageId);
  } catch (error) {
    requestInfo("回溯失败", messageOf(error));
    setBusy(false);
    return;
  }
  setBusy(false);
  const hasAttachments = data.hasAttachments === true;
  const hasChildren = Number.isInteger(data.hasChildren) && data.hasChildren > 0;
  if (hasAttachments && !data.prompt) {
    requestInfo("无法回溯", "这条消息只有附件，没有可编辑文本；请到原生输入框重新发送。");
    return;
  }
  const mode = data.isLatest === true && !hasAttachments ? "replace" : "fork";
  const lines = [];
  if (mode === "replace") {
    lines.push(`将删除第 ${data.targetTurn} 轮及之后的提问与回复（共 ${data.removedTurns || 1} 轮），源会话内容会先留在内存里，失败时按原样写回。`);
  } else {
    lines.push(`将保留源会话，从第 ${data.targetTurn} 轮之前新建分支。`);
  }
  if (data.isLatest !== true) lines.push("这是更早的轮次，默认使用分叉。");
  if (hasChildren) lines.push(`源会话还有 ${data.hasChildren} 个旧分支；删除源会话不会删除它们。`);
  if (hasAttachments) lines.push("这条消息带附件；分支只保留文本，请在输入框重新添加附件。");
  lines.push("确认后会打开新分支，原提问填入 DSH 输入框，不会自动发送；工作区文件不会回滚。");
  requestConfirm({
    title: `回溯第 ${data.targetTurn} 轮`,
    message: lines.join("\n"),
    confirmLabel: mode === "replace" ? "回溯并删除" : "创建分叉",
    danger: mode === "replace",
    onOk: async () => {
      setBusy(true);
      try {
        const body = { mode, defer: true };
        if (typeof messageId === "string" && messageId.length > 0) body.messageId = messageId;
        else if (Number.isInteger(turn)) body.turn = turn;
        const result = await act("rewind", [sessionId], body);
        queueRewindDraft(result.sessionId, result.draftText || data.prompt || "");
        if (typeof openSession === "function") openSession(result.sessionId);
        window.dispatchEvent(new Event("session-manager:refresh"));
      } catch (error) {
        requestInfo("回溯失败", messageOf(error));
        setBusy(false);
      }
    }
  });
}
function RewindAction({ messageId, sessionId, openSession }) {
  const [busy, setBusy] = React.useState(false);
  if (!sessionId || !messageId) return null;
  return h(
    "button",
    {
      type: "button",
      className: "sm-rewind-action",
      title: "回溯到这一轮之前",
      "aria-label": "回溯",
      disabled: busy,
      onClick: () => {
        void startRewind({ sessionId, messageId, openSession, setBusy });
      }
    },
    h(RewindIcon)
  );
}
function RewindFallback({ turn, sessionId, openSession }) {
  const [busy, setBusy] = React.useState(false);
  const targetTurn = turn && Number.isInteger(turn.turn) ? turn.turn : null;
  if (!sessionId || targetTurn === null) return null;
  return h(
    "div",
    { className: "sm-rewind-fallback-row" },
    h(
      "button",
      {
        type: "button",
        className: "sm-rewind-fallback",
        title: "回溯到这一轮之前",
        "aria-label": `回溯第 ${targetTurn} 轮`,
        disabled: busy,
        onClick: () => {
          void startRewind({ sessionId, turn: targetTurn, openSession, setBusy });
        }
      },
      h(RewindIcon),
      h("span", null, "回溯这一轮")
    )
  );
}
function RewindDraftHost({ sessionId, inputActions }) {
  const applied = React.useRef("");
  React.useEffect(() => {
    if (!sessionId || applied.current === sessionId) return void 0;
    const entry = takeRewindDraft(sessionId);
    if (!entry) return void 0;
    applied.current = sessionId;
    let cancelled = false;
    try {
      if (inputActions && typeof inputActions.setDraft === "function") inputActions.setDraft(entry.text);
    } catch {
    }
    const timer = setTimeout(() => {
      if (!cancelled) focusComposer();
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId, inputActions]);
  return null;
}

// client/src/client.js
var name = "dsh-sambanks-session-manager";
var inject = ["slots", "contextMenus"];
function apply(ctx) {
  pluginContext.ctx = ctx;
  ctx.effect(() => {
    const style = document.createElement("style");
    style.setAttribute("data-session-manager", "1");
    style.textContent = styles_default;
    document.head.appendChild(style);
    return () => style.remove();
  }, "session-manager: styles");
  ctx.effect(
    () => ctx.slots.register(
      {
        name: "settings.section",
        id: "session-manager",
        order: 45,
        label: "会话管理",
        inject: () => ({})
      },
      SessionManagerSection
    ),
    "session-manager: settings section"
  );
  ctx.effect(
    () => ctx.slots.register(
      { name: "shell.overlay", id: "session-manager.confirm", inject: () => ({}) },
      ConfirmDialogHost
    ),
    "session-manager: confirm host"
  );
  ctx.effect(
    () => ctx.slots.register(
      { name: "shell.overlay", id: "session-manager.sync", inject: () => ({}) },
      SyncDialogHost
    ),
    "session-manager: sync host"
  );
  ctx.effect(
    () => ctx.slots.inject("conversation.chat.assistant-actions", function* () {
      yield ctx.slots.register(
        {
          name: "conversation.chat.assistant-actions",
          id: "session-manager.rewind",
          order: 20,
          inject: () => ({
            openSession: (sessionId) => {
              const uiWorkspace = ctx.get ? ctx.get("uiWorkspace") : void 0;
              if (uiWorkspace && typeof uiWorkspace.openSession === "function") uiWorkspace.openSession(sessionId);
            }
          })
        },
        RewindAction
      );
    }),
    "session-manager: rewind action"
  );
  ctx.effect(
    () => ctx.slots.inject("conversation.input.dock", function* () {
      yield ctx.slots.register(
        { name: "conversation.input.dock", id: "session-manager.rewind-draft", order: 100, inject: () => ({}) },
        RewindDraftHost
      );
    }),
    "session-manager: rewind draft"
  );
  ctx.effect(
    () => ctx.slots.inject("conversation.chat.turnTail", function* () {
      yield ctx.slots.register(
        {
          name: "conversation.chat.turnTail",
          id: "session-manager.rewind-fallback",
          order: 10,
          inject: () => ({
            openSession: (sessionId) => {
              const uiWorkspace = ctx.get ? ctx.get("uiWorkspace") : void 0;
              if (uiWorkspace && typeof uiWorkspace.openSession === "function") uiWorkspace.openSession(sessionId);
            }
          })
        },
        RewindFallback
      );
    }),
    "session-manager: rewind fallback"
  );
  ctx.slots.inject("contextMenu.icon", function* () {
    yield ctx.slots.register({ name: "contextMenu.icon", key: "sm.color" }, ColorDotIcon);
    yield ctx.slots.register({ name: "contextMenu.icon", key: "sm.folder-add" }, IconFolderAdd);
    yield ctx.slots.register({ name: "contextMenu.icon", key: "sm.sync" }, IconRefresh);
  });
  ctx.effect(
    () => ctx.contextMenus.register({
      id: "session-manager.folder",
      target: FOLDER_TARGET,
      order: 100,
      resolve: (value) => {
        const runAction = (action) => () => {
          if (typeof folderMenuBus.run === "function") folderMenuBus.run(action, value);
        };
        return [
          { id: "new-folder", label: "新建子文件夹", icon: { key: "sm.folder-add" }, run: runAction("newFolder") },
          {
            id: "rename",
            label: "重命名",
            icon: { key: "workspace.rename" },
            run: runAction("rename")
          },
          { id: "color", label: "颜色…", icon: { key: "sm.color" }, run: runAction("color") },
          {
            id: "sync",
            label: "同步…",
            icon: { key: "sm.sync" },
            run: () => syncBus.send({ workspaceId: value.workspaceId, nodeId: value.nodeId, title: value.title })
          },
          {
            id: "delete",
            label: "删除文件夹",
            icon: { key: "workspace.delete" },
            danger: true,
            separatorBefore: true,
            run: runAction("delete")
          }
        ];
      }
    }),
    "session-manager: folder menu"
  );
  ctx.effect(
    () => ctx.contextMenus.register({
      id: "session-manager.color",
      target: "session",
      order: 500,
      resolve: ({ sessionId, displayTitle }) => [
        {
          id: "color",
          label: "颜色…",
          icon: { key: "sm.color" },
          run: () => colorBus.send({ kind: "session", sessionId, title: displayTitle })
        }
      ]
    }),
    "session-manager: session color menu"
  );
  ctx.effect(
    () => ctx.contextMenus.register({
      id: "session-manager.sync",
      target: "session",
      order: 550,
      resolve: ({ sessionId, displayTitle }) => [
        {
          id: "sync",
          label: "同步…",
          icon: { key: "sm.sync" },
          run: () => syncBus.send({ sessionId, title: displayTitle || sessionId })
        }
      ]
    }),
    "session-manager: session sync menu"
  );
  ctx.effect(
    () => ctx.contextMenus.register({
      id: "session-manager.delete",
      target: "session",
      order: 700,
      resolve: ({ sessionId, displayTitle }) => [
        {
          id: "delete",
          label: "删除会话",
          icon: { key: "workspace.delete" },
          danger: true,
          afterContent: true,
          run: () => {
            const title = displayTitle || sessionId;
            const deletingCurrent = sessionId === currentSessionRef.id;
            requestConfirm({
              title: "删除会话",
              message: `确定删除「${title}」？删除会移除日志文件，不可撤销；SessionsExport 里的同步包会保留。${deletingCurrent ? "这是当前正在查看的会话，删除后会退回上一个会话。" : ""}`,
              confirmLabel: "删除",
              danger: true,
              onOk: async () => {
                try {
                  const result = await act("delete", [sessionId], false);
                  const failures = result && Array.isArray(result.failures) ? result.failures : [];
                  if (failures.length > 0) throw new Error(failures[0].reason || "删除失败");
                  const deleted = result && Array.isArray(result.deleted) ? result.deleted : [];
                  if (deleted.length === 0) throw new Error("没有可删除的会话记录");
                  await afterSessionsDeleted(
                    deleted.map((item) => item && item.id).filter(Boolean),
                    { wasCurrent: deletingCurrent }
                  );
                  window.dispatchEvent(new Event("session-manager:refresh"));
                } catch (error) {
                  const reason = error && error.message ? error.message : String(error);
                  requestInfo("删除失败", reason);
                }
              }
            });
          }
        }
      ]
    }),
    "session-manager: session delete menu"
  );
  ctx.effect(
    () => ctx.slots.register(
      {
        name: "sidebar.workspaces",
        priority: -1,
        inject: () => ({
          openSession: (sessionId) => {
            const uiWorkspace = ctx.get ? ctx.get("uiWorkspace") : void 0;
            if (uiWorkspace && typeof uiWorkspace.openSession === "function") uiWorkspace.openSession(sessionId);
          },
          startSession: (workspaceId) => {
            const uiWorkspace = ctx.get ? ctx.get("uiWorkspace") : void 0;
            if (!uiWorkspace || typeof uiWorkspace.startSession !== "function") return;
            if (workspaceId) uiWorkspace.startSession(workspaceId);
            else uiWorkspace.startSession();
          },
          openSessionMenu: (sessionId, title, point) => {
            const menus = ctx.get ? ctx.get("contextMenus") : void 0;
            if (!menus || typeof menus.open !== "function") return;
            menus.open({ kind: "session", value: { sessionId, displayTitle: title } }, point);
          },
          closeContextMenus: () => {
            const menus = ctx.get ? ctx.get("contextMenus") : void 0;
            if (menus && typeof menus.close === "function") menus.close();
          },
          openFolderMenu: (value, point) => {
            const menus = ctx.get ? ctx.get("contextMenus") : void 0;
            if (!menus || typeof menus.open !== "function") return;
            menus.open({ kind: FOLDER_TARGET, value }, point);
          },
          notifyToast: (text) => {
            const menus = ctx.get ? ctx.get("contextMenus") : void 0;
            if (menus && typeof menus.notify === "function") menus.notify(text);
          },
          renameWorkspace: (workspaceId, title) => {
            const workspaces = ctx.get ? ctx.get("workspaces") : void 0;
            return workspaces && typeof workspaces.rename === "function" ? workspaces.rename(workspaceId, title) : Promise.reject(new Error("workspaces 服务不可用"));
          },
          deleteWorkspace: (workspaceId) => {
            const workspaces = ctx.get ? ctx.get("workspaces") : void 0;
            return workspaces && typeof workspaces.delete === "function" ? workspaces.delete(workspaceId) : Promise.reject(new Error("workspaces 服务不可用"));
          },
          moveWorkspace: async (workspaceId, beforeWorkspaceId) => {
            const workspaces = ctx.get ? ctx.get("workspaces") : void 0;
            if (!workspaces || typeof workspaces.insertBefore !== "function") throw new Error("workspaces 服务不可用");
            await workspaces.insertBefore(workspaceId, beforeWorkspaceId || void 0);
          },
          pickWorkspace: async () => {
            const uiWorkspace = ctx.get ? ctx.get("uiWorkspace") : void 0;
            const workspaces = ctx.get ? ctx.get("workspaces") : void 0;
            if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== "function") throw new Error("目录选择器不可用");
            if (!workspaces || typeof workspaces.create !== "function") throw new Error("workspaces 服务不可用");
            const path = await uiWorkspace.pickDirectory();
            if (!path) return null;
            await workspaces.create({ path });
            return path;
          }
        })
      },
      TreeSidebar
    ),
    "session-manager: sidebar tree"
  );
}

  })(module, exports, require);
  return module.exports;
}});
