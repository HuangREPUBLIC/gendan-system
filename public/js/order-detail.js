"use strict";
// 订单详情：基础信息、跟进记录、加工点

const normVal = v => hasValue(v) ? JSON.stringify(v) : "";

function logEntriesHtml(list, o, key, section) {
  const entries = (list || []).slice().sort((a, b) => b.t - a.t);
  if (!entries.length) return `<div class="empty" style="padding:8px 0">暂无打卡记录</div>`;
  const isMainSub = key === "mainLog" || key.startsWith("sub:");
  return `<ul class="log">${entries.map(e => `<li>
    <div class="meta"><b>${esc(e.byName)}</b><span class="num">${fmtT(e.t)}</span>
      <span class="act-row">${canTouchEntry(o, e, section) ? `<button type="button" class="act-btn" onclick="A.editLog('${o.id}','${key}','${e.id}')">改</button>` : ""}
      ${canTouchEntry(o, e, section) ? `<button type="button" class="act-btn" onclick="A.delLog('${o.id}','${key}','${e.id}')">删</button>` : ""}</span></div>
    ${isMainSub && e.process ? `<div style="font-size:13px;color:var(--ink-2);margin-top:2px">
      生产工序：${esc(e.process)} · 车工人数：${esc(e.workers)} · 预计下车：${esc(fmtDate(e.estDone))}</div>` : ""}
    ${e.text ? `<div class="txt">${esc(e.text)}</div>` : ""}${photoGallery(e.photos)}</li>`).join("")}</ul>`;
}
// 本厂/加工点打卡必填工序、人数、预计下车时间
function mainSubAddBoxHtml(oid, key, placeholder) {
  return `<div class="addbox" id="add-${key}">
    <label class="field"><span>生产工序</span><input class="in" id="proc-${key}" placeholder="例：车缝、锁边"></label>
    <label class="field"><span>车工人数</span><input class="in" type="number" id="workers-${key}" placeholder="例：12"></label>
    <label class="field"><span>预计下车时间</span>${dateFieldHtml("est-" + key, "")}</label>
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
  return `<div style="margin-top:10px;border-top:.5px solid var(--line);padding-top:10px">
    <div class="lf-head fac-head">
      <span class="fac-kind">加工点</span><span class="tag hl">${esc(s.name)}</span>
      ${canProdLog || isAdmin() ? `<span class="act-row">${canProdLog ? `<button type="button" class="act-btn" onclick="A.renameSub('${o.id}','${s.id}')">改名</button>` : ""}${
        isAdmin() ? `<button type="button" class="act-btn" onclick="A.delSub('${o.id}','${s.id}')">删除</button>` : ""}</span>` : ""}
      ${canProdLog ? `<button class="btn mini ghost right" onclick="A.toggleAdd('${key}')">＋ 打卡</button>` : ""}
    </div>
    ${canProdLog ? mainSubAddBoxHtml(o.id, key, "该加工点的进度情况（补充说明，选填）…") : ""}
    ${logEntriesHtml(s.log, o, key, "production")}</div>`;
}

function vDetail() {
  const o = state.orders.find(x => x.id === route.id);
  if (!o) return `<div class="card"><div class="empty">订单不存在</div></div>`;
  const cardFields = (s, card) => state.fields[s].filter(f => fieldCard(f) === card);
  const canEditOrd = canEditSection(o, "order");
  const canOrdLog = canAddLog(o, "order"), canProdLog = canAddLog(o, "production");
  const canInsp = canInspect(o);
  const rowHtml = (f, value) => `<div class="row-item"><div class="row-main"><div class="row-label">${esc(f.label)}</div></div>${value}</div>`;
  // 单子自己的季节没填过(老单)就显示所在季节
  const readonlyVal = f => `<div class="row-value">${esc(displayVal(o, f) || (f.k === "subSeason" ? o.season : "")) || "—"}</div>`;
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
  // 多次发货：一次一行「发货日期 · 第N次」，最后一行加下一次
  const shipRowsHtml = (f, s) => {
    const ds = datesOf(o.values[f.k]), canAdd = canEditQuick(o, f, s) || (f.lock && canEditSection(o, s));
    const canDel = canAdd && (!f.lock || isAdmin() || isSupervisor());
    const lab = i => ({ label: ds.length + (canAdd ? 1 : 0) > 1 ? `${f.label} · 第${i + 1}次` : f.label });
    return ds.map((d, i) => rowHtml(lab(i), `<div class="row-value ship-val"><span class="num">${esc(fmtDate(d))}</span>${canDel
      ? `<button type="button" class="md-x" title="删除这次" aria-label="删除${esc(fmtDate(d))}" onclick="A.shipDel('${o.id}','${f.k}','${d}')">×</button>` : ""}</div>`)).join("")
      + (canAdd ? rowHtml(lab(ds.length), `<div class="row-value">${dateFieldHtml("qd-" + f.k + "--add", "", `A.shipAdd('${o.id}','${f.k}')`)}</div>`)
        : ds.length ? "" : rowHtml(f, readonlyVal(f)));
  };
  const editForm = s => `<div class="grid2">${cardFields(s, "info").map(f => fieldRow(f, o.values[f.k] || (f.k === "subSeason" ? o.season : ""))).join("")}</div>`;
  const photos = normalizePhotos(o.values.img);
  const headerThumb = coverImgHtml(photos, "header-thumb");
  const latest = latestLog(o), stages = orderStages(o), now = stageNow(stages);

  return `<nav class="jumpbar" aria-label="跳到板块">${[["g-order", "明细"], ["g-prod", "生产"], ["g-insp", "验货"], ["g-follow", "小结"]]
    .map(([c, t]) => `<button type="button" onclick="A.jumpTo('${c}')">${t}</button>`).join("")}</nav>
  <section class="group g-head">
    <div class="card"><div class="card-pad">
      <div style="display:flex;align-items:center;gap:14px">
        <div style="flex:none;display:flex;flex-direction:column;gap:6px;align-items:flex-start">${seasonTag(o.season, "font-size:14px;padding:5px 12px")}${subTagHtml(o)}</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:20px;font-weight:700;letter-spacing:-.02em">${esc(o.values.styleNo || "")}</div>
          <div style="color:var(--ink-2);margin-top:2px">${esc([o.values.styleName, o.values.style].filter(Boolean).join(" "))}</div>
          ${latest ? `<div class="h-latest">最近更新：${esc(latest.fieldLabel)}${latest.text ? " · " + esc(latest.text) : ""} · <span class="num">${fmtT(latest.t)}</span></div>` : ""}
        </div>
        ${headerThumb}
      </div>
      <div class="steps-head">进度 <b class="num">${stages.filter(s => s.done).length}/${stages.length}</b> · 当前 <b>${esc(now.name)}</b></div>
      <ol class="steps" aria-label="进度：${esc(now.name)}">${stages.map((s, i) => {
        const st = stageState(s, i, now);
        return `<li class="step ${st}"${i === now.i ? ' aria-current="step"' : ""}><button type="button" onclick="A.jumpTo('${s.sec}')"
          title="${st === "done" ? "已有记录" : st === "skip" ? "这步没有记录" : "还没到"}"><i></i><span>${st === "done" ? "✓ " : ""}${esc(s.label)}</span>
          <small class="num">${s.t ? `${new Date(s.t).getMonth() + 1}/${new Date(s.t).getDate()}` : st === "skip" ? "未记录" : ""}</small></button></li>`;
      }).join("")}</ol>
    </div></div></section>

  <section class="group g-order">
    <div class="group-title"><span class="cat-title">一、订单明细</span>${canEditOrd ? `<button class="btn mini ghost right" onclick="A.toggleBasic()">${editingBasic ? "取消" : "编辑"}</button>` : ""}</div>
    <div class="card">${editingBasic && canEditOrd
      ? `${editForm("order")}
         <div class="btn-row"><button class="btn" onclick="A.saveBasic('${o.id}')">保存修改</button></div>`
      : infoRows("order")}</div>
    ${quickCard("order")}
    <div class="card" style="margin-top:14px">${cardFields("order", "log").map(f => logFieldHtml(o, f, o.logs[f.k] || [], f.k, canOrdLog, "order")).join("")}</div>
  </section>

  <section class="group g-prod">
    <div class="group-title"><span class="cat-title">二、生产明细</span>${canEditOrd ? `<button class="btn mini ghost right" onclick="A.toggleFollower()">${editingFollower ? "取消" : "编辑"}</button>` : ""}
      <span style="margin-left:8px;font-size:var(--fs-cap);color:var(--ink-2)">${o.values.follower ? `负责人 ${esc(uname(o.values.follower))}` : "未指定下厂员"}</span></div>
    <div class="card">${editingFollower && canEditOrd
      ? `${editForm("production")}<div class="btn-row"><button class="btn" onclick="A.saveBasic('${o.id}')">保存修改</button></div>`
      : infoRows("production")}</div>
    <div class="card" style="margin-top:14px">
      ${cardFields("production", "log").filter(f => f.k === "cutting").map(f => logFieldHtml(o, f, o.logs[f.k] || [], f.k, canProdLog, "production")).join("")}
      <div class="prodgroup-title"><span><span class="lf-dot"></span>生产进度</span></div>
      <div class="logfield" style="padding-top:0">
        <div style="margin-top:10px;border-top:.5px solid var(--line);padding-top:10px">
          <div class="lf-head fac-head"><span class="fac-kind">本厂</span>
            <span class="tag hl">${esc(o.values.factory) || "未指定"}</span>
            ${canProdLog ? `<button class="btn mini ghost right" onclick="A.toggleAdd('mainLog')">＋ 打卡</button>` : ""}</div>
          ${canProdLog ? mainSubAddBoxHtml(o.id, "mainLog", "本厂生产进度（补充说明，选填）…") : ""}
          ${logEntriesHtml(o.mainLog, o, "mainLog", "production")}</div>
        ${(o.subs || []).map(s => subCardHtml(o, s, canProdLog)).join("")}
        ${canProdLog ? `<div style="margin-top:10px;border-top:.5px solid var(--line);padding-top:10px">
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
    if (cur.includes(d)) { toast("这个日期已经有了"); return render(); }
    const save = () => run(() => api("PATCH", "/orders/" + oid, { values: { [key]: [...cur, d].sort() } }), "已添加");
    if (!f.lock) return save();
    modal({ title: `确认${f.label}（第${cur.length + 1}次）：${fmtDate(d)}`, body: "添加后只有管理员或主管能删除。", okText: "确认", onOk: save, onCancel: render });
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

  toggleBasic() {
    editingBasic = !editingBasic;
    resetPhotoPending();
    if (editingBasic) { const o = state.orders.find(x => x.id === route.id); photoDraft = { img: normalizePhotos(o && o.values.img) }; }
    else photoDraft = {};
    render();
  },
  toggleFollower() {
    editingFollower = !editingFollower;
    render();
  },
  // 只提交改过的字段：表单开着时别人改了别的字段，不会被这里的旧值盖回去；什么都没改就直接收起
  async saveBasic(oid) {
    if (photosBlocked("img")) return;
    const o = state.orders.find(x => x.id === oid); if (!o) return;
    const values = {}; A.collectScalars("order", values); A.collectScalars("production", values);
    // 单子的季节没填过时表单里预填的是所在季节，没改也不算改
    Object.keys(values).forEach(k => { if (normVal(values[k]) === normVal(o.values[k]) || (k === "subSeason" && !o.values[k] && values[k] === o.season)) delete values[k]; });
    const season = ($("nf-season") || {}).value || "", body = { values };
    if (season && season !== o.season) body.season = season;
    const close = r => { editingBasic = false; editingFollower = false; photoDraft = {}; return r; };
    if (!Object.keys(values).length && !body.season) { close(); return render(); }
    await run(() => api("PATCH", "/orders/" + oid, body).then(close), "已保存修改");
  },
  delOrder(oid) {
    confirmDanger("删除此订单？", "删除后不可恢复，订单下的全部打卡记录一并删除。",
      () => run(() => api("DELETE", "/orders/" + oid).then(() => go("orders")), "订单已删除"));
  },

  toggleAdd(key) { const b = $("add-" + key); if (b) b.classList.toggle("show"); },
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
    await run(() => api("POST", `/orders/${oid}/logs`, body).then(r => { delete photoDraft["log:" + key]; return r; }), "打卡成功");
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
    await run(() => api("POST", `/orders/${oid}/follow`, { text, photos }).then(r => { delete photoDraft.follow; return r; }), "已添加");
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
