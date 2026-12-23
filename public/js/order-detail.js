"use strict";
// 订单详情：基础信息、跟进记录、加工点

// 比较改没改：老数据的多选是单个文字、现在是数组，前后空格和换行写法不同也算没改
const normVal = v => JSON.stringify([].concat(hasValue(v) ? v : []).map(x => String(x).replace(/\r\n?/g, "\n").trim()));

function logEntriesHtml(list, o, key, section) {
  const entries = (list || []).slice().sort((a, b) => b.t - a.t);
  if (!entries.length) return `<div class="empty" style="padding:8px 0">暂无打卡记录</div>`;
  const isMainSub = key === "mainLog" || key.startsWith("sub:");
  return `<ul class="log">${entries.map(e => `<li>
    <div class="meta"><b>${esc(e.byName)}</b><span class="num">${fmtT(e.t)}</span>
      <span class="act-row">${canTouchEntry(o, e, section) ? `<button type="button" class="act-btn" onclick="A.editLog('${o.id}','${key}','${e.id}')">改</button>` : ""}
      ${canTouchEntry(o, e, section) ? `<button type="button" class="act-btn" onclick="A.delLog('${o.id}','${key}','${e.id}')">删</button>` : ""}</span></div>
    ${isMainSub && e.process ? `<div class="log-facts"><span>生产工序：${esc(e.process)}</span><span>车工人数：${esc(e.workers)}</span><span>预计下车：${esc(fmtDate(e.estDone))}</span></div>` : ""}
    ${e.text ? `<div class="txt">${esc(e.text)}</div>` : ""}${photoGallery(e.photos)}</li>`).join("")}</ul>`;
}
// 本厂/加工点打卡必填工序、人数、预计下车时间；天天打卡多半跟上次一样，先带出上次填的(预计下车已经过了的不带)
function mainSubAddBoxHtml(oid, key, placeholder, list) {
  const last = (list || []).reduce((m, e) => e.process && (!m || e.t > m.t) ? e : m, null) || {};
  return `<div class="addbox" id="add-${key}">
    <div class="punch3">
    <label class="field"><span>生产工序</span><input class="in" id="proc-${key}" placeholder="例：车缝、锁边" value="${esc(last.process || "")}"></label>
    <label class="field"><span>车工人数</span><input class="in" type="number" inputmode="numeric" id="workers-${key}" placeholder="例：12" value="${esc(last.workers || "")}"></label>
    <label class="field"><span>预计下车时间</span>${dateFieldHtml("est-" + key, last.estDone >= todayStr() ? last.estDone : "")}</label></div>
    ${last.process ? `<div class="punch-hint">已带出上次填的，有变化的改一下</div>` : ""}
    <textarea class="in" id="txt-${key}" placeholder="${esc(placeholder)}" style="margin-top:8px"></textarea>
    ${photoPicker("log:" + key)}
    <div style="margin-top:8px"><button class="btn mini" onclick="A.addLog('${oid}','${key}')">提交打卡</button></div></div>`;
}
function logFieldHtml(o, f, list, addKey, canAdd, section) {
  return `<div class="logfield">
    <div class="lf-head"><span><span class="lf-dot"></span>${esc(f.label)}</span><span class="cnt">${(list || []).length} 条</span>
      ${canAdd ? `<button class="btn mini ghost right" onclick="A.toggleAdd('${addKey}')">＋ 打卡</button>` : ""}</div>
    ${canAdd ? `<div class="addbox" id="add-${addKey}">
      <textarea class="in" id="txt-${addKey}" placeholder="填写当前进度情况，可详细描述…"></textarea>
      ${photoPicker("log:" + addKey)}
      <div style="margin-top:8px"><button class="btn mini" onclick="A.addLog('${o.id}','${addKey}')">提交打卡</button></div></div>` : ""}
    ${logEntriesHtml(list, o, addKey, section)}</div>`;
}
function subCardHtml(o, s, canProdLog) {
  const key = "sub:" + s.id;
  return `<div class="fac">
    <div class="lf-head fac-head">
      <span class="fac-kind">加工点</span><span class="tag hl">${esc(s.name)}</span>
      ${canProdLog || isAdmin() ? `<span class="act-row">${canProdLog ? `<button type="button" class="act-btn" onclick="A.renameSub('${o.id}','${s.id}')">改名</button>` : ""}${
        isAdmin() ? `<button type="button" class="act-btn" onclick="A.delSub('${o.id}','${s.id}')">删除</button>` : ""}</span>` : ""}
      ${canProdLog ? `<button class="btn mini ghost right" onclick="A.toggleAdd('${key}')">＋ 打卡</button>` : ""}
    </div>
    ${canProdLog ? mainSubAddBoxHtml(o.id, key, "该加工点的进度情况（补充说明，选填）…", s.log) : ""}
    ${logEntriesHtml(s.log, o, key, "production")}</div>`;
}

function vDetail() {
  const o = state.orders.find(x => x.id === route.id);
  if (!o) return `<div class="card"><div class="empty">订单不存在</div></div>`;
  const cardFields = (s, card) => state.fields[s].filter(f => fieldCard(f) === card);
  const canEditOrd = canEditSection(o, "order");
  const canOrdLog = canAddLog(o, "order"), canProdLog = canAddLog(o, "production");
  const canInsp = canInspect(o);
  const rowHtml = (f, value) => `<div class="row-item${f.type === "textarea" ? " full" : ""}"><div class="row-main"><div class="row-label">${esc(f.label)}</div></div>${value}</div>`;
  // 单子自己的季节没填过(老单)就显示所在季节
  const readonlyVal = f => {
    const v = displayVal(o, f) || (f.k === "subSeason" ? o.season : f.k === "follower" ? "未指定" : "");
    return `<div class="row-value${v ? "" : " none"}">${esc(f.k === "qty" || f.k === "qtyAdd" ? fmtQty(v) : v) || "—"}</div>`;
  };
  // 款式图、货号、款式名、款式在抬头显示，这里不重复(编辑表单里照样有)
  const infoRows = s => cardFields(s, "info").filter(f => f.type !== "image" && !["styleNo", "styleName", "style"].includes(f.k))
    .map(f => rowHtml(f, readonlyVal(f))).join("");
  // 单独一栏：有权就直接改、改完即存；填后锁定的已填时，管理员/主管可「清空」解锁
  const quickCard = s => {
    const fs = cardFields(s, "quick");
    if (!fs.length) return "";
    const rows = fs.map(f => {
      if (f.type === "dates") return shipRowsHtml(f, s);
      if (!canEditQuick(o, f, s)) return rowHtml(f, readonlyVal(f));
      const clearBtn = f.lock && f.type !== "dates" && hasValue(o.values[f.k]) ? `<button class="btn mini ghost" onclick="A.clearLocked('${o.id}','${f.k}')">清空</button>` : "";
      return rowHtml(f, `<div class="row-value" style="display:flex;align-items:center;gap:10px" onchange="A.quickSet('${o.id}','${f.k}')">${fieldInput(f, o.values[f.k], "qd-")}${clearBtn}</div>`);
    }).join("");
    return `<div class="card" style="margin-top:14px"><div>${rows}</div></div>`;
  };
  // 多次发货：填了几次就几行「发货日期 · 第N次」；下一次不先占一行，点「＋ 发货」选了日期才多一行
  const shipRowsHtml = (f, s) => {
    // 跟服务器一致：填后锁定的只锁已填的，本单有编辑权(业务员也算)都能往后加
    const ds = datesOf(o.values[f.k]), canAdd = f.lock ? canEditSection(o) : canEditSection(o, s);
    const canDel = canAdd && (!f.lock || isAdmin() || isSupervisor());
    const lab = i => ({ label: ds.length > 1 ? `${f.label} · 第${i + 1}次` : f.label });
    const add = () => dateFieldHtml("qd-" + f.k + "--add", "", `A.shipAdd('${o.id}','${f.k}')`, ds.length ? "＋ 发货" : "");
    return ds.map((d, i) => rowHtml(lab(i), `<div class="row-value ship-val"><span class="num">${esc(fmtDate(d))}</span>${canDel
      ? `<button type="button" class="md-x" title="删除这次" aria-label="删除${esc(fmtDate(d))}" onclick="A.shipDel('${o.id}','${f.k}','${d}')">×</button>` : ""}</div>`)).join("")
      + (!canAdd ? (ds.length ? "" : rowHtml(f, readonlyVal(f)))
        : ds.length ? `<div class="row-item ship-more"><div class="md-add">${add()}</div></div>` : rowHtml(f, `<div class="row-value">${add()}</div>`));
  };
  const editForm = s => `<div class="grid2">${cardFields(s, "info").map(f => fieldRow(f, o.values[f.k] || (f.k === "subSeason" ? o.season : ""))).join("")}</div>`;
  const photos = normalizePhotos(o.values.img);
  const headerThumb = coverImgHtml(photos, "header-thumb");
  const latest = latestLog(o), stages = orderStages(o), now = stageNow(stages);

  return `<nav class="jumpbar" aria-label="跳到板块">${[["g-order", "明细"], ["g-prod", "生产"], ["g-insp", "验货"], ["g-follow", "小结"]]
    .map(([c, t]) => `<button type="button" data-sec="${c}" onclick="A.jumpTo('${c}')">${t}</button>`).join("")}</nav>
  <section class="group g-head">
    <div class="card"><div class="card-pad h-wrap">
      <div class="h-id">
        <div class="h-txt">
          <div class="h-top"><span class="h-no">${esc(o.values.styleNo || "")}</span>${orderSeasonTag(o)}</div>
          <div class="h-name">${esc(orderNames(o))}</div>
          ${latest ? `<div class="h-latest">最近更新：${esc(latest.fieldLabel)}${latest.text ? " · " + esc(latest.text) : ""} · <span class="num">${fmtT(latest.t)}</span></div>` : ""}
        </div>
        ${headerThumb}
      </div>
      <div class="h-prog"><div class="steps-head">进度 <b class="num">${stages.filter(s => s.done).length}/${stages.length}</b> · 当前 <b>${esc(now.name)}</b></div>
      <ol class="steps" aria-label="进度：${esc(now.name)}">${stages.map((s, i) => {
        const st = stageState(s, i, now);
        return `<li class="step ${st}"${i === now.i ? ' aria-current="step"' : ""}><button type="button" onclick="A.jumpTo('${s.sec}')"
          title="${st === "done" ? "已有记录" : st === "skip" ? "这步没有记录" : "还没到"}"><i></i><span>${st === "done" ? `<em>✓ </em>` : ""}${esc(s.label)}</span>
          <small class="num">${s.t ? `${new Date(s.t).getMonth() + 1}/${new Date(s.t).getDate()}` : st === "skip" ? "未记录" : ""}</small></button></li>`;
      }).join("")}</ol></div>
    </div></div></section>

  <section class="group g-order">
    <div class="group-title"><span class="cat-title">一、订单明细</span>${canEditOrd ? `<button class="btn mini ghost right" onclick="A.toggleBasic()">${editingBasic ? "取消" : "编辑"}</button>` : ""}</div>
    <div class="card">${editingBasic && canEditOrd
      ? `${editForm("order")}
         <div class="btn-row form-actions"><button class="btn" onclick="A.saveBasic('${o.id}')">保存修改</button><button class="btn ghost" onclick="A.toggleBasic()">取消</button></div>`
      : `<div class="info">${infoRows("order")}</div>`}</div>
    ${quickCard("order")}
    <div class="card" style="margin-top:14px">${cardFields("order", "log").map(f => logFieldHtml(o, f, o.logs[f.k] || [], f.k, canOrdLog, "order")).join("")}</div>
  </section>

  <section class="group g-prod">
    <div class="group-title"><span class="cat-title">二、生产明细</span>${canEditOrd ? `<button class="btn mini ghost right" onclick="A.toggleFollower()">${editingFollower ? "取消" : "编辑"}</button>` : ""}</div>
    <div class="card">${editingFollower && canEditOrd
      ? `${editForm("production")}<div class="btn-row form-actions"><button class="btn" onclick="A.saveBasic('${o.id}')">保存修改</button><button class="btn ghost" onclick="A.toggleFollower()">取消</button></div>`
      : `<div class="info">${infoRows("production")}</div>`}</div>
    <div class="card" style="margin-top:14px">
      ${cardFields("production", "log").filter(f => f.k === "cutting").map(f => logFieldHtml(o, f, o.logs[f.k] || [], f.k, canProdLog, "production")).join("")}
      <div class="prodgroup-title"><span><span class="lf-dot"></span>生产进度</span></div>
      <div class="logfield" style="padding-top:0">
        <div class="fac">
          <div class="lf-head fac-head"><span class="fac-kind">本厂</span>
            <span class="tag hl">${esc(o.values.factory) || "未指定"}</span>
            ${canProdLog ? `<button class="btn mini ghost right" onclick="A.toggleAdd('mainLog')">＋ 打卡</button>` : ""}</div>
          ${canProdLog ? mainSubAddBoxHtml(o.id, "mainLog", "本厂生产进度（补充说明，选填）…", o.mainLog) : ""}
          ${logEntriesHtml(o.mainLog, o, "mainLog", "production")}</div>
        ${(o.subs || []).map(s => subCardHtml(o, s, canProdLog)).join("")}
        ${canProdLog ? `<div class="fac">
          <button class="btn mini ghost" onclick="A.addSubPrompt('${o.id}')">＋ 添加加工点</button></div>` : ""}
      </div>
      ${cardFields("production", "log").filter(f => f.k !== "cutting").map(f => logFieldHtml(o, f, o.logs[f.k] || [], f.k, canProdLog, "production")).join("")}
    </div>
    ${quickCard("production")}
  </section>

  <section class="group g-insp">
    <div class="group-title"><span class="cat-title">三、验货问题</span>${canInsp ? `<button class="btn mini ghost right" onclick="A.toggleAdd('insp')">＋ 新增</button>` : ""}</div>
    <div class="card">
      ${canInsp ? `<div class="addbox" id="add-insp">
        <div id="insp-items"><label class="field"><span>发现问题</span><textarea class="in insp-p" style="min-height:62px"></textarea></label></div>
        <div class="field" style="border:0"><span>照片</span>${photoPicker("insp")}</div>
        <div class="btn-row"><button class="btn mini ghost" onclick="A.inspAddRow()">＋ 再加一条</button>
          <button class="btn mini" onclick="A.saveInsp('${o.id}')">保存验货记录</button></div></div>` : ""}
      ${o.inspections.length ? o.inspections.slice().sort((a, b) => b.t - a.t).map(g => inspBatchHtml(o, g, canInsp)).join("")
        : `<div class="empty">暂无验货记录</div>`}</div>
  </section>

  <section class="group g-follow">
    <div class="group-title"><span class="cat-title">四、跟单小结</span>${canOrdLog || canProdLog ? `<button class="btn mini ghost right" onclick="A.toggleAdd('follow')">＋ 添加</button>` : ""}</div>
    <div class="card">
      ${canOrdLog || canProdLog ? `<div class="addbox" id="add-follow" style="padding:12px 16px">
        <textarea class="in" id="txt-follow" placeholder="填写跟单过程中的问题、沟通事项…"></textarea>
        ${photoPicker("follow")}
        <div style="margin-top:8px"><button class="btn mini" onclick="A.addFollow('${o.id}')">提交</button></div></div>` : ""}
      ${o.followIssues.length ? `<ul class="log" style="padding:4px 16px 12px">${o.followIssues.slice().sort((a, b) => b.t - a.t).map(e => `<li>
        <div class="meta"><b>${esc(e.byName)}</b><span class="num">${fmtT(e.t)}</span>${canTouchEntry(o, e) ? `<span class="act-row">
          <button type="button" class="act-btn" onclick="A.editFollow('${o.id}','${e.id}')">改</button>
          <button type="button" class="act-btn" onclick="A.delFollow('${o.id}','${e.id}')">删</button></span>` : ""}</div>
        ${e.text ? `<div class="txt">${esc(e.text)}</div>` : ""}${photoGallery(e.photos)}</li>`).join("")}</ul>` : `<div class="empty">暂无记录</div>`}</div>
  </section>
  ${isAdmin() ? `<section class="group g-del"><div class="btn-row" style="padding-left:0;padding-right:0">
    <button class="btn danger ghost block" onclick="A.delOrder('${o.id}')">删除此订单</button></div></section>` : ""}`;
}

// 编辑表单里真正改过的字段；单子的季节没填过时表单里预填的是所在季节，没改也不算改
function changedValues(o) {
  const values = {}; A.collectScalars("order", values); A.collectScalars("production", values);
  Object.keys(values).forEach(k => { if (normVal(values[k]) === normVal(o.values[k]) || (k === "subSeason" && !o.values[k] && values[k] === o.season)) delete values[k]; });
  return values;
}
// 手机跳转条：滚到哪个板块，哪个就标蓝
function spyJump() {
  const bar = document.querySelector(".jumpbar"); if (!bar || !bar.offsetHeight) return;
  const line = bar.getBoundingClientRect().bottom + 40, bs = [...bar.children];
  const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
  let cur = atEnd ? bs.length - 1 : 0;
  if (!atEnd) bs.forEach((b, i) => { const el = document.querySelector(".page > ." + b.dataset.sec); if (el && el.getBoundingClientRect().top <= line) cur = i; });
  bs.forEach((b, i) => i === cur ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"));
}
window.addEventListener("scroll", spyJump, { passive: true });

Object.assign(A, {
  // 单独一栏里改了就存；填后锁定的字段头一次填要先确认，取消就恢复原样
  quickSet(oid, key) {
    const o = state.orders.find(x => x.id === oid), f = allFieldDefs().find(x => x.k === key);
    if (!o || !f) return;
    const val = readFieldInput(f, "qd-" + key), cur = o.values[key];
    if (val === undefined || normVal(val) === normVal(cur)) return;
    const save = () => run(() => api("PATCH", "/orders/" + oid, { values: { [key]: val } }), "已更新");
    // 多个日期：删的不用确认(只有管理员/主管有 ✕)，新加的每次都确认
    const added = f.type === "dates" ? val.filter(d => !datesOf(cur).includes(d)) : null;
    if (!f.lock || (added ? !added.length : hasValue(cur))) return save();
    modal({ title: `确认${f.label}：${added ? added.map(fmtDate).join("、") : displayVal({ values: { [key]: val } }, f)}`,
      body: added ? "添加后只有管理员或主管能删除。" : "填写后不可以再次修改。",
      okText: "确认", onOk: save, onCancel: render });
  },
  shipAdd(oid, key) {
    const o = state.orders.find(x => x.id === oid), f = allFieldDefs().find(x => x.k === key), el = $("qd-" + key + "--add");
    if (!o || !f || !el || !el.value) return;
    const cur = datesOf(o.values[key]), d = el.value;
    // 没加成(取消、重复、断网)就只还原日期框，不整页重画，免得冲掉写到一半的打卡
    const reset = () => { el.value = ""; A.syncDateLabel(el.id); };
    if (cur.includes(d)) { reset(); return toast("这个日期已经有了"); }
    const save = () => { reset(); return run(() => api("PATCH", "/orders/" + oid, { values: { [key]: [...cur, d].sort() } }), "已添加"); };
    if (!f.lock) return save();
    modal({ title: `确认${f.label}（第${cur.length + 1}次）：${fmtDate(d)}`, body: "添加后只有管理员或主管能删除。", okText: "确认", onOk: save, onCancel: reset });
  },
  shipDel(oid, key, d) {
    const o = state.orders.find(x => x.id === oid), f = allFieldDefs().find(x => x.k === key); if (!o || !f) return;
    confirmDanger(`删除${f.label} ${fmtDate(d)}？`, "删掉这一次发货记录。", () =>
      run(() => api("PATCH", "/orders/" + oid, { values: { [key]: datesOf(o.values[key]).filter(x => x !== d) } }), "已删除"), "确认删除");
  },
  clearLocked(oid, key) {
    const f = allFieldDefs().find(x => x.k === key); if (!f) return;
    confirmDanger(`清空${f.label}？`, "清空后这一项会解锁，可以重新填写。",
      () => run(() => api("PATCH", "/orders/" + oid, { values: { [key]: "" } }), `${f.label}已清空`), "确认清空");
  },

  // 开关任何一张编辑表单都会重画整页，另一张里改了没存的也会没掉，所以先问
  toggleBasic(sure) {
    if (!sure && hasDraft()) return askDrop(() => A.toggleBasic(true));
    editingBasic = !editingBasic;
    resetPhotoPending();
    if (editingBasic) { const o = state.orders.find(x => x.id === route.id); photoDraft = { img: normalizePhotos(o && o.values.img) }; }
    else photoDraft = {};
    render();
  },
  toggleFollower(sure) {
    if (!sure && hasDraft()) return askDrop(() => A.toggleFollower(true));
    if (sure) {  // 选了不保存，打卡框里加的照片也一起丢掉
      const o = state.orders.find(x => x.id === route.id);
      resetPhotoPending(); photoDraft = editingBasic ? { img: normalizePhotos(o && o.values.img) } : {};
    }
    editingFollower = !editingFollower;
    render();
  },
  // 只提交改过的字段：表单开着时别人改了别的字段，不会被这里的旧值盖回去；什么都没改就直接收起
  async saveBasic(oid) {
    if (photosBlocked("img")) return;
    const o = state.orders.find(x => x.id === oid); if (!o) return;
    const values = changedValues(o);
    const season = ($("nf-season") || {}).value || "", body = { values };
    if (season && season !== o.season) body.season = season;
    const close = r => { editingBasic = false; editingFollower = false; photoDraft = {}; return r; };
    if (!Object.keys(values).length && !body.season) { close(); return render(); }
    await run(() => api("PATCH", "/orders/" + oid, body).then(close), "已保存修改");
  },
  delOrder(oid) {
    confirmDanger("删除此订单？", "删除后不可恢复，订单下的全部打卡记录一并删除。",
      () => run(() => api("DELETE", "/orders/" + oid).then(() => { go("orders", null, "force"); }), "订单已删除"));
  },

  toggleAdd(key) {
    const b = $("add-" + key); if (!b) return;
    const open = b.classList.toggle("show"), btn = document.querySelector(`[onclick="A.toggleAdd('${key}')"]`);
    if (btn) { btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = open ? "收起" : btn.dataset.t; btn.setAttribute("aria-expanded", open); }
    if (!open) { if (b.contains(document.activeElement)) document.activeElement.blur(); return; }
    // 电脑上直接能打字；手机上不自动弹键盘(常常只拍照)，只把填写框滚进屏幕
    if (isDesk()) { const f = b.querySelector("input:not([type=file]):not([type=date]),textarea"); if (f) f.focus(); }
    else if (b.scrollIntoView) b.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  },
  async addLog(oid, key) {
    if (photosBlocked("log:" + key)) return;
    const el = $("txt-" + key), text = ((el && el.value) || "").trim();
    const photos = photoDraft["log:" + key] || [];
    const body = { key, text, photos };
    const isMainSub = key === "mainLog" || key.startsWith("sub:");
    if (isMainSub) {
      const process = ($("proc-" + key) || {}).value || "", workers = ($("workers-" + key) || {}).value || "";
      const estDone = ($("est-" + key) || {}).value || "";
      if (!process.trim() || !workers.trim() || !estDone) return toast("请填写生产工序、车工人数、预计下车时间");
      Object.assign(body, { process: process.trim(), workers: workers.trim(), estDone });
    } else if (!text && !photos.length) return toast("请填写打卡内容或加照片");
    await once("log", () => run(() => api("POST", `/orders/${oid}/logs`, body).then(r => { delete photoDraft["log:" + key]; return r; }), "打卡成功"));
  },
  // 改打卡：文字、照片(可增删)，本厂/加工点另有工序、人数、预计下车时间
  editLog(oid, key, eid) {
    const o = state.orders.find(x => x.id === oid);
    const list = key === "mainLog" ? o.mainLog
      : key.startsWith("sub:") ? ((o.subs.find(s => s.id === key.slice(4)) || {}).log || [])
      : (o.logs[key] || []);
    const e = list.find(x => x.id === eid); if (!e) return;
    const isMainSub = key === "mainLog" || key.startsWith("sub:");
    editEntryModal({ title: "修改打卡", ctx: "edit:" + eid, text: e.text, photos: e.photos, allowEmpty: isMainSub,
      extraHtml: isMainSub ? `
        <label class="field"><span>生产工序</span><input class="in" id="el-proc" value="${esc(e.process || "")}"></label>
        <label class="field"><span>车工人数</span><input class="in" type="number" id="el-workers" value="${esc(e.workers || "")}"></label>
        <label class="field"><span>预计下车时间</span>${dateFieldHtml("el-est", e.estDone || "")}</label>` : "",
      collect: () => {
        if (!isMainSub) return {};
        const x = { process: $("el-proc").value.trim(), workers: $("el-workers").value.trim(), estDone: $("el-est").value };
        return x.process && x.workers && x.estDone ? x : "请填写生产工序、车工人数、预计下车时间";
      },
      save: body => api("PATCH", `/orders/${oid}/logs/${key}/${eid}`, body) });
  },
  editFollow(oid, eid) {
    const o = state.orders.find(x => x.id === oid);
    const e = o && o.followIssues.find(x => x.id === eid); if (!e) return;
    editEntryModal({ title: "修改跟单小结", ctx: "edit:" + eid, text: e.text, photos: e.photos,
      save: body => api("PATCH", `/orders/${oid}/follow/${eid}`, body) });
  },
  delLog(oid, key, eid) {
    confirmDanger("删除这条打卡记录？", "", () => run(() => api("DELETE", `/orders/${oid}/logs/${key}/${eid}`), "已删除"));
  },

  addSubPrompt(oid) {
    askText({ title: "添加加工点", okText: "添加" },
      name => run(() => api("POST", `/orders/${oid}/subs`, { name }), "已添加加工点：" + name));
  },
  renameSub(oid, subId) {
    const o = state.orders.find(x => x.id === oid);
    const sub = o && o.subs.find(x => x.id === subId);
    if (!sub) return;
    askText({ title: "修改加工点名称", value: sub.name, okText: "保存" },
      name => run(() => api("PATCH", `/orders/${oid}/subs/${subId}`, { name }), "已修改"));
  },
  delSub(oid, subId) {
    confirmDanger("删除这个加工点？", "删除后该加工点下的打卡记录一并删除，且不可恢复。",
      () => run(() => api("DELETE", `/orders/${oid}/subs/${subId}`), "已删除"));
  },

  async addFollow(oid) {
    if (photosBlocked("follow")) return;
    const text = ($("txt-follow").value || "").trim();
    const photos = photoDraft.follow || [];
    if (!text && !photos.length) return toast("请填写内容或加照片");
    await once("follow", () => run(() => api("POST", `/orders/${oid}/follow`, { text, photos }).then(r => { delete photoDraft.follow; return r; }), "已添加"));
  },
  // 跳到板块：停在吸顶的标题栏和跳转条下面
  jumpTo(cls) {
    const el = document.querySelector(".page > ." + cls), bar = document.querySelector(".jumpbar");
    if (!el || !bar) return;
    const top = el.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(bar).top) || 0) - bar.offsetHeight - 8;
    window.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });
  },
  delFollow(oid, eid) {
    confirmDanger("删除这条记录？", "", () => run(() => api("DELETE", `/orders/${oid}/follow/${eid}`), "已删除"));
  },
});
