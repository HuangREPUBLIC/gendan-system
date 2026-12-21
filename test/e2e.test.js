const fs = require("fs");
const { JSDOM, VirtualConsole } = require("jsdom");
const { loadFrontend } = require("./frontend-loader");
// jsdom 未实现 window.scrollTo 等，属正常现象，静音掉避免干扰测试输出
const vc = new VirtualConsole();
vc.on("jsdomError", () => {});
const BASEU = process.env.BASE_URL || "http://localhost:3000";
const ROOT = require("path").join(__dirname, "..", "public");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const html = fs.readFileSync(ROOT + "/index.html", "utf8");
  const dom = new JSDOM(html, { runScripts: "dangerously", url: BASEU + "/", virtualConsole: vc });
  const { window } = dom, doc = window.document;
  // 注入浏览器 API
  window.fetch = (u, o) => fetch(new URL(u, BASEU + "/").toString(), o);
  window.FormData = FormData; window.Blob = Blob; window.URL.createObjectURL = () => "blob:x";
  window.URL.revokeObjectURL = () => {};
  loadFrontend(window);
  await sleep(300);
  const app = () => doc.getElementById("app").innerHTML;
  const A = window.A;

  ok(app().includes("跟单系统") && app().includes("lg-phone") && app().includes("lg-pass"), "未登录显示登录页");

  // 错误密码
  doc.getElementById("lg-phone").value = "13800000000";
  doc.getElementById("lg-pass").value = "wrong";
  await A.login(); A.dismissWelcome(); await sleep(250);
  ok(!app().includes("订单列表"), "错误密码不能登录");

  // 管理员登录
  doc.getElementById("lg-pass").value = "123456";
  await A.login(); A.dismissWelcome(); await sleep(400);
  ok(app().includes("订单列表") && app().includes('data-tab="admin"'), "管理员登录成功（含管理 Tab）");
  ok(app().includes("SS27-T012") && app().includes("女装印花短袖T恤"), "订单列表来自服务端");
  ok(window.localStorage.getItem("daka_token"), "token 已保存");

  // 详情页 + 打卡
  const st = () => window.eval("state");
  const o1 = st().orders.find(o => o.values.styleNo === "SS27-T012");
  window.go("detail", o1.id); await sleep(200);
  ok(app().includes("一、订单明细") && app().includes("二、生产明细") && app().includes("三、验货问题") && app().includes("四、跟单小结"), "详情页四大板块");
  doc.getElementById("txt-cutting").value = "E2E 打卡测试";
  await A.addLog(o1.id, "cutting"); await sleep(400);
  ok(app().includes("E2E 打卡测试"), "打卡后页面显示新记录");
  // 服务端确认已持久化
  const r = await fetch(BASEU + "/api/orders/" + o1.id, { headers: { Authorization: "Bearer " + st().token } });
  const srv = await r.json();
  ok(srv.logs.cutting.some(e => e.text === "E2E 打卡测试" && e.byName === "老板"), "打卡已存到服务端(带姓名)");

  // 跟单问题
  doc.getElementById("txt-follow").value = "E2E 跟单问题";
  await A.addFollow(o1.id); await sleep(400);
  ok(app().includes("E2E 跟单问题"), "跟单问题添加成功");

  // 管理后台：职位下拉
  window.go("admin"); await sleep(250);
  ok(app().includes("员工账号") && app().includes("新增员工"), "管理后台默认进「人员」分组");
  ok(!app().includes("权限模板"), "管理后台分组后，其它组的内容不会挤在同一屏");
  ok(app().includes('data-view="admin"'), "当前页面是管理后台");
  const selCount = (app().match(/A\.changeRole\(/g) || []).length;
  const admins = st().users.filter(u => u.role === "admin").length;
  ok(selCount === st().users.length - admins, "每个非管理员都有职位下拉，管理员没有");
  ok(!app().includes(`A.changeRole('${st().me.id}'`), "自己(管理员)没有职位下拉");
  const wang = st().users.find(u => u.name === "王建国");
  await A.changeRole(wang.id, "sales"); await sleep(400);
  ok(st().users.find(u => u.id === wang.id).role === "sales", "下拉改职位：下厂员→业务员");
  await A.changeRole(wang.id, "follower"); await sleep(400);
  ok(st().users.find(u => u.id === wang.id).role === "follower", "改回下厂员");

  // 删除员工二次确认
  doc.getElementById("nu-name").value = "E2E临时";
  doc.getElementById("nu-phone").value = "13900007777";
  await A.addUser(); await sleep(400);
  const tmp = st().users.find(u => u.phone === "13900007777");
  ok(!!tmp, "创建员工成功");
  A.deleteUser(tmp.id); await sleep(100);
  ok(doc.getElementById("mask").classList.contains("show"), "删除弹出二次确认");
  A.modalCancel(); await sleep(200);
  ok(st().users.some(u => u.id === tmp.id), "取消则未删除");
  A.deleteUser(tmp.id); await sleep(100);
  await A.modalOk(); await sleep(500);
  ok(!st().users.some(u => u.id === tmp.id), "确认后员工已删除");

  // 离职员工：老订单显示原名，编辑保存也不会把他从订单上清掉
  const quit = await window.api("POST", "/users", { name: "离职小张", phone: "13900006666", role: "sales" });
  const qo = await window.api("POST", "/orders", { season: "SS2027", values: { styleNo: "E2E-QUIT", sales: quit.id } });
  await window.api("DELETE", "/users/" + quit.id); await window.refresh();
  window.go("orders"); await sleep(200);
  ok(app().includes("业务员 离职小张"), "订单列表里离职员工仍显示原名");
  const salesFilterOpts = () => [...doc.querySelectorAll('select[aria-label="按业务员筛选"] option')].map(o => o.value + ":" + o.textContent);
  ok(salesFilterOpts().includes(quit.id + ":离职小张（已离职）"), "业务员筛选里列出还挂着订单的离职员工");
  A.setF("sales", quit.id); await sleep(150);
  ok(app().includes("E2E-QUIT") && app().includes("共 1 单"), "选他就筛出他名下的订单");
  A.setF("sales", ""); await sleep(150);
  window.go("detail", qo.id); await sleep(200);
  ok(app().includes("离职小张") && !app().includes(quit.id), "详情页显示离职员工原名，不是一串乱码");
  A.toggleBasic(); await sleep(150);
  const salesSel = doc.getElementById("nf-sales");
  ok(salesSel.value === quit.id && salesSel.selectedOptions[0].textContent === "离职小张（已离职）", "编辑时业务员下拉仍选着他，并标明已离职");
  await A.saveBasic(qo.id); await sleep(400);
  ok(st().orders.find(o => o.id === qo.id).values.sales === quit.id, "保存修改不会把离职员工从订单上清掉");
  await window.api("DELETE", "/orders/" + qo.id); await window.refresh();
  window.go("orders"); await sleep(200);
  ok(salesFilterOpts().length > 1 && !salesFilterOpts().some(x => x.startsWith(quit.id)), "离职员工名下没有订单了，筛选里就不再列出");

  // 看订单范围可以按人单独设置
  window.go("admin"); A.setAdminTab("people"); await sleep(200);
  const chenU = st().users.find(u => u.name === "陈晓芳");
  const scopeSels = (app().match(/A\.setUserScope\(/g) || []).length;
  ok(app().includes(`A.setUserScope('${chenU.id}'`) && scopeSels === (app().match(/A\.changeRole\(/g) || []).length, "人员列表里每个员工都有看订单范围下拉");
  ok(app().includes("跟随职位（只看自己）"), "默认是跟随职位，并写明职位当前的范围");
  await A.setUserScope(chenU.id, "all"); await sleep(400);
  ok(st().users.find(u => u.id === chenU.id).scope === "all", "改了立即保存");
  await A.setUserScope(chenU.id, ""); await sleep(400);
  ok(st().users.find(u => u.id === chenU.id).scope === "", "改回跟随职位");
  // 只看指定工厂：选这一项弹出勾选工厂，保存后下拉里写明只看哪个工厂
  await A.setUserScope(chenU.id, "factory"); await sleep(150);
  const facBox = [...doc.querySelectorAll(".sf-pick")].find(b => b.value === "宏发制衣厂");
  ok(!!facBox, "选「只看指定工厂的订单」弹出工厂勾选框");
  facBox.checked = true;
  await A.modalOk(); await sleep(400);
  const chenNow = st().users.find(u => u.id === chenU.id);
  ok(chenNow.scope === "factory" && chenNow.scopeFactories.join() === "宏发制衣厂" && app().includes("只看工厂：宏发制衣厂"), "勾选保存后生效，下拉里写明只看哪个工厂");
  await A.setUserScope(chenU.id, ""); await sleep(400);

  // 新建订单：在某一季里新建不用选季节，直接建在这一季
  window.eval("filt.season = 'FW2026'"); window.go("new"); await sleep(200);
  ok(doc.getElementById("nf-season").type === "hidden" && doc.getElementById("nf-season").value === "FW2026", "在某一季里新建订单不用再选季节");
  // 没有当前季节(后台一个季节都没有)时才出季节下拉
  window.eval("filt.season = ''"); window.go("new"); await sleep(200);
  const seasonSel = doc.getElementById("nf-season");
  ok(seasonSel && seasonSel.tagName === "SELECT", "季节是下拉");
  const y = new Date().getFullYear();
  const opts = [...seasonSel.options].map(o => o.value);
  ok(opts.includes("SS" + y) && opts.includes("FW" + (y + 1)), "季节按当前年份自动生成");
  seasonSel.value = "SS" + (y + 1);
  doc.getElementById("nf-styleNo").value = "E2E-001";
  doc.getElementById("nf-styleName").value = "E2E新款";
  await A.createOrder(); await sleep(500);
  ok(st().orders.some(o => o.values.styleNo === "E2E-001"), "新建订单成功");

  // 批量导入：识别→可编辑→确认
  window.go("new"); await sleep(200);
  doc.getElementById("imp-text").value = "季节,货号,款式名,数量,业务员,下厂员\nSS2027,E2E-IMP1,导入甲,500,陈晓芳,王建国\nSS2027,E2E-IMP2,导入乙,800,查无此人,刘敏";
  const beforeN = st().orders.length;
  A.importText(); await sleep(250);
  ok(st().orders.length === beforeN, "识别后未直接入库");
  ok(doc.getElementById("imp0-styleNo").value === "E2E-IMP1", "识别结果填入可编辑输入框");
  ok(doc.getElementById("imp1-sales").value === "", "查不到的业务员留空待选");
  doc.getElementById("imp0-styleName").value = "导入甲改名";
  A.removeImportRow(1); await sleep(200);
  ok(doc.getElementById("imp0-styleName").value === "导入甲改名", "移除一单后其它修改保留");
  await A.confirmImport(); await sleep(600);
  ok(st().orders.some(o => o.values.styleName === "导入甲改名"), "导入时用户的修改被保存");
  ok(!st().orders.some(o => o.values.styleNo === "E2E-IMP2"), "被移除的单未导入");

  // 批量导入：粘贴文字时列顺序打乱了也要能按表头名字对齐，不能按位置瞎猜；发货日期也要能正确导入(不丢失)
  window.go("new"); await sleep(200);
  doc.getElementById("imp-text").value = "数量,季节,款式名,货号,发货日期,订单交期\n500,SS2027,乱序测试款,E2E-ORDER,2026-09-10,2026-08-20";
  A.importText(); await sleep(250);
  ok(doc.getElementById("imp0-styleNo").value === "E2E-ORDER", "列顺序打乱后，货号依然按表头名字对上了正确的值");
  ok(doc.getElementById("imp0-qty").value === "500", "数量也对上了(不是被货号那一列的值覆盖)");
  ok(doc.getElementById("imp0-shipDate") && doc.getElementById("imp0-shipDate").value === '["2026-09-10"]', "发货日期能正确导入，不再丢失");
  ok(doc.getElementById("imp0-deadline") && doc.getElementById("imp0-deadline").value === "2026-08-20", "订单交期也正确导入，跟发货日期没混淆");
  await A.confirmImport(); await sleep(500);
  const orderX = st().orders.find(o => o.values.styleNo === "E2E-ORDER");
  ok(!!orderX && orderX.values.shipDate.join() === "2026-09-10" && orderX.values.deadline === "2026-08-20", "确认导入后发货日期/订单交期都正确保存");


  // 权限：下厂员视角
  const adminToken = st().token;
  A.forceLogout(); await sleep(150);
  doc.getElementById("lg-phone").value = "13877778888"; // 刘敏
  doc.getElementById("lg-pass").value = "123456";
  await A.login(); A.dismissWelcome(); await sleep(400);
  ok(!app().includes('data-tab="admin"'), "下厂员看不到管理 Tab");
  ok(app().includes("go('new')"), "任意登录用户都能看到新建订单入口");
  window.go("detail", o1.id); await sleep(250); // o1 归王建国，跟刘敏(o2 下厂员)无关
  ok(!app().includes("txt-cutting"), "谁负责的内容谁有权限：跟本单无关的下厂员看不到打卡框");
  // 管理员单独给她设成看全部：按钮跟着个人范围走(服务端同规则)
  const patchLiu = body => fetch(BASEU + "/api/users/" + st().me.id, { method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + adminToken }, body: JSON.stringify(body) });
  await patchLiu({ scope: "all" }); await window.refresh(); window.render(); await sleep(150);
  ok(app().includes("txt-cutting"), "单独设成看全部后，别人的单上也出现职位允许的打卡框");
  await patchLiu({ scope: "" }); await window.refresh(); window.render(); await sleep(150);
  ok(!app().includes("txt-cutting"), "改回跟随职位后打卡框又没了");
  await patchLiu({ scope: "factory", factories: ["宏发制衣厂"] }); await window.refresh(); window.render(); await sleep(150);
  ok(app().includes("txt-cutting"), "只看宏发制衣厂：宏发的单上也出现职位允许的打卡框");
  window.go("orders"); await sleep(200);
  const facSel = doc.querySelector('select[aria-label="按工厂筛选"]');
  ok(facSel.disabled && facSel.options.length === 1 && facSel.options[0].textContent.includes("宏发制衣厂"),
    "只看指定工厂的人：首页工厂筛选锁成他的工厂，不列别的工厂");
  await patchLiu({ scope: "" }); await window.refresh(); window.render(); await sleep(150);
  // 只读职位(主管模板、权限全关)：能看订单，但页面上没有任何改动入口
  const asAdmin = (m, p, b) => fetch(BASEU + "/api" + p, { method: m,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + adminToken }, body: b ? JSON.stringify(b) : undefined }).then(r => r.json());
  const roRoleK = (await asAdmin("POST", "/roles", { label: "E2E只读", template: "supervisor" })).find(r => r.label === "E2E只读").k;
  await asAdmin("PATCH", `/roles/${roRoleK}/perms`, { perms: { editOrder: false, editProd: false, logOrder: false, logProd: false, createOrder: false, inspect: false } });
  await patchLiu({ role: roRoleK }); await window.refresh(); window.go("detail", o1.id); await sleep(250);
  ok(app().includes("一、订单明细") && !/A\.(editLog|delLog|editFollow|delFollow|quickSet|toggleBasic|toggleFollower|addLog)\(|toggleAdd\('follow'\)|go\('new'\)/.test(app()),
    "只读职位：能看订单，但没有改/删、打卡、跟单小结、新建订单这些入口");
  await patchLiu({ role: "follower" }); await asAdmin("DELETE", "/roles/" + roRoleK);

  // ---- 只存「二、生产明细」不能清掉款式图；改单只换这一单；回到前台自动刷新；打开时没网不退出登录 ----
  A.forceLogout(); await sleep(150);
  doc.getElementById("lg-phone").value = "13800000000";
  doc.getElementById("lg-pass").value = "123456";
  await A.login(); A.dismissWelcome(); await sleep(400);
  const imgO = await window.api("POST", "/orders", { season: "SS2027", values: { styleNo: "E2E-IMG" } });
  await window.api("PATCH", "/orders/" + imgO.id, { values: { img: ["/uploads/x.jpg"] } });
  await window.refresh(); window.go("detail", imgO.id); await sleep(200);
  A.toggleFollower(); await sleep(150);
  await A.saveBasic(imgO.id); await sleep(400);
  ok(JSON.stringify((await window.api("GET", "/orders/" + imgO.id)).values.img) === '["/uploads/x.jpg"]', "只保存「二、生产明细」不会把款式图清掉");
  let boots = 0; const realFetch = window.fetch;
  window.fetch = (u, o) => { if (String(u).includes("/bootstrap")) boots++; return realFetch(u, o); };
  doc.querySelector(".insp-p").value = "E2E 验货问题";
  await A.saveInsp(imgO.id); await sleep(300);
  ok(boots === 0 && app().includes("E2E 验货问题") && st().orders.find(o => o.id === imgO.id).inspections.length === 1,
    "提交验货后直接显示新记录，不用把全部订单重新下载一遍");
  Object.defineProperty(doc, "hidden", { value: false, configurable: true });
  await fetch(BASEU + "/api/orders/" + imgO.id, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + st().token },
    body: JSON.stringify({ values: { styleName: "别处刚改的款名" } }) });
  window.eval("lastRefreshAt = 0"); A.toggleAdd("follow");
  doc.dispatchEvent(new window.Event("visibilitychange"));
  ok(boots === 0, "填写框开着时回到前台不自动刷新，免得冲掉没提交的内容");
  A.toggleAdd("follow");
  doc.dispatchEvent(new window.Event("visibilitychange")); await sleep(400);
  ok(boots === 1 && app().includes("别处刚改的款名"), "回到前台、离上次刷新超过 1 分钟就自动刷新");
  window.fetch = realFetch;
  // 自动刷新还在下载时打开了编辑、或提交了新内容：下载回来的旧数据都不能盖上去
  const slowBoot = ms => { window.fetch = (u, o) => String(u).includes("/bootstrap")
    ? realFetch(u, o).then(async r => { await sleep(ms); return r; }) : realFetch(u, o); };
  await fetch(BASEU + "/api/orders/" + imgO.id, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + st().token },
    body: JSON.stringify({ values: { qty: "9999" } }) });
  slowBoot(300); window.eval("lastRefreshAt = 0");
  doc.dispatchEvent(new window.Event("visibilitychange"));
  A.toggleBasic(); doc.getElementById("nf-desc").value = "只改了描述"; await sleep(700);
  await A.saveBasic(imgO.id); await sleep(300);
  const afterEdit = await window.api("GET", "/orders/" + imgO.id);
  ok(afterEdit.values.qty === "9999" && afterEdit.values.desc === "只改了描述",
    "刷新途中打开编辑并填了字：下载回来不换数据也不重画，填的字还在，保存时也不会把别人刚改的数量盖回去");
  slowBoot(500); window.eval("lastRefreshAt = 0");
  doc.dispatchEvent(new window.Event("visibilitychange")); await sleep(50);
  A.toggleAdd("follow"); doc.getElementById("txt-follow").value = "刷新途中提交的小结";
  await A.addFollow(imgO.id); await sleep(800);
  ok(app().includes("刷新途中提交的小结") && st().orders.find(o => o.id === imgO.id).followIssues.some(e => e.text === "刷新途中提交的小结"),
    "刷新途中提交了新内容：下载回来的旧数据不会把它冲掉");
  window.fetch = realFetch;
  // 未读数变了也不在填写时整页重画，写了一半的打卡不会被冲掉
  A.toggleAdd("follow"); doc.getElementById("txt-follow").value = "写了一半";
  window.eval("state.unread.total = -1; state.notifs.unread = -1");
  await A.refreshUnread(); await A.refreshNotifUnread();
  ok((doc.getElementById("txt-follow") || {}).value === "写了一半" && doc.getElementById("add-follow").classList.contains("show"),
    "未读数变了也不在填写时重画，写了一半的内容还在");
  A.toggleAdd("follow");
  await window.api("DELETE", "/orders/" + imgO.id);
  // 聊天图片 url 里带引号也拼不出新属性(onerror 一打开聊天就会执行)
  const evilUrl = "/uploads/x.png' onerror='alert(1)", attBox = doc.createElement("div");
  attBox.innerHTML = window.attachmentHtml({ isImage: true, url: evilUrl, name: "x" });
  ok(!attBox.firstElementChild.hasAttribute("onerror") && JSON.parse(attBox.firstElementChild.getAttribute("data-gallery"))[0] === evilUrl,
    "聊天图片的 url 带引号也拼不出 onerror 等属性");
  // 再打开 App 时网络不通：token 留着，先显示上次缓存的数据
  const w3 = new JSDOM(html, { runScripts: "dangerously", url: BASEU + "/", virtualConsole: vc }).window;
  w3.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  w3.localStorage.setItem("daka_token", st().token);
  w3.localStorage.setItem("daka_cache_v1", window.localStorage.getItem("daka_cache_v1"));
  loadFrontend(w3); await sleep(1800);
  ok(w3.localStorage.getItem("daka_token") === st().token && w3.document.getElementById("app").innerHTML.includes("SS27-T012")
    && w3.document.getElementById("msg").textContent === "网络不通，先显示上次的数据", "打开时网络不通不会退出登录，先显示上次的数据");
  w3.close();

  console.log(`\n结果：PASS ${pass}, FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR", e); process.exit(1); });
