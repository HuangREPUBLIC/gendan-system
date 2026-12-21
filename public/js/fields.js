"use strict";
// 订单字段的表单控件：下拉、日期、多选工厂、季节标签

// 字段类型名称(同服务端 FIELD_TYPES)；添加字段只给常用的几种，其余是内置字段在用的
const FIELD_TYPE_LABEL = {
  text: "文本", number: "数字", date: "日期", select: "下拉单选", multiselect: "下拉多选",
  "user-staff": "选员工（不含主管）", log: "进度打卡（保留历史）",
  textarea: "多行文本", "user-any": "选人：所有人", "user-sales": "选业务员", "user-follower": "选下厂员",
  "factory-prod": "选服装工厂", "factory-fabric": "选面料工厂", "factory-emb": "选绣印工厂"
};
const FIELD_TYPE_CHOICES = ["text", "number", "date", "select", "multiselect", "user-staff", "log"];
const fieldHasOptions = type => type === "select" || type === "multiselect";
// 人员下拉：值存用户 id，显示姓名
const USER_FIELD_PICK = {
  "user-staff": u => u.template !== "supervisor" && u.template !== "admin",
  "user-any": () => true,
  "user-sales": u => u.template === "sales",
  "user-follower": u => u.template === "follower"
};
const isUserField = f => !!USER_FIELD_PICK[f.type];

function optionsFor(f) {
  if (isUserField(f)) return state.users.filter(USER_FIELD_PICK[f.type]).map(u => [u.id, u.name]);
  if (f.type === "factory-fabric") return state.factories.fabric.map(x => [x, x]);
  if (f.type === "factory-emb") return state.factories.emb.map(x => [x, x]);
  if (f.type === "factory-prod") return state.factories.prod.map(x => [x, x]);
  // 订单自己的季节：季节列表 + 在下拉里新增的选项(如 FW2728 EXTRA)
  if (f.k === "subSeason") return [...new Set([...seasonOptions("").slice().reverse(), ...(f.options || [])])].map(x => [x, x]);
  if (fieldHasOptions(f.type)) return (f.options || []).map(x => [x, x]);
  return null;
}
function displayVal(o, f) {
  const v = (o.values || {})[f.k];
  if (v == null || v === "") return "";
  if (f.type === "dates") return datesOf(v).map(fmtDate).join("、");
  if (Array.isArray(v)) return v.length ? v.join("、") : "";
  if (isUserField(f)) return uname(v) || v;
  if (f.type === "date") return fmtDate(v);
  return v;
}
// 多个日期(发货日期)：老数据可能是单个字符串
const datesOf = v => [].concat(v || []).filter(Boolean);
// 多选字段：值存数组，用标签+下拉逐个添加
const isMultiPick = f => f.type === "multiselect" || f.type === "factory-fabric" || f.type === "factory-emb";
const allFieldDefs = () => [...state.fields.order, ...state.fields.production];
const scalarFields = s => state.fields[s].filter(f => f.type !== "log");
// 字段在详情页哪张卡片：进度打卡 / 单独一栏(直接填，可能填后锁定) / 基本信息(点「编辑」改)
const fieldCard = f => f.type === "log" ? "log" : f.quick ? "quick" : "info";
function fieldInput(f, val, prefix) {
  prefix = prefix || "nf-";
  const id = prefix + f.k;
  if (isMultiPick(f)) return multiPickHtml(f, val, id);
  if (f.type === "dates") return datesHtml(id, val, !f.lock || isAdmin() || isSupervisor() || prefix !== "qd-");
  const opts = optionsFor(f);
  if (opts) {
    // 值不在下拉列表里(导入的、已离职的人等)也保留显示，免得一保存就被清空
    const label = !isUserField(f) ? val : formerUserById(val) ? uname(val) + "（已离职）" : uname(val) || val;
    const extra = val && !opts.some(([v]) => v === val) ? [[val, label]] : [];
    const add = f.k === "subSeason" && canCreateOrder();  // 下拉最后一项直接新增季节选项
    return `<select class="in" id="${id}"${add ? ` onchange="if(this.value==='__add')A.addSubSeasonOpt('${id}')"` : ""}><option value="">请选择</option>${[...extra, ...opts].map(([v, t]) =>
      `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(t)}</option>`).join("")}${add ? `<option value="__add">＋ 新增季节选项…</option>` : ""}</select>`;
  }
  if (f.type === "textarea") return `<textarea class="in" id="${id}">${esc(val || "")}</textarea>`;
  if (f.type === "date") return dateFieldHtml(id, val);
  if (f.type === "number") return `<input class="in" type="number" inputmode="decimal" id="${id}" value="${esc(val || "")}">`;
  if (f.type === "image") return photoPicker("img");
  // 数量弹数字键盘；货号关掉自动大写和联想
  const kb = f.k === "qty" ? ` inputmode="numeric" pattern="[0-9,]*"`
    : f.k === "styleNo" ? ` autocapitalize="characters" autocorrect="off" spellcheck="false"` : "";
  return `<input class="in" id="${id}" value="${esc(val || "")}" autocomplete="off"${kb}>`;
}
// 读控件里的值：多选的隐藏框里是 JSON 数组，其余去掉首尾空格；控件不在页面上返回 undefined
function readFieldInput(f, id) {
  const el = $(id); if (!el) return undefined;
  if (!isMultiPick(f) && f.type !== "dates") return el.value.trim();
  try { return JSON.parse(el.value || "[]"); } catch (e) { return []; }
}
const fieldRow = (f, val, prefix) => `<label class="field"><span>${esc(f.label)}</span>${fieldInput(f, val, prefix)}</label>`;

// 多选：面料/绣印工厂可挂多个供应商，自定义多选字段同理
function multiPickHtml(f, val, id) {
  const opts = optionsFor(f) || [];
  const arr = Array.isArray(val) ? val.slice() : (val ? [val] : []);
  const remaining = opts.filter(([v]) => !arr.includes(v));
  return `<div class="multifactory" data-id="${id}">
    <div class="multifactory-chips">${arr.length ? arr.map(v => chipHtml(v, `A.removeMultiPick('${id}','${encodeURIComponent(v)}')`)).join("")
      : `<span class="row-sub">未选择</span>`}</div>
    ${remaining.length ? `<div style="display:flex;gap:8px;margin-top:8px">
      <select class="in" id="${id}--add"><option value="">选择要添加的${f.type === "multiselect" ? "选项" : "工厂"}</option>${remaining.map(([v, t]) =>
        `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</select>
      <button type="button" class="btn mini ghost" onclick="A.addMultiPick('${id}')">添加</button></div>` : ""}
    <input type="hidden" id="${id}" value='${esc(JSON.stringify(arr))}'></div>`;
}

// 多个日期：已填的排成标签(能删的带 ✕)，下面一个日期框选了就加一条；隐藏框里是 JSON 数组
function datesHtml(id, val, canRemove) {
  const arr = datesOf(val);
  return `<div class="multidates" data-id="${id}" data-rm="${canRemove ? 1 : 0}">
    ${arr.length ? `<ol class="md-list">${arr.map((d, i) => `<li><span class="md-n">第${i + 1}次</span><span class="md-d num">${esc(fmtDate(d))}</span>${
      canRemove ? `<button type="button" class="md-x" title="删除这次" aria-label="删除${esc(fmtDate(d))}" onclick="A.removeDate('${id}','${d}')">×</button>` : ""}</li>`).join("")}</ol>` : ""}
    <div class="md-add">${dateFieldHtml(id + "--add", "", `A.addDate('${id}')`).replace("选择日期</button>", (arr.length ? "＋ 再加一次发货" : "选择日期") + "</button>")}</div>
    <input type="hidden" id="${id}" value='${esc(JSON.stringify(arr))}'></div>`;
}
// 原生日期框透明盖在中文按钮上直接接收点击(部分手机不支持 showPicker)
function dateFieldHtml(id, val, extraOnChange) {
  return `<div class="datefield">
    <button type="button" class="in date-btn ${val ? "" : "empty"}" id="${id}--label" tabindex="-1"
      >${val ? esc(fmtDate(val)) : "选择日期"}</button>
    <input type="date" id="${id}" class="date-native" value="${esc(val || "")}" autocomplete="off"
      onchange="${extraOnChange ? extraOnChange + ";" : ""}A.syncDateLabel('${id}')" onclick="A.openDate(this)" onfocus="A.openDate(this)"></div>`;
}

// 订单里用到但已被删掉的季节仍要显示
function seasonOptions(cur) {
  const list = (state.seasons || []).slice();
  state.orders.forEach(o => { if (o.season && !list.includes(o.season)) list.unshift(o.season); });
  if (cur && !list.includes(cur)) list.unshift(cur);
  return list;
}
// 侧边栏的季节 = 订单表 season 列；每单自己的「季节」(values.subSeason，如 EXTRA)只是标注，改它不会把单挪出侧边栏那个季节
const subOf = o => String((o.values || {}).subSeason || "").trim();
const seasonMatch = (o, sel) => !sel || o.season === sel;
const seasonSelValid = sel => seasonOptions("").includes(sel);
// 季节四色轮换：按后台季节顺序取色；已删的季节按名字算固定颜色
function seasonTone(s) {
  let i = (state.seasons || []).indexOf(s);
  if (i < 0) i = [...String(s || "")].reduce((h, c) => h + c.charCodeAt(0), 0);
  return "s" + (i % 4);
}
function seasonTag(s, style) {
  return `<span class="tag season ${seasonTone(s)}"${style ? ` style="${style}"` : ""}>${esc(s)}</span>`;
}
function seasonSelectHtml(cur, prefix) {
  return `<select class="in" id="${(prefix || "nf-")}season"><option value="">请选择季节</option>${
    seasonOptions(cur).map(s => `<option ${s === cur ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>`;
}

Object.assign(A, {
  openDate(el) {
    // 点在日期数字上也强制弹选择器
    try { if (el.showPicker) el.showPicker(); } catch (e) { }
  },
  syncDateLabel(id) {
    const el = $(id), lab = $(id + "--label"); if (!el || !lab) return;
    lab.textContent = el.value ? fmtDate(el.value) : "选择日期";
    lab.classList.toggle("empty", !el.value);
  },

  syncFileName(id, name) {
    const el = $(id + "--name"); if (el) el.textContent = name || "未选择文件";
  },

  collectScalars(section, into) {
    for (const f of scalarFields(section)) {
      // 款式图选择框开着(photoDraft.img 有值)才带上，否则只存「二、生产明细」会把款式图清空
      if (f.type === "image") { if (photoDraft.img) into[f.k] = photoDraft.img; continue; }
      const v = readFieldInput(f, "nf-" + f.k);
      if (v !== undefined) into[f.k] = v;
    }
  },
  addMultiPick(id) {
    const sel = $(id + "--add"); if (!sel || !sel.value) return;
    const hidden = $(id); let arr = []; try { arr = JSON.parse(hidden.value || "[]"); } catch (e) { }
    if (!arr.includes(sel.value)) arr.push(sel.value);
    A.rerenderMultiPick(id, arr);
  },
  removeMultiPick(id, encVal) {
    const hidden = $(id); let arr = []; try { arr = JSON.parse(hidden.value || "[]"); } catch (e) { }
    arr = arr.filter(v => v !== decodeURIComponent(encVal));
    A.rerenderMultiPick(id, arr);
  },
  addSubSeasonOpt(id) {
    const el = $(id), prev = [...el.options].find(x => x.defaultSelected);
    el.value = prev ? prev.value : "";
    askText({ title: "新增季节选项", placeholder: "例：FW2728 EXTRA" }, async name => {
      try {
        await api("POST", "/fields/subSeason/options", { name });
        await refresh();
        const sel = $(id); if (!sel) return;
        if (![...sel.options].some(x => x.value === name)) sel.add(new Option(name, name), sel.options[sel.options.length - 1]);
        sel.value = name; toast("已新增：" + name);
      } catch (e) { toast((e && e.error) || "新增失败"); }
    });
  },
  addDate(id) {
    const add = $(id + "--add"), hidden = $(id); if (!add || !add.value || !hidden) return;
    const arr = datesOf(JSON.parse(hidden.value || "[]"));
    if (!arr.includes(add.value)) arr.push(add.value);
    A.rerenderDates(id, arr.sort());
  },
  removeDate(id, d) {
    const hidden = $(id); if (!hidden) return;
    A.rerenderDates(id, JSON.parse(hidden.value || "[]").filter(x => x !== d));
  },
  rerenderDates(id, arr) {
    const box = document.querySelector(`.multidates[data-id="${CSS.escape(id)}"]`); if (!box) return;
    box.outerHTML = datesHtml(id, arr, box.dataset.rm === "1");
    $(id).dispatchEvent(new Event("change", { bubbles: true }));  // 详情页单独一栏靠它保存
  },
  rerenderMultiPick(id, arr) {
    const container = document.querySelector(`.multifactory[data-id="${CSS.escape(id)}"]`); if (!container) return;
    const fKey = id.replace(/^(nf-|qd-|imp\d+-)/, "");
    const f = allFieldDefs().find(x => x.k === fKey);
    if (!f) return;
    container.outerHTML = multiPickHtml(f, arr, id);
    $(id).dispatchEvent(new Event("change", { bubbles: true }));  // 详情页单独一栏靠它保存
  },
});
