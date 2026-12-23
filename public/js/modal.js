"use strict";
// 通用弹窗

function confirmDanger(title, body, onOk, okText) {
  modal({ title, body, danger: true, okText: okText || "确认删除", onOk });
}
function askText(opts, onText) {
  modal(Object.assign({ input: "text" }, opts, { onOk: v => { const t = (v || "").trim(); if (t) onText(t); } }));
}

function modal(opts) { modalState = opts; renderModal(); }
function renderModal() {
  const mask = $("mask");
  if (!modalState) { mask.classList.remove("show"); mask.innerHTML = ""; return; }
  const o = modalState;
  mask.classList.toggle("sheet", !!o.sheet);  // 手机上从底部弹出的列表
  mask.innerHTML = `<div class="modal${o.wide ? " wide" : ""}" role="dialog" aria-modal="true">
    <div class="m-title">${esc(o.title)}</div>
    ${o.body ? `<div class="m-body">${esc(o.body)}</div>` : ""}
    ${o.html ? `<div style="margin-top:14px">${o.html}</div>` : ""}
    ${o.input === "textarea" ? `<textarea class="in" id="m-input" style="margin-top:14px;min-height:110px"></textarea>`
      : o.input ? `<input class="in" id="m-input" style="margin-top:14px" placeholder="${esc(o.placeholder || "")}" ${o.password ? 'type="password"' : ""}>` : ""}
    <div class="m-actions">
      <button class="btn ghost" onclick="A.modalCancel()">取消</button>
      ${o.cancelOnly ? "" : `<button class="btn ${o.danger ? "danger" : ""}" onclick="A.modalOk()">${esc(o.okText || "确定")}</button>`}
    </div></div>`;
  mask.classList.add("show");
  if (o.input) { const i = $("m-input"); i.value = o.value || ""; i.focus(); if (o.input !== "textarea") i.select(); }
  // 焦点放到按钮上，键盘直接回车；删除类的停在「取消」上，免得手快删掉
  else if (!o.html) { const bs = mask.querySelectorAll(".m-actions .btn"); bs[o.danger ? 0 : bs.length - 1].focus(); }
}
document.addEventListener("keydown", e => {
  if (!modalState || lightbox) return;
  if (e.isComposing || e.keyCode === 229) return;  // 拼音选字时的回车、Esc 不算
  if (e.key === "Escape") A.modalCancel();
  else if (e.key === "Enter" && e.target.id === "m-input" && e.target.tagName === "INPUT") { e.preventDefault(); A.modalOk(); }
});
// 点弹窗外面关掉：只限没有东西可填的(选季节、确认框)
$("mask").addEventListener("click", e => { if (e.target.id === "mask" && modalState && !modalState.input && !modalState.wide && (!modalState.html || modalState.cancelOnly)) A.modalCancel(); });

Object.assign(A, {
  modalOk() {
    const st = modalState; if (!st) return;
    const v = st.input ? ($("m-input") ? $("m-input").value : "") : null;
    if (st.keepOpenOnOk) { if (st.onOk) st.onOk(v); return; }
    modalState = null; renderModal();
    if (st.onOk) st.onOk(v);
  },
  modalCancel() {
    const st = modalState; modalState = null; renderModal();
    if (st && st.onCancel) st.onCancel();
  },
});
