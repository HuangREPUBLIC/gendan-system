"use strict";
// 订单列表和筛选

function latestLog(o) {
  let best = null;
  for (const f of allFieldDefs().filter(f => f.type === "log")) for (const e of (o.logs[f.k] || [])) if (!best || e.t > best.t) best = { ...e, fieldLabel: f.label };
  for (const s of (o.subs || [])) for (const e of s.log) if (!best || e.t > best.t) best = { ...e, fieldLabel: s.name };
  // 本厂打卡挪出 subs 后漏算了，「最新」和「近7天有更新」都看不到本厂进度
  for (const e of (o.mainLog || [])) if (!best || e.t > best.t) best = { ...e, fieldLabel: "本厂" };
  // 本厂/加工点的说明是选填，没写就显示生产工序
  return best && Object.assign(best, { text: best.text || best.process || "" });
}
const isRecent = l => !!l && (Date.now() - l.t) <= 7 * 24 * 60 * 60 * 1000;
// 进度各步，顺序同详情页：订单明细的打卡栏、裁剪、生产(本厂+加工点)、其余生产打卡栏、发货；有一条记录就算做到了
// t：这一步最近一次记录的时间(发货取最后一次发货日期)；sec：点了跳到哪个板块
function orderStages(o) {
  const logFs = s => state.fields[s].filter(f => f.type === "log"), prod = logFs("production");
  const lastT = list => (list || []).reduce((m, e) => Math.max(m, e.t || 0), 0);
  const step = sec => f => ({ label: f.label.replace(/进度$/, ""), done: !!(o.logs[f.k] || []).length, t: lastT(o.logs[f.k]), sec });
  const prodT = Math.max(lastT(o.mainLog), ...(o.subs || []).map(s => lastT(s.log)));
  const ships = datesOf(o.values.shipDate);
  return [...logFs("order").map(step("g-order")), ...prod.filter(f => f.k === "cutting").map(step("g-prod")),
    { label: "生产", done: !!(o.mainLog || []).length || (o.subs || []).some(s => (s.log || []).length > 0), t: prodT, sec: "g-prod" },
    ...prod.filter(f => f.k !== "cutting").map(step("g-prod")),
    { label: ships.length > 1 ? `发货×${ships.length}` : "发货", done: ships.length > 0,
      t: ships.length ? new Date(ships[ships.length - 1]).getTime() : 0, sec: "g-prod" }];
}
// 做到的最后一步：下标和名字
function stageNow(stages) {
  const i = stages.map(s => s.done).lastIndexOf(true);
  return { i, name: i < 0 ? "未开始" : i === stages.length - 1 ? "已发货" : stages[i].label };
}
// 每步的状态：done 有记录 / skip 后面已做、这步没记录 / todo 还没到
const stageState = (s, i, now) => s.done ? "done" : i < now.i ? "skip" : "todo";
// 列表/表格：每步一小格，做到的填色、跳过的浅色，后面写做到哪一步(已发货标绿)
function progressHtml(o) {
  const stages = orderStages(o), now = stageNow(stages);
  return `<span class="o-prog${now.i === stages.length - 1 ? " ok" : ""}"><span class="segs" aria-hidden="true">${
    stages.map((s, i) => `<i class="${stageState(s, i, now)}"></i>`).join("")}</span>${esc(now.name)}</span>`;
}
// 订单只标一个季节：单子自己选的(如 FW2728 EXTRA)，没选就是所在季节；颜色跟所在季节走
const orderSeasonTag = (o, style) => `<span class="tag season ${seasonTone(o.season)}"${style ? ` style="${style}"` : ""}>${esc(subOf(o) || o.season)}</span>`;
// 件数：数量 + 追加数量
const numOf = v => parseFloat(String(v || "").replace(/[,，\s]/g, "")) || 0;
const qtyText = o => esc(o.values.qty || "-") + (numOf(o.values.qtyAdd) ? `<span class="qty-add">+${esc(o.values.qtyAdd)}</span>` : "");
// 当前季节：没选过就取上次看的；上次的没了取最新建的那单所在季节
function curSeason() {
  if (filt.season === null) {
    let s = null; try { s = localStorage.getItem("daka_season"); } catch (e) { }
    if (!s || !seasonSelValid(s)) s = null;  // 不再有「全部季节」，永远在某一季里
    if (s === null) {
      const newest = state.orders.reduce((a, o) => !a || o.createdAt > a.createdAt ? o : a, null);
      const g = seasonOptions("").slice(-1)[0];
      s = newest ? newest.season : g || "";
    }
    filt.season = s;
  }
  return filt.season;
}
// 电脑上的表格视图：一行一单，点行进详情
function ordersTableHtml(rows) {
  const cells = o => {
    const l = latestLog(o);
    return [orderSeasonTag(o), `<b>${esc(o.values.styleNo || "")}</b>`, esc([o.values.styleName, o.values.style].filter(Boolean).join(" ")),
      esc(uname(o.values.sales)) || "—", esc(uname(o.values.follower)) || "未指定", qtyText(o),
      esc(fmtDate(o.values.deadline)) || "-", progressHtml(o),
      l ? `<div class="t-latest">${esc(l.fieldLabel)}${l.text ? "：" + esc(l.text) : ""}</div><div class="t-sub">${fmtT(l.t)}</div>` : "—"];
  };
  return `<div class="card tbl-wrap otable-wrap"><table class="tbl otable">
    <tr>${["季节", "货号", "款式", "业务员", "下厂员", "数量", "交期", "进度", "最新更新"].map(t => `<th>${t}</th>`).join("")}</tr>
    ${rows.map(o => `<tr class="tap" tabindex="0" onclick="go('detail','${o.id}')" onkeydown="if(event.key==='Enter')go('detail','${o.id}')">${
      cells(o).map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
}
// 概览卡片筛选条件显示成可取消的标签
function statFilterChip() {
  const label = filt.ship === "pending" ? "进行中（未填发货日期）"
    : filt.ship === "shipped" ? "已发货" : filt.recent ? "近7天有更新" : "";
  if (!label) return "";
  return ` <span class="tag filter-chip">${esc(label)}
    <a href="javascript:void(0)" onclick="A.setStatFilter('all')" title="取消筛选">✕</a></span>`;
}
function vOrders() {
  curSeason();
  // 只看指定工厂的人：工厂筛选锁成他的工厂，不列别的工厂(他看到的单服务端已按工厂过滤)
  const lockedFactories = myPerms().scope === "factory" ? (me().scopeFactories || []) : null;
  const factoryKw = lockedFactories ? "" : filt.factoryKw;
  // 概览卡片的数字跟随其它筛选条件
  const baseFiltered = state.orders.filter(o =>
    seasonMatch(o, filt.season) &&
    (!filt.sales || o.values.sales === filt.sales) &&
    (!filt.follower || o.values.follower === filt.follower) &&
    (!filt.kw || [o.values.styleNo, o.values.styleName, o.values.style]
      .join(" ").toLowerCase().includes(filt.kw.toLowerCase())) &&
    (!factoryKw || orderFactories(o).includes(factoryKw))
  );
  const list = baseFiltered.filter(o =>
    (!filt.ship || (filt.ship === "shipped") === hasValue(o.values.shipDate)) &&
    (!filt.recent || isRecent(latestLog(o)))
  ).slice().sort((a, b) => b.createdAt - a.createdAt);
  // 按最近更新：最近有打卡的排前面，没有记录的排最后(彼此仍按创建时间)
  if (filt.sort === "recent") {
    const lastT = new Map(list.map(o => [o, (latestLog(o) || {}).t || 0]));
    list.sort((a, b) => lastT.get(b) - lastT.get(a));
  }
  const shown = list.slice(0, listLimit), asTable = listView === "table" && shown.length > 0;
  const opt = (arr, cur) => arr.map(([v, t]) =>
    `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`).join("");
  const allFactories = [...new Set([...state.factories.prod, ...state.factories.fabric, ...state.factories.emb])];
  // 只看自己相关订单时，业务员不显示业务员筛选、下厂员不显示下厂员筛选
  const myTemplate = (me() || {}).template;
  const hidePeopleFilter = tpl => myTemplate === tpl && myPerms().scope === "own";
  // 筛选里的人：在职的按职位列；离职的只要还挂在看得到的订单上也列出来，方便找他的单交接
  const peopleOpts = (tpl, k) => [...state.users.filter(u => u.template === tpl).map(u => [u.id, u.name]),
    ...state.formerUsers.filter(u => state.orders.some(o => o.values[k] === u.id)).map(u => [u.id, u.name + "（已离职）"])];
  const all = baseFiltered;
  const shipped = all.filter(o => hasValue(o.values.shipDate)).length;
  const recent = all.filter(o => isRecent(latestLog(o))).length;
  const pct = n => all.length ? Math.round(n / all.length * 100) + "%" : "—";
  // state.orders 已按权限过滤，合计的是自己能看到的
  const sumOf = (arr, k) => arr.reduce((t, o) => t + numOf(o.values[k]), 0);
  const qtySum = arr => (sumOf(arr, "qty") + sumOf(arr, "qtyAdd")).toLocaleString("zh-CN");
  // 实发数量：发货那一栏(生产明细的单独一栏)里第一个数字字段，占比按件数算；还没加这个字段时按单数算
  const shipQtyF = state.fields.production.find(f => f.quick && f.type === "number");
  const totalQty = sumOf(all, "qty") + sumOf(all, "qtyAdd"), shippedQty = shipQtyF ? sumOf(all, shipQtyF.k) : 0;
  const shippedSub = shipQtyF
    ? `实发 ${shippedQty.toLocaleString("zh-CN")} 件 · 占 ${totalQty ? Math.round(shippedQty / totalQty * 100) + "%" : "—"}`
    : "占 " + pct(shipped);
  // 点卡片按条件筛选，再点取消
  const statActive = k => k === "all" ? (!filt.ship && !filt.recent)
    : k === "recent" ? !!filt.recent : filt.ship === k;
  const statCard = (key, label, value, sub, icon, tone) => `<button type="button"
    class="dstat${statActive(key) ? " on" : ""}" onclick="A.setStatFilter('${key}')"
    aria-pressed="${statActive(key)}" title="点击筛选出这些订单">
    <span class="dstat-ic ${tone || ""}">${icon}</span>
    <div class="dstat-main"><div class="dstat-label">${esc(label)}</div>
      <div class="dstat-num num">${esc(String(value))}</div>
      <div class="dstat-sub">${esc(sub)}</div></div></button>`;
  return `<section class="group dstats-wrap"><div class="dstats">
      ${statCard("all", "订单总数", all.length, "合计数量 " + qtySum(all) + " 件", ICONS.orders)}
      ${statCard("pending", "进行中", all.length - shipped, "尚未填写发货日期", ICONS.clock, "warn")}
      ${statCard("shipped", "已发货", shipped, shippedSub, ICONS.truck, "ok")}
      ${statCard("recent", "近7天有更新", recent, "占 " + pct(recent), ICONS.pulse, "sky")}
    </div></section>
  <section class="group">
    <div class="card"><div class="filters">
      <input class="in f-kw" id="flt-kw" type="search" enterkeyhint="search" autocomplete="off" placeholder="搜货号 / 款式名" value="${esc(filt.kw)}" oninput="A.setFKw(this.value)">
      <div class="f-chips">
      ${hidePeopleFilter("sales") ? "" : `<select class="in${filt.sales ? " on" : ""}" aria-label="按业务员筛选" onchange="A.setF('sales',this.value)"><option value="">全部业务员</option>${opt(peopleOpts("sales", "sales"), filt.sales)}</select>`}
      ${hidePeopleFilter("follower") ? "" : `<select class="in${filt.follower ? " on" : ""}" aria-label="按下厂员筛选" onchange="A.setF('follower',this.value)"><option value="">全部下厂员</option>${opt(peopleOpts("follower", "follower"), filt.follower)}</select>`}
      ${lockedFactories ? `<select class="in on" aria-label="按工厂筛选" disabled title="只能看这些工厂的订单"><option>工厂：${esc(lockedFactories.join("、"))}</option></select>`
        : `<select class="in${filt.factoryKw ? " on" : ""}" aria-label="按工厂筛选" onchange="A.setF('factoryKw',this.value)"><option value="">全部工厂</option>${opt(allFactories.map(x => [x, x]), filt.factoryKw)}</select>`}
      <select class="in${filt.sort ? " on" : ""}" aria-label="排序" onchange="A.setF('sort',this.value)">${opt([["", "按创建时间"], ["recent", "按最近更新"]], filt.sort)}</select>
      </div>
    </div></div></section>
  <section class="group">
    <div class="group-title">订单列表 · 共 ${list.length} 单 · ${qtySum(list)} 件${statFilterChip()}
      <span class="vtoggle right" role="group" aria-label="列表显示方式">${[["card", "卡片"], ["table", "表格"]].map(([v, t]) =>
        `<button type="button" class="${listView === v ? "on" : ""}" aria-pressed="${listView === v}" onclick="A.setListView('${v}')">${t}</button>`).join("")}</span></div>
    <div class="card olist${asTable ? " as-table" : ""}">${shown.map(o => {
      const latest = latestLog(o), names = [o.values.styleName, o.values.style].filter(Boolean).join(" ");
      return `<div class="ocard" onclick="go('detail','${o.id}')" role="button" tabindex="0" onkeydown="if(event.key==='Enter')go('detail','${o.id}')">
        <div class="thumb">${coverImgHtml(normalizePhotos(o.values.img)) || `<span class="thumb-ph" aria-label="暂无款式图">${ICONS.shirt}</span>`}</div>
        <div class="o-main">
          <div class="o-title">${orderSeasonTag(o)}${esc(o.values.styleNo || "")}</div>
          ${names ? `<div class="o-name">${esc(names)}</div>` : ""}
          <div class="o-meta"><span>业务员 ${esc(uname(o.values.sales)) || "—"}</span><span>下厂员 ${esc(uname(o.values.follower)) || "未指定"}</span>
            <span class="num">数量 ${qtyText(o)}</span><span>交期 ${esc(fmtDate(o.values.deadline)) || "-"}</span></div>
          <div class="o-status">${progressHtml(o)}</div>
          ${isRecent(latest)
            ? `<div class="o-latest">最新：${esc(latest.fieldLabel)}${latest.text ? " · " + esc(latest.text) : ""} <span class="num">(${fmtT(latest.t)})</span></div>` : ""}
        </div><span class="chev">›</span></div>`;
    }).join("") || `<div class="empty">${state.orders.length ? "没有符合条件的订单" : canCreateOrder() ? "还没有订单，点右上角 ＋ 新建" : "还没有订单"}</div>`}</div>
    ${asTable ? ordersTableHtml(shown) : ""}
    ${list.length > shown.length ? `<div class="list-more"><button type="button" class="btn ghost" onclick="A.showMore()">显示更多（还有 ${list.length - shown.length} 单）</button></div>` : ""}
  </section>`;
}

Object.assign(A, {
  setF(k, v) {
    filt[k] = v; listLimit = LIST_PAGE;
    if (k === "season") try { localStorage.setItem("daka_season", v); } catch (e) { }
    render();
  },
  // 手机：点标题弹出季节列表
  openSeasonSheet() {
    const cur = curSeason(), n = {};
    state.orders.forEach(o => { n[o.season] = (n[o.season] || 0) + 1; });
    const item = (s, label) => `<button type="button" class="ss-item${s === cur ? " on" : ""}" onclick="A.modalCancel();A.pickSeason(decodeURIComponent('${encodeURIComponent(s).replace(/'/g, "%27")}'))">
      <span>${esc(label)}</span><span class="ss-cnt">${n[s] ? n[s] + " 单" : ""}</span>${s === cur ? `<span class="ss-ok">✓</span>` : ""}</button>`;
    modal({ title: "切换季节", cancelOnly: true, html: `<div class="ss-list">${
      seasonOptions("").slice().reverse().map(s => item(s, s)).join("")}</div>` });
  },
  // 新建季节(同 ERP 新建订单 = 开一本新账)：名字里有空格的(如「FW2728 EXTRA」)自动归到空格前那一季下面
  newSeason() {
    askText({ title: "新建季节", placeholder: "例：SS2029，追加单写 FW2728 EXTRA" }, async name => {
      try { await api("POST", "/seasons", { name }); await refresh(); A.pickSeason(name); toast("季节已建好：" + name); }
      catch (e) { toast((e && e.error) || "新建失败"); }
    });
  },
  // 空季节(没有订单)管理员可以删，删错名字用
  delSeasonSb(encName) {
    const name = decodeURIComponent(encName);
    confirmDanger(`删除季节「${name}」？`, "这一季还没有订单，删了就从列表里去掉。", () => run(async () => {
      await api("DELETE", "/seasons/" + encName);
      if (filt.season === name) { filt.season = null; try { localStorage.removeItem("daka_season"); } catch (e) { } }
    }, "季节已删除"));
  },
  // 侧边栏点季节：进这一季的订单
  pickSeason(s) { if (route.v === "orders") { A.setF("season", s); window.scrollTo(0, 0); } else { filt.season = s; try { localStorage.setItem("daka_season", s); } catch (e) { } listLimit = LIST_PAGE; go("orders"); } },
  // 不在订单页时先跳回订单页
  setStatFilter(kind) {
    const already = kind === "recent" ? filt.recent : filt.ship === kind;
    if (kind === "all" || already) { filt.ship = ""; filt.recent = false; }
    else if (kind === "recent") { filt.ship = ""; filt.recent = true; }
    else { filt.ship = kind; filt.recent = false; }
    listLimit = LIST_PAGE;
    if (route.v !== "orders") go("orders"); else { render(); window.scrollTo(0, 0); }
  },
  // 桌面顶部搜索与列表共用 filt.kw
  setDeskKw(v) { filt.kw = v; rerenderKeepFocus("dh-kw", () => { if (route.v !== "orders") go("orders"); else render(); }); },

  setFKw(v) { filt.kw = v; rerenderKeepFocus("flt-kw"); },
  showMore() { listLimit += LIST_PAGE; render(); },
  setListView(v) {
    listView = v;
    try { localStorage.setItem("daka_list_view", v); } catch (e) { }
    render();
  },
});
