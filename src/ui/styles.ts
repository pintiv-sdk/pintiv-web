// The UI's stylesheet, adopted by pintiv's shadow root (constructable: no <style> element, so a
// strict style-src doesn't block it, and the site's CSS can't reach in).
export const UI_CSS = `
.pv-layer{--pv-blue:#2504fd;--pv-ink:#040838;--pv-muted:#5b6079;--pv-surface:#fff;--pv-line:#e3e4ee;--pv-soft:#efecff;--pv-tile:#eeebff;--pv-link:#2504fd;--pv-shadow:0 12px 40px rgba(4,8,56,.18),0 2px 8px rgba(4,8,56,.08);
 position:fixed;inset:0;z-index:2147483646;font:400 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--pv-ink);-webkit-font-smoothing:antialiased;text-align:left;letter-spacing:normal;pointer-events:none;-webkit-tap-highlight-color:transparent}
.pv-layer *{box-sizing:border-box}
/* The pintiv button stays over pin mode (the layer sits just under it). An open comment field,
   thread or preview goes over it (it may reach the corner); on a phone, a sheet, the comment
   field's dock and the toolbox take the corner: the button hides. */
.pv-launch:has(~ .pv-layer :is(.pv-composer,.pv-card)){z-index:2147483645}
.pv-launch:has(~ .pv-layer :is(.pv-sheet,.pv-dock,.pvd-phone)){display:none}
.pv-layer{cursor:auto}
@media (prefers-color-scheme:dark){.pv-layer{--pv-ink:#f2f1ff;--pv-muted:#a9a8c3;--pv-surface:#1d1b2b;--pv-line:#34324a;--pv-soft:#2a2650;--pv-tile:#2f2a5c;--pv-link:#9d8cff;--pv-shadow:0 12px 40px rgba(0,0,0,.5),0 2px 8px rgba(0,0,0,.3)}}
.pv-layer button{font:inherit;color:inherit}
.pv-x{all:unset;box-sizing:border-box;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:var(--pv-ink);background:var(--pv-tile)}
.pv-x:focus-visible,.pv-opt:focus-visible,.pv-send:focus-visible,.pv-linkbtn:focus-visible,.pv-stage:focus-visible{outline:3px solid #9d8cff;outline-offset:2px}
.pv-ic{display:inline-grid;place-items:center;line-height:0}
.pv-scrim{position:fixed;inset:0;pointer-events:auto;background:transparent}
.pv-scrim.pv-dim{background:rgba(4,8,56,.32)}
/* The chooser, a popover above the button */
.pv-pop{position:fixed;right:24px;bottom:96px;width:360px;max-width:calc(100vw - 32px);max-height:calc(100vh - 120px);overflow:auto;background:var(--pv-surface);border-radius:20px;box-shadow:var(--pv-shadow);padding:20px 20px 14px;pointer-events:auto;animation:pv-pop .16s ease-out}
.pv-pop::after{content:"";position:fixed;right:44px;bottom:88px;border:8px solid transparent;border-top-color:var(--pv-surface);border-bottom:0}
.pv-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.pv-title{font-size:22px;font-weight:650;margin:2px 0 0;line-height:1.2}
.pv-sub{color:var(--pv-muted);margin:6px 0 14px}
.pv-opts{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.pv-opt{all:unset;box-sizing:border-box;width:100%;display:grid;grid-template-columns:44px 1fr auto;gap:14px;align-items:center;padding:14px;border-radius:14px;border:1px solid var(--pv-line);cursor:pointer;color:var(--pv-ink)}
.pv-opt:hover{background:var(--pv-soft)}
.pv-opt.pv-primary{background:var(--pv-soft);border-color:transparent}
.pv-tile{width:44px;height:44px;border-radius:12px;background:var(--pv-tile);display:grid;place-items:center;color:var(--pv-blue)}
.pv-primary .pv-tile{background:var(--pv-blue);color:#fff}
.pv-opt b{display:block;font-weight:600;font-size:15px}
.pv-opt small{display:block;color:var(--pv-muted);font-size:13px;margin-top:2px}
.pv-note{display:flex;gap:6px;align-items:center;color:var(--pv-muted);font-size:12px;margin:12px 0 0}
.pv-powered{display:flex;gap:5px;align-items:center;justify-content:center;color:var(--pv-muted);font-size:12px;margin-top:10px}
.pv-powered b{color:var(--pv-ink);font-weight:700;letter-spacing:-.01em}
.pv-close-link{all:unset;display:block;text-align:center;color:var(--pv-link);font-weight:600;font-size:16px;padding:12px;cursor:pointer}
/* Sheets on phones */
.pv-sheet{position:fixed;left:0;right:0;bottom:0;width:auto;max-width:none;max-height:85vh;border-radius:24px 24px 0 0;padding:8px 20px calc(16px + env(safe-area-inset-bottom));animation:pv-up .22s ease-out}
.pv-sheet::after{display:none}
.pv-grab{width:36px;height:4px;border-radius:2px;background:var(--pv-line);margin:4px auto 14px}
/* Pin mode */
.pv-bar{position:fixed;top:0;left:0;right:0;height:calc(56px + env(safe-area-inset-top,0px));padding-top:env(safe-area-inset-top,0px);background:var(--pv-surface);border-bottom:1px solid var(--pv-line);display:flex;align-items:center;gap:16px;padding-left:16px;padding-right:16px;pointer-events:auto;animation:pv-down .2s ease-out;z-index:3}
.pv-bar .pv-x{background:transparent}
.pv-hint{flex:1;text-align:center;color:var(--pv-muted);font-size:14px;margin-right:48px}
.pv-bar-pins .pv-hint{margin-right:0}
.pv-hint{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
/* After a send, on a phone: the Sent hint wraps to two lines (the bar is narrow; Draw shows its icon only meanwhile) */
.pv-bar-sent .pv-drawbtn>span:last-child:not(:first-child){display:none}.pv-bar-sent .pv-drawbtn{padding:0 9px}
.pv-hint.pv-hint2{white-space:normal;text-overflow:clip;text-align:left;font-size:12px;line-height:15px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.pv-drawbtn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 16px;border:1px solid var(--pv-line);border-radius:18px;cursor:pointer;font-weight:500;color:var(--pv-ink)}
.pv-drawbtn[aria-pressed=true]{background:var(--pv-soft);border-color:var(--pv-blue)}
.pv-barright{display:flex;align-items:center;gap:10px;margin-left:auto}
.pv-cdraw{background:transparent;color:var(--pv-muted)}
.pv-drawbtn:focus-visible,.pv-cdraw:focus-visible{outline:3px solid #9d8cff;outline-offset:2px}
@media (max-width:600px){.pv-bar{gap:10px}.pv-drawbtn{padding:0 12px}}
.pv-stage{position:fixed;left:0;right:0;bottom:0;overflow:hidden;pointer-events:none;outline:none}
.pv-shot{position:absolute;left:0;top:0;display:block}
.pv-tint{position:absolute;inset:0;pointer-events:none}
.pv-border{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 2px rgba(37,4,253,.9),inset 0 0 24px 6px rgba(37,4,253,.28)}
.pv-pin{position:absolute;width:28px;height:28px;margin:-28px 0 0 -14px;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(4,8,56,.35))}
.pv-box{position:absolute;border:2px solid var(--pv-blue);background:rgba(37,4,253,.08);border-radius:4px;pointer-events:none}
.pv-outline{position:absolute;border:2px dashed var(--pv-blue);border-radius:8px;pointer-events:none;box-shadow:0 0 0 3px rgba(255,255,255,.7)}
.pv-follow{position:absolute;background:#040838;color:#fff;border-radius:999px;padding:5px 10px;font-size:12px;font-weight:500;white-space:nowrap;pointer-events:none;z-index:2}
.pv-follow[hidden]{display:none}
.pv-cursor{position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;border:2px solid var(--pv-blue);border-radius:50%;pointer-events:none;background:rgba(37,4,253,.12)}
.pv-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#040838;color:#fff;border-radius:999px;padding:10px 18px;font-weight:500;pointer-events:none;white-space:nowrap;box-shadow:var(--pv-shadow);z-index:4}
/* Centred without a transform: pins win slides it with one. */
.pv-layer .pv-linkbtn,.pv-layer .pv-close-link{color:var(--pv-link)}
.pv-layer .pv-close-link{display:block;width:100%;text-align:center;font-weight:600}
.pv-composer.pv-sheet{animation:pv-up .22s ease-out}
@media (prefers-color-scheme:dark){.pv-layer .pv-opt:not(.pv-primary) .pv-tile{color:#b3a8ff}}
.pv-prompt{position:fixed;z-index:4;max-width:calc(100vw - 16px);background:#040838;color:#fff;border-radius:999px;padding:8px 14px;font-size:13px;font-weight:500;white-space:nowrap;pointer-events:none;box-shadow:var(--pv-shadow);animation:pv-pop .2s ease-out .15s both}
.pv-prompt::before{content:"";position:absolute;left:calc(var(--pv-arrow,50%) - 6px);border:6px solid transparent}
.pv-prompt[data-side=below]::before{top:-12px;border-bottom-color:#040838}
.pv-prompt[data-side=above]::before{bottom:-12px;border-top-color:#040838}
@media (prefers-color-scheme:dark){.pv-prompt{background:#f2f1ff;color:#040838}.pv-prompt[data-side=below]::before{border-bottom-color:#f2f1ff}.pv-prompt[data-side=above]::before{border-top-color:#f2f1ff}}
.pv-hinttoast{left:0;right:0;bottom:64px;margin:0 auto;width:max-content;max-width:calc(100vw - 32px);transform:none}
.pv-thanks{bottom:auto;top:50%;transform:translate(-50%,-50%);border-radius:16px;padding:16px 22px;font-size:16px}
/* After a send: Done in ✕'s place, and the "Sent" note (centred without a transform: pins win slides it with one) */
.pv-done{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:18px;cursor:pointer;font-weight:500;background:var(--pv-blue);color:#fff;flex:none}
.pv-done:hover{background:#1d03c9}
.pv-done:focus-visible,.pv-nbtn:focus-visible{outline:3px solid #9d8cff;outline-offset:2px}
.pv-sentnote{position:fixed;left:0;right:0;margin:0 auto;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;display:flex;align-items:center;gap:10px;height:38px;padding:0 14px;border-radius:20px;background:#111434;color:#fff;font-size:14px;line-height:18px;white-space:nowrap;pointer-events:none;box-shadow:var(--pv-shadow);z-index:4;animation:pv-pop .16s ease-out}
.pv-sentnote b{font-weight:600}.pv-sentnote span{color:#ccd1e5;overflow:hidden;text-overflow:ellipsis;min-width:0}.pv-sent-tick{flex:none}
/* The failed-sends notice under the bar */
.pv-notice{position:fixed;left:0;right:0;margin:0 auto;width:max-content;max-width:calc(100vw - 16px);display:flex;align-items:center;gap:6px;background:var(--pv-surface);color:var(--pv-ink);border-radius:12px;border-left:4px solid #c4231c;box-shadow:var(--pv-shadow);padding:6px 6px 6px 14px;font-size:14px;pointer-events:auto;z-index:4;animation:pv-pop .16s ease-out}
.pv-ntext{flex:1;min-width:0;margin-right:6px}
.pv-nbtn{all:unset;box-sizing:border-box;flex:none;height:32px;padding:0 10px;border-radius:8px;cursor:pointer;font-weight:600;font-size:13px;line-height:32px;color:var(--pv-link)}
.pv-nbtn:hover{background:var(--pv-soft)}
.pv-layer .pv-nbtn{color:var(--pv-link)}.pv-layer .pv-done{color:#fff}
@media (prefers-color-scheme:dark){.pv-notice{border-left-color:#ff8a80}}
/* The comment box */
.pv-composer{position:fixed;width:340px;max-width:calc(100vw - 16px);background:var(--pv-surface);border-radius:18px;box-shadow:var(--pv-shadow);pointer-events:auto;overflow:hidden;animation:pv-pop .14s ease-out;z-index:5}
.pv-composer.pv-sheet{width:auto;max-width:none;padding:8px 0 env(safe-area-inset-bottom)}
.pv-cbody{padding:16px 16px 12px}
.pv-text{all:unset;box-sizing:border-box;display:block;width:100%;min-height:52px;max-height:180px;overflow:auto;font-size:15px;line-height:1.4;color:var(--pv-ink);white-space:pre-wrap;word-break:break-word;caret-color:var(--pv-blue)}
.pv-text::placeholder{color:var(--pv-muted)}
.pv-row{display:flex;align-items:center;gap:10px;margin-top:12px}
.pv-thumb{width:52px;height:34px;border-radius:6px;background:var(--pv-line);object-fit:cover;display:block;border:1px solid var(--pv-line)}
.pv-shotlabel{flex:1;font-size:13px;line-height:1.3}
.pv-linkbtn{all:unset;cursor:pointer;color:var(--pv-link);font-weight:600;font-size:13px}
.pv-send{all:unset;box-sizing:border-box;width:40px;height:40px;border-radius:50%;background:var(--pv-blue);color:#fff;display:grid;place-items:center;cursor:pointer;flex:none}
.pv-send[disabled]{opacity:.4;cursor:default}
.pv-send[aria-busy=true]{animation:pv-pulse 1s ease-in-out infinite}
.pv-meta{border-top:1px solid var(--pv-line);padding:10px 16px 12px;color:var(--pv-muted);font-size:12.5px}
.pv-meta p{margin:0}
.pv-foot{display:flex;justify-content:space-between;gap:10px;align-items:flex-end;margin-top:6px;font-size:12px}
.pv-foot .pv-powered{margin:0;flex:none}
.pv-err{color:#c4231c;font-size:13px;margin:8px 0 0}
@media (prefers-color-scheme:dark){.pv-err{color:#ff8a80}.pv-toast{background:#f2f1ff;color:#040838}}
.pv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@keyframes pv-pop{from{opacity:0;transform:translateY(6px) scale(.98)}}
@keyframes pv-up{from{transform:translateY(100%)}}
@keyframes pv-down{from{transform:translateY(-100%)}}
@keyframes pv-pulse{50%{opacity:.6}}
@media (prefers-reduced-motion:reduce){.pv-layer *{animation:none!important;transition:none!important}}
`;
