/** 前端新功能的端到端测试：聊天、职位、忘记密码弹窗、季节筛选、我的账号打卡记录 */
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");
const { loadFrontend } = require("./frontend-loader");
const BASEU = process.env.BASE_URL || "http://localhost:3000";
const ROOT = path.join(__dirname, "..", "public");
const vc = new VirtualConsole(); vc.on("jsdomError", () => {});
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function apiAs(phone, method, p, body) {
  const lg = await fetch(BASEU + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, password: "123456" }) });
  const { token } = await lg.json();
  const r = await fetch(BASEU + "/api" + p, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => null) };
}

(async () => {
  const html = fs.readFileSync(ROOT + "/index.html", "utf8");
  const dom = new JSDOM(html, { runScripts: "dangerously", url: BASEU + "/", virtualConsole: vc });
  const { window } = dom, doc = window.document;
  window.fetch = (u, o) => fetch(new URL(u, BASEU + "/").toString(), o);
  window.FormData = FormData; window.Blob = Blob;
  window.URL.createObjectURL = () => "blob:x"; window.URL.revokeObjectURL = () => {};
  loadFrontend(window);
  await sleep(300);
  const app = () => doc.getElementById("app").innerHTML;
  const mask = () => doc.getElementById("mask");
  const A = window.A, st = () => window.eval("state");

  // ---- 登录页已移除"忘记密码"自助改密（改为管理员重置 / 登录后自改）----
  ok(!app().includes("忘记密码"), "登录页不再有忘记密码入口");
  ok(typeof A.openForgotPw === "undefined", "自助改密函数已移除");

  // ---- 登录 ----
  doc.getElementById("lg-phone").value = "13800000000";
  doc.getElementById("lg-pass").value = "123456";
  await A.login(); await sleep(50);
  ok(app().includes("天津锦利国际贸易有限公司") && app().includes("跟单系统"), "登录后先显示欢迎界面(公司名+跟单系统)");
  A.dismissWelcome(); await sleep(500);
  ok(app().includes("订单列表"), "管理员登录");
  ok(doc.querySelector(".home-brand .co").textContent === "天津锦利国际贸易有限公司"
    && doc.querySelector(".home-brand .app").textContent === "跟单系统", "订单首页顶部带公司名称+跟单系统抬头(不含logo)");
  ok(!doc.querySelector(".home-brand svg") && !doc.querySelector(".home-brand img"), "首页抬头不含logo图标");

  // ---- 导航：聊天取代我的打卡 ----
  ok(app().includes('data-tab="chat"') && !app().includes('data-tab="mine"'), "Tab 栏有「聊天」，没有「我的打卡」");
  ok(app().includes('class="tabbar"'), "底部 Tab 栏存在");
  ok(app().includes('class="navbar"'), "顶部标题栏存在");

  // ---- 季节筛选用自动生成选项 ----
  const y = new Date().getFullYear();
  const opts = [...doc.querySelectorAll(".ds-seasons > .ds-srow > .ds-kid")].map(b => b.firstChild.textContent);
  ok(opts.includes("SS" + (y + 1)) && opts.includes("FW" + (y + 1)) && !doc.querySelector(".filters .f-season"), "季节在侧边栏切换、含未来季节；筛选里不再有季节下拉");
  A.openSeasonSheet();
  ok(doc.querySelectorAll(".ss-list .ss-item").length === opts.length && !!doc.querySelector(".season-switch"), "手机标题是季节按钮，点开列出全部季节");
  A.modalCancel();

  // ---- 独立的工厂搜索框：跟季节筛选一样是从已有工厂列表里选，不是手打 ----
  const factorySel = [...doc.querySelectorAll(".filters select")].find(s =>
    [...s.options].some(o => o.value === "宏发制衣厂"));
  ok(!!factorySel, "工厂搜索是下拉选择框(选项来自已定义的工厂列表)，不是文本输入框");
  A.setF("factoryKw", "宏发制衣厂"); await sleep(400);
  ok(app().includes("SS27-T012") && !app().includes("裙"), "按工厂筛选到对应订单，其它订单被过滤掉");
  A.setF("factoryKw", ""); await sleep(400);
  A.setFKw("宏发"); await sleep(400);
  ok(!app().includes("SS27-T012"), "货号/款式名搜索框不再匹配工厂名");
  A.setFKw(""); await sleep(400);

  // ---- 中文输入法：拼音还没选字时不能重画(重画会换掉输入框，拼到一半被打断，中文就打不进去) ----
  const kwBox = doc.getElementById("flt-kw");
  kwBox.focus();
  kwBox.dispatchEvent(new window.Event("compositionstart", { bubbles: true }));
  kwBox.value = "li"; kwBox.dispatchEvent(new window.Event("input", { bubbles: true }));
  await sleep(700);
  ok(doc.getElementById("flt-kw") === kwBox, "拼音还没选字时搜索框不会被重画(拼字不被打断)");
  kwBox.value = "李"; kwBox.dispatchEvent(new window.Event("input", { bubbles: true }));
  kwBox.dispatchEvent(new window.Event("compositionend", { bubbles: true }));
  await sleep(700);
  ok(window.eval("filt.kw") === "李" && doc.getElementById("flt-kw").value === "李" && doc.activeElement.id === "flt-kw",
    "选完字后按中文搜索，光标还留在搜索框里");
  A.setFKw(""); await sleep(400);

  // ---- 我的账号：职位 + 打卡记录 + 消息通知入口 ----
  window.go("account"); await sleep(500);
  ok(!app().includes("角色"), "全站不再出现「角色」字样");
  ok(app().includes(st().me.roleLabel), "我的账号显示职位名称");
  ok(app().includes("退出登录"), "我的页面有退出登录入口");
  ok(app().includes("我的打卡记录"), "打卡记录移到我的账号");
  ok(!app().includes("意见反馈"), "「我的」页已移除意见反馈入口");
  ok(typeof A.submitFeedback === "undefined", "提交反馈的前端函数已移除");
  ok(app().includes("消息通知") && app().includes("go('notifs')"), "「我的」页有消息通知入口");

  // ---- 桌面端骨架：侧边栏 + 顶部条 + 铃铛(窄屏由 CSS 隐藏，DOM 里始终在) ----
  ok(!!doc.querySelector(".dsidebar") && !!doc.querySelector(".dheader"), "宽屏用的侧边栏和顶部条已渲染");
  ok(!!doc.querySelector('.ds-item[data-nav="orders"]') && !!doc.querySelector('.ds-item[data-nav="admin"]'),
    "侧边栏含订单列表/管理后台入口(管理员)");
  ok(!!doc.querySelector(".dh-icon") && (window.eval("route.v") !== "orders" || !!doc.querySelector(".navbar #dh-kw")), "顶部条有通知铃铛，搜索框在「订单」标题旁边");
  ok(app().includes('class="tabbar"') && app().includes('class="navbar"'), "手机端的底部 Tab 栏和标题栏依然保留(靠媒体查询切换)");

  // ---- 消息通知：别人改动订单后本人收到，点开跳订单并标记已读 ----
  const notiOrder = st().orders.find(o => o.values.styleNo === "SS27-T012");
  await apiAs("13855556666", "POST", `/orders/${notiOrder.id}/logs`, { key: "cutting", text: "通知UI测试打卡" });
  await A.refreshNotifUnread(); await sleep(300);
  ok(st().notifs.unread >= 1, "同事改动订单后，管理员收到未读通知");
  window.go("notifs"); await sleep(500);
  ok(app().includes("王建国") && app().includes("裁剪进度"), "通知列表显示「谁在哪张单改了什么」");
  ok(!!doc.querySelector(".notif.un"), "未读通知带未读标记");
  const firstNoti = st().notifs.list.find(n => !n.read);
  await A.openNotif(firstNoti.id, firstNoti.orderId); await sleep(500);
  ok(window.eval("route.v") === "detail" && window.eval("route.id") === firstNoti.orderId, "点通知跳转到对应订单详情");
  await A.refreshNotifUnread(); await sleep(300);
  ok(st().notifs.list.find(n => n.id === firstNoti.id).read === true, "点过的通知已标记为已读");
  await A.markAllNotifsRead(); await sleep(300);
  ok(st().notifs.unread === 0, "「全部已读」把未读数清零");

  // ---- 管理后台：分组导航 + 职位/权限 ----
  window.go("admin"); await sleep(400);
  ok(app().includes("<th>职位</th>") && !app().includes("<th>角色</th>"), "员工表表头是「职位」");
  ok(["人员", "权限", "表单配置", "数据"].every(t => app().includes(`>${t}</button>`)), "管理页有四个分组导航");
  A.setAdminTab("perms"); await sleep(200);
  ok(app().includes("权限模板") && app().includes("权限配置"), "切到「权限」分组能看到职位与权限配置");
  // 权限开关：改字段和打卡是两个独立开关，这是能配出"能打卡但不能改字段"的关键
  ok(app().includes("在「二、生产明细」打卡") && app().includes("改「二、生产明细」"),
    "打卡权限和编辑权限是分开的两个开关");
  const salesRole = st().roles.find(r => r.template === "sales");
  await A.setRolePerm(salesRole.k, "logProd", true); await sleep(500);
  const savedRole = st().roles.find(r => r.k === salesRole.k);
  ok(savedRole.perms && savedRole.perms.logProd === true, "打开「在生产明细打卡」后配置已保存");
  ok(savedRole.perms.editProd === false, "只开打卡权，改字段权保持原样没被顺带打开");
  A.setAdminTab("perms"); await sleep(200);
  ok(app().includes("已自定义"), "改过权限的职位标出「已自定义」");
  await A.setRolePerm(salesRole.k, "logProd", false); await sleep(400);
  A.setAdminTab("perms"); await sleep(200);
  doc.getElementById("nr-label").value = "跟单主管";
  doc.getElementById("nr-template").value = "sales";
  await A.addRole(); await sleep(600);
  ok(st().roles.some(r => r.label === "跟单主管"), "新增自定义职位");
  // 员工职位下拉在「人员」分组里
  A.setAdminTab("people"); await sleep(200);
  const chen = st().users.find(u => u.name === "陈晓芳");
  const sel = [...doc.querySelectorAll("select")].find(s => s.outerHTML.includes(chen.id));
  ok(sel && [...sel.options].some(o => o.textContent === "跟单主管"), "自定义职位出现在员工职位下拉里");
  ok(app().includes("查看打卡"), "管理员可查看员工打卡");

  // ---- 管理后台：季节（新增/删除，且新建订单里能选到） ----
  A.setAdminTab("form"); await sleep(200);
  ok(app().includes("季节") && app().includes("自定义字段"), "「表单配置」分组里有季节和自定义字段");
  doc.getElementById("ns-name").value = "SS2099UI";
  await A.addSeason(); await sleep(500);
  ok(st().seasons.includes("SS2099UI"), "通过界面新增季节");
  window.eval("filt.season = ''"); window.go("new"); await sleep(300);
  const newSeasonSel = doc.getElementById("nf-season");
  ok(newSeasonSel && [...newSeasonSel.options].some(o => o.value === "SS2099UI"), "新增的季节出现在新建订单的季节下拉里");
  window.go("admin"); await sleep(400);
  A.delSeason(encodeURIComponent("SS2099UI")); await sleep(150);
  await A.modalOk(); await sleep(500);
  ok(!st().seasons.includes("SS2099UI"), "通过界面删除季节");

  // ---- 管理后台：数据导出独立成一个分组（原来埋在长滚动底部）；意见反馈已整个下线 ----
  A.setAdminTab("data"); await sleep(200);
  ok(app().includes("数据导出"), "「数据」分组里是数据导出");
  ok(!!doc.getElementById("exp-season"), "数据导出带季节筛选下拉");
  await sleep(300);
  ok(!app().includes("意见反馈") && !app().includes("标记已处理"), "管理后台已移除意见反馈区块");

  // ---- 打卡记录按订单分组显示（王建国在两个不同订单上都有打卡） ----
  const wang = st().users.find(u => u.name === "王建国");
  const wangOrders = st().orders.filter(o => o.values.follower === wang.id);
  ok(wangOrders.length >= 2, "测试前提：王建国在至少两个订单上有打卡记录");
  // 记录多了(超过预览条数)要能收起来，不然一个订单打卡多了整页会很长
  for (let i = 0; i < 8; i++) {
    await apiAs("13855556666", "POST", `/orders/${wangOrders[0].id}/logs`, { key: "cutting", text: "批量测试打卡" + i });
  }
  A.viewStaffLogs(wang.id); await sleep(600);
  const firstGroupIdx = app().indexOf(wangOrders[0].values.styleNo);
  const secondGroupIdx = app().indexOf(wangOrders[1].values.styleNo);
  ok(firstGroupIdx > -1 && secondGroupIdx > -1, "打卡记录按订单货号分组显示");
  ok(app().includes("共") && app().includes("条"), "每组显示该订单的打卡条数");
  ok(!app().includes("批量测试打卡0"), "记录多的订单默认只显示最近几条，最早的先被收起来");
  ok(/展开剩余 \d+ 条/.test(app()), "记录超过预览条数时显示「展开剩余」按钮");
  A.toggleLogGroup(wangOrders[0].id); await sleep(200);
  ok(app().includes("批量测试打卡0") && app().includes("批量测试打卡7"), "点击展开后能看到全部记录，包括最早的");
  ok(app().includes("收起"), "展开后按钮变成「收起」");
  A.toggleLogGroup(wangOrders[0].id); await sleep(200);
  ok(!app().includes("批量测试打卡0"), "再点一下收起，恢复只显示最近几条");

  // ---- 聊天 ----
  window.go("chat"); await sleep(600);
  ok(app().includes('data-view="chat"') && app().includes("chat-contacts"), "聊天页渲染");
  ok(!app().includes("group-title\">同事") && !app().includes('class="c-role"'), "聊天页不显示「同事」标题和联系人职位");
  ok(st().chat.contacts.length === st().users.length - 1, "联系人=其他同事");
  ok(!st().chat.contacts.some(c => c.id === st().me.id), "联系人不含自己");
  await A.openChat(chen.id); await sleep(500);
  ok(doc.getElementById("chat-text") && app().includes("chat-msgs"), "打开会话界面");
  const before = st().chat.messages.length;   // 同一台测试服务器上可能已有历史消息
  doc.getElementById("chat-text").value = "晓芳，这单交期要提前";
  await A.sendMsg(); await sleep(600);
  ok(app().includes("晓芳，这单交期要提前"), "发出的消息显示在对话里");
  const sent = st().chat.messages;
  ok(sent.length === before + 1 && sent[sent.length - 1].fromMe === true
    && sent[sent.length - 1].text === "晓芳，这单交期要提前", "消息标记为自己发出");

  // 聊天图片跟订单照片用同一个大图查看器，同样支持双指缩放；查看器不再显示文字提示(不管哪种图片)
  const chatImgHtml = window.eval(`attachmentHtml({isImage:true,url:"/uploads/x.jpg",name:"x.jpg"}, false)`);
  ok(chatImgHtml.includes('onclick="A.lightboxFromEl(this)"') && !chatImgHtml.includes("target=\"_blank\""),
    "聊天图片点开用大图查看器，不是新开标签页");
  window.eval(`A.lightboxFromEl({getAttribute:(n)=>({"data-gallery":'["/uploads/x.jpg"]',"data-i":"0"}[n])})`);
  await sleep(100);
  const lb = doc.getElementById("lightbox");
  ok(!!lb && !lb.innerHTML.includes("双指放大"), "大图查看器不再显示双指缩放的文字提示(聊天/订单图片都一样)");
  // 保存照片：电脑/安卓照常下载；苹果手机下载的进「文件」不进相册，改走系统分享(有「存储图像」)；微信等提示长按保存
  const clickSave = () => { const ev = new window.MouseEvent("click", { bubbles: true, cancelable: true });
    doc.querySelector("#lightbox .lb-save").dispatchEvent(ev); return ev.defaultPrevented; };
  ok(lb.querySelector(".lb-save").getAttribute("download") === "照片1.jpg" && !clickSave(), "电脑上点保存照常下载");
  A.closeLightbox(); await sleep(100);
  const nav = window.navigator, realFetch = window.fetch, setUA = ua => Object.defineProperty(nav, "userAgent", { value: ua, configurable: true });
  let shared = null;
  nav.canShare = () => true; nav.share = d => { shared = d; return Promise.resolve(); };
  window.fetch = u => String(u).startsWith("/uploads/") ? Promise.resolve({ ok: true, blob: async () => new window.Blob(["x"], { type: "image/jpeg" }) }) : realFetch(u);
  setUA("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1");
  window.eval(`A.lightboxFromEl({getAttribute:(n)=>({"data-gallery":'["/uploads/x.jpg"]',"data-i":"0"}[n])})`);
  await sleep(100);
  ok(clickSave() && shared && shared.files[0].type === "image/jpeg" && shared.files[0].name === "照片1.jpg",
    "苹果手机点保存弹系统分享(里面有「存储图像」，直接存进相册)");
  A.closeLightbox(); await sleep(100);
  setUA("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50");
  window.eval(`A.lightboxFromEl({getAttribute:(n)=>({"data-gallery":'["/uploads/x.jpg"]',"data-i":"0"}[n])})`);
  await sleep(100); shared = null;
  ok(clickSave() && !shared && doc.getElementById("msg").textContent.includes("长按图片"), "微信里点保存提示长按图片保存");
  A.closeLightbox(); await sleep(100);
  delete nav.userAgent; delete nav.canShare; delete nav.share; window.fetch = realFetch;

  // 对方回复后，会话轮询能收到
  await apiAs("13811112222", "POST", "/chat/with/" + st().me.id, { text: "收到，我马上联系工厂" });
  await A.loadConversation(); await sleep(300);
  const got = st().chat.messages;
  ok(got.length === before + 2 && got[got.length - 1].fromMe === false
    && got[got.length - 1].text === "收到，我马上联系工厂", "收到对方回复");
  ok(doc.getElementById("chat-msgs").innerHTML.includes("收到，我马上联系工厂"), "回复渲染到气泡区");

  // 未读红点：让第三人发消息给我
  await apiAs("13877778888", "POST", "/chat/with/" + st().me.id, { text: "老板，包装完成了" });
  await A.refreshUnread(); await sleep(300);
  ok(st().unread.total >= 1, "有未读消息计数");
  window.go("chat"); await sleep(500);
  ok(app().includes("badge") || st().unread.total >= 1, "未读显示红点");

  // ---- 日期中文化 / 中文文件选择 / 登录页图标 ----
  window.go("orders"); await sleep(400);
  const listTxt = app();
  ok(/\d{4}年\d{1,2}月\d{1,2}日/.test(listTxt), "订单列表交期是中文年月日");
  ok(!/\d{4}-\d{2}-\d{2}/.test(listTxt), "列表不再出现 2026-08-15 格式");
  // 订单列表的"最新：..."提示，超过7天要自动消失
  ok(listTxt.includes("最新："), "7天内有最新动态时正常显示「最新：」");
  window.eval(`
    state.orders.forEach(o => {
      Object.values(o.logs || {}).forEach(list => (list||[]).forEach(e => e.t = Date.now() - 8*24*60*60*1000));
      (o.subs || []).forEach(s => (s.log||[]).forEach(e => e.t = Date.now() - 8*24*60*60*1000));
      (o.mainLog || []).forEach(e => e.t = Date.now() - 8*24*60*60*1000);
    });
  `);
  window.go("orders"); await sleep(200);
  ok(!app().includes("最新："), "所有最新动态都超过7天后，「最新：」这行自动消失");

  const anyOrder = st().orders[0];
  window.go("detail", anyOrder.id); await sleep(500);
  ok(/\d{1,2}月\d{1,2}日 \d{2}:\d{2}/.test(app()), "打卡时间是中文月日");

  window.go("new"); await sleep(500);
  const d = new Date(), pad = n => String(n).padStart(2, "0");
  const todayCn = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  const todayIso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  ok(doc.getElementById("nf-deadline--label").textContent === todayCn, "新建订单日期默认当天且显示中文");
  ok(doc.getElementById("nf-deadline").value === todayIso, "底层日期值就是本地当天（不受 UTC 时差影响）");
  ok(doc.getElementById("nf-shipDate--add--label").textContent === "选择日期" && doc.getElementById("nf-shipDate").value === "[]", "发货日期新建时保持空白(填了会被当成已发货锁死订单)");
  ok(!!doc.getElementById("pe-img") && app().includes("拍照") && app().includes("相册"), "款式图是多图相册选择器，且拍照/相册是两个独立入口(不受 multiple 属性影响拍照选项)");
  ok(doc.querySelector("#imp-file--name") && doc.querySelector("#imp-file--name").textContent.includes("选择 Excel"), "导入文件控件显示中文");
  ok(!/Choose File|No file chosen/i.test(app()), "没有英文文件选择文案");
  ok(doc.getElementById("nf-deadline").type === "date", "底层仍是原生日期控件（手机可调系统日期轮）");
  // 日期按钮不再靠 JS 模拟点击原生控件(showPicker，部分手机浏览器不支持导致点了没反应)，
  // 而是原生 input 直接盖满按钮区域接收真实点击/触摸，按钮本身不该再挂 onclick、也不占 Tab 顺序
  ok(!doc.getElementById("nf-deadline--label").hasAttribute("onclick"), "装饰用的日期按钮本身不挂 onclick，真正接收点击的是盖在上面的原生输入框");
  ok(doc.getElementById("nf-deadline--label").getAttribute("tabindex") === "-1", "日期按钮不占 Tab 顺序，真正可交互的是底下的原生输入框");
  ok(doc.getElementById("nf-deadline").hasAttribute("onclick") && doc.getElementById("nf-deadline").hasAttribute("onfocus"),
    "原生日期框点击/聚焦时都会强制弹一次系统选择器(只点在日历图标才会自动弹，点日期数字部分不会，所以要强制)");
  // 多图相册：模拟加两张已上传的照片，能显示缩略图且可点开大图
  window.eval("photoDraft.img = ['/uploads/t1.jpg','/uploads/t2.jpg']");
  const pe = doc.getElementById("pe-img"); pe.innerHTML = window.eval("pickerInner('img')");
  ok(pe.querySelectorAll(".ph-thumb").length === 2, "相册显示两张缩略图");
  pe.querySelector(".ph-thumb img").click();
  await sleep(100);
  ok(!!doc.getElementById("lightbox"), "点缩略图打开大图查看器");
  window.A.lbStep(1); ok(window.eval("lightbox.i") === 1, "大图可切到下一张");
  window.A.closeLightbox(); ok(!doc.getElementById("lightbox"), "大图可关闭");
  window.eval("photoDraft = {}");

  // ---- 生产进度/验货问题/头部/高亮 等新版界面 ----
  A.forceLogout(); await sleep(150);
  doc.getElementById("lg-phone").value = "13800000000"; doc.getElementById("lg-pass").value = "123456";
  await A.login(); A.dismissWelcome(); await sleep(400);
  const o1 = st().orders.find(o => o.values.styleNo === "SS27-T012");
  window.go("detail", o1.id); await sleep(500);
  ok(app().includes('class="cat-title"') && app().includes("一、订单明细") && app().includes("四、跟单小结"), "四大类标题都带高亮 class");
  ok(app().includes("女装印花短袖T恤 圆领短袖"), "头部把款式名+款式合并显示");
  ok(app().includes('class="header-thumb"') || !app().includes("暂无照片"), "头部区域渲染不报错");
  ok(app().includes("生产进度") && !app().includes("加工厂明细"), "「加工厂明细」已改名「生产进度」");
  ok(app().includes(">本厂<") && app().includes(o1.values.factory), "服装工厂名称自动带入「本厂」打卡区");
  ok(app().includes(`<span class="tag hl">${o1.values.factory}</span>`), "服装工厂名称用高亮样式(.tag.hl)展示");
  // 本厂打卡：生产工序/车工人数/预计下车时间是必填项，且打卡记录里会展示
  ok(!!doc.getElementById("proc-mainLog") && !!doc.getElementById("workers-mainLog") && !!doc.getElementById("est-mainLog"),
    "本厂打卡框里有生产工序/车工人数/预计下车时间三个必填项");
  A.toggleAdd("mainLog"); await sleep(100);
  doc.getElementById("txt-mainLog").value = "本厂打卡-缺必填项";
  await A.addLog(o1.id, "mainLog"); await sleep(300);
  ok(!st().orders.find(x => x.id === o1.id).mainLog.some(e => e.text === "本厂打卡-缺必填项"), "本厂打卡不填工序/人数/预计下车时间不会提交成功");
  doc.getElementById("proc-mainLog").value = "车缝";
  doc.getElementById("workers-mainLog").value = "9";
  doc.getElementById("est-mainLog").value = "2026-08-12";
  doc.getElementById("txt-mainLog").value = "本厂打卡-含必填项";
  await A.addLog(o1.id, "mainLog"); await sleep(300);
  window.go("detail", o1.id); await sleep(300);
  ok(app().includes("本厂打卡-含必填项") && app().includes("生产工序：车缝") && app().includes("车工人数：9"),
    "本厂打卡填齐三项后成功，打卡记录里展示这三项");
  ok(!app().includes("验货日期"), "验货问题不再要求选日期");
  ok(app().includes("发货日期") && app().indexOf("包装进度") < app().indexOf("发货日期"), "发货日期排在包装进度后面");

  // 订单交期/发货日期：不进编辑页也能在详情页直接点选修改，编辑表单里不再重复出现
  ok(!!doc.getElementById("qd-deadline") && doc.getElementById("qd-deadline").type === "date", "订单交期在详情页直接可点选(不用进编辑页)");
  ok(!!doc.getElementById("qd-shipDate--add") && doc.getElementById("qd-shipDate--add").type === "date", "发货日期在详情页直接可点选(不用进编辑页)");
  A.toggleBasic(); await sleep(150);
  ok(!app().includes('id="nf-deadline"') && !app().includes('id="nf-shipDate"'), "编辑表单里不再重复出现订单交期/发货日期");
  ok(!!doc.getElementById("qd-deadline") && !!doc.getElementById("qd-shipDate--add"), "编辑模式下日期字段仍在详情页可直接点选");
  A.toggleBasic(); await sleep(150); // 退出编辑模式，不保存
  doc.getElementById("qd-deadline").value = "2026-09-01";
  doc.getElementById("qd-deadline").dispatchEvent(new window.Event("change", { bubbles: true })); await sleep(400);
  ok(st().orders.find(x => x.id === o1.id).values.deadline === "2026-09-01", "直接点选交期后立即生效，无需进编辑页/点保存");
  window.go("detail", o1.id); await sleep(300);
  ok(app().includes("2026年9月1日"), "页面上交期显示为新值");
  // 发货日期：只显示已填的几次；下一次先不占一行，点「＋ 发货」选了日期才多一行
  const shipRows = () => [...doc.querySelectorAll("#app .row-label")].map(x => x.textContent).filter(t => t.startsWith("发货日期")).join();
  const shipBtn = () => doc.getElementById("qd-shipDate--add--label").textContent;
  const addShip = async (v, cancel) => {
    const el = doc.getElementById("qd-shipDate--add"); el.value = v;
    el.dispatchEvent(new window.Event("change", { bubbles: true })); await sleep(100);
    if (cancel) A.modalCancel(); else A.modalOk();
    await sleep(400);
  };
  const setShip = async v => { await apiAs("13800000000", "PATCH", "/orders/" + o1.id, { values: { shipDate: v } }); await window.eval("refresh()"); window.render(); };
  const ship0 = st().orders.find(x => x.id === o1.id).values.shipDate;  // 前面的测试填过，测完还原
  await setShip([]);
  ok(shipRows() === "发货日期" && shipBtn() === "选择日期", "还没发货：就一行，直接选日期");
  await addShip("2026-09-10");
  ok(shipRows() === "发货日期" && shipBtn() === "＋ 发货", "填了一次：不先摆出「第2次」，只给一个添加按钮");
  doc.getElementById("txt-mainLog").value = "写到一半";
  await addShip("2026-09-15", true);
  ok(shipRows() === "发货日期" && shipBtn() === "＋ 发货" && doc.getElementById("txt-mainLog").value === "写到一半", "选了日期又取消：不多一行，写到一半的打卡还在");
  doc.getElementById("txt-mainLog").value = "";
  const boss = st().me; st().me = st().users.find(u => u.id === st().orders.find(x => x.id === o1.id).values.sales); window.render();
  ok(shipBtn() === "＋ 发货" && !doc.querySelector("#app .ship-val .md-x"), "业务员在自己的单上也能接着加，但不能删");
  st().me = boss; window.render();
  await addShip("2026-09-20");
  ok(shipRows() === "发货日期 · 第1次,发货日期 · 第2次" && shipBtn() === "＋ 发货", "用按钮加了第二次才编号，按钮还在，可以接着加");
  await setShip(ship0);

  // ---- 保存订单明细只提交改过的字段：表单开着时别人改了别的字段，不会被这里的旧值盖回去 ----
  const o2 = st().orders.find(o => o.values.styleNo === "SS27-D031");
  window.go("detail", o2.id); await sleep(300);
  A.toggleBasic(); await sleep(150);
  const qtyNow = String(+o2.values.qty + 100);
  const otherSave = await apiAs("13833334444", "PATCH", "/orders/" + o2.id, { values: { qty: qtyNow } }); // 林志远(本单业务员)同时改了数量
  doc.getElementById("nf-desc").value = "UI测试-只改了款式描述";
  await A.saveBasic(o2.id); await sleep(500);
  const srvO2 = (await apiAs("13800000000", "GET", "/orders/" + o2.id)).j;
  ok(otherSave.status === 200 && srvO2.values.qty === qtyNow && srvO2.values.desc === "UI测试-只改了款式描述",
    "保存订单明细只提交改过的字段：别人同时改的数量不会被旧值盖回去");
  let patchCalls = 0; const fetch0 = window.fetch;
  window.fetch = (u, o) => { if (o && o.method === "PATCH") patchCalls++; return fetch0(u, o); };
  A.toggleBasic(); await sleep(150);
  await A.saveBasic(o2.id); await sleep(200);
  window.fetch = fetch0;
  ok(patchCalls === 0 && !window.eval("editingBasic") && !doc.getElementById("nf-desc"), "什么都没改就点保存：直接收起表单，不发请求");

  // ---- 订单列表：进度格、按最近更新排序、先画 50 单、电脑上的表格视图(用假订单，结果固定) ----
  const stageTxt = window.eval(`orderStages({ values: {}, logs: { preSample: [{}] }, mainLog: [], subs: [{ log: [{}] }] }).map(s => s.label + (s.done ? "✓" : "")).join()`);
  ok(stageTxt.startsWith("面料,绣印,产前样✓,裁剪,生产✓,整烫,包装") && stageTxt.endsWith(",发货"), "进度各步顺序同详情页，去掉「进度」两字；加工点有打卡也算「生产」做到了");
  const zz = [["ZZ-CUT", { deadline: "2026-01-01" }, { fabricProg: [{ t: 1000 }], cutting: [{ t: 2000 }] }],
    ["ZZ-NEW", {}, { preSample: [{ t: 9000, text: "产前样已寄出" }] }], ["ZZ-NONE", {}, {}], ["ZZ-SHIP", { shipDate: "2026-07-28" }, {}]]
    .map(([no, values, logs], i) => ({ id: "zz" + i, season: "ZZTEST", createdBy: "", createdAt: 100 + i,
      values: Object.assign({ styleNo: no }, values), logs, mainLog: [], subs: [], inspections: [], followIssues: [] }));
  window.eval(`state.orders.push(...${JSON.stringify(zz)})`);
  window.go("orders"); A.setF("season", "ZZTEST"); await sleep(100);
  const cardNos = () => [...doc.querySelectorAll(".olist .ocard .o-title")].map(x => x.textContent.match(/ZZ-\w+/)[0]).join();
  const cardOf = no => [...doc.querySelectorAll(".olist .ocard")].find(c => c.textContent.includes(no));
  ok(cardNos() === "ZZ-SHIP,ZZ-NONE,ZZ-NEW,ZZ-CUT", "默认还是按创建时间从新到旧");
  A.setF("sort", "recent"); await sleep(100);
  ok(cardNos() === "ZZ-NEW,ZZ-CUT,ZZ-SHIP,ZZ-NONE", "按最近更新排：最近有打卡的在最前，没有记录的排后面(彼此仍按创建时间)");
  ok(!app().includes("已逾期") && !doc.querySelector(".dl"), "交期过了也不显示逾期提醒");
  const nStages = window.eval(`orderStages(state.orders.find(o => o.id === "zz0")).length`);
  ok(cardOf("ZZ-CUT").querySelectorAll(".segs i").length === nStages && cardOf("ZZ-CUT").querySelectorAll(".segs i.done").length === 2
    && cardOf("ZZ-CUT").querySelector(".o-prog").textContent === "裁剪" && cardOf("ZZ-NONE").querySelector(".o-prog").textContent === "未开始"
    && cardOf("ZZ-SHIP").querySelector(".o-prog").textContent === "已发货", "列表卡片的进度格：每步一格，做到的填色，后面写做到哪一步");
  ok(cardOf("ZZ-CUT").querySelector(".o-title").textContent.trim() === "ZZTESTZZ-CUT" && !!cardOf("ZZ-CUT").querySelector(".o-meta"),
    "卡片标题只放季节+货号，款式名另起一行(不再把中文词拆开)");
  ok(doc.querySelectorAll(".dstat").length === 4 && !doc.querySelector(`.dstat[onclick="A.setStatFilter('overdue')"]`), "概览卡片还是 4 张，没有「已逾期」");
  A.setListView("table"); await sleep(100);
  ok([...doc.querySelectorAll(".otable th")].map(x => x.textContent).join() === "季节,货号,款式,业务员,下厂员,服装工厂,数量,交期,进度,最新更新"
    && doc.querySelectorAll(".otable tr.tap").length === 4 && doc.querySelector(".olist").classList.contains("as-table")
    && window.localStorage.getItem("daka_list_view") === "table", "电脑上可切成表格：列齐全、跟着筛选，选择记在本机");
  const firstRow = doc.querySelector(".otable tr.tap");
  ok(firstRow.textContent.includes("ZZ-NEW") && firstRow.textContent.includes("产前样已寄出") && firstRow.querySelector(".o-prog"),
    "表格也按最近更新排序，显示进度和最新更新");
  firstRow.click(); await sleep(150);
  ok(window.eval("route.v") === "detail" && window.eval("route.id") === "zz1", "点表格的一行进订单详情");
  ok(doc.querySelector(".g-head .h-latest").textContent.startsWith("最近更新：产前样进度 · 产前样已寄出"), "详情抬头显示最近一次更新");
  const headSteps = [...doc.querySelectorAll(".g-head .step")];
  ok(headSteps.length === nStages && headSteps.filter(s => s.classList.contains("done")).map(s => s.querySelector("span").textContent).join() === "✓ 产前样"
    && doc.querySelector('.g-head .step[aria-current="step"] span').textContent === "✓ 产前样"
    && headSteps.filter(s => s.classList.contains("skip")).length === 2, "详情抬头的进度步骤：做到的标蓝，做到的最后一步突出");
  window.go("orders"); A.setListView("card"); await sleep(100);
  ok(!doc.querySelector(".otable") && window.localStorage.getItem("daka_list_view") === "card", "切回卡片");
  window.eval(`state.orders.push(...Array.from({ length: 60 }, (_, i) => ({ id: "zzm" + i, season: "ZZMANY", createdBy: "", createdAt: i,
    values: { styleNo: "ZZM-" + i }, logs: {}, mainLog: [], subs: [], inspections: [], followIssues: [] })))`);
  A.setF("season", "ZZMANY"); await sleep(100);
  ok(doc.querySelectorAll(".olist .ocard").length === 50 && app().includes("显示更多（还有 10 单）") && app().includes("共 60 单"),
    "订单多时先画 50 单，下面有「显示更多」，合计仍按全部");
  A.showMore(); await sleep(100);
  ok(doc.querySelectorAll(".olist .ocard").length === 60 && !app().includes("显示更多"), "点「显示更多」再画 50 单");
  window.eval(`state.orders = state.orders.filter(o => !String(o.id).startsWith("zz")); listLimit = LIST_PAGE; filt.sort = "";`);
  A.setF("sort", ""); A.setF("season", ""); await sleep(100);

  // ---- 返回键：回到上一页，不退出；填了没提交的先问一句 ----
  const at = () => window.eval("route.v");
  window.go("orders"); window.go("detail", o1.id); window.history.back(); await sleep(150);
  ok(at() === "orders", "在详情页按返回键回到订单列表");
  window.go("detail", o1.id); A.toggleAdd("mainLog");
  ok(doc.getElementById("proc-mainLog").value === "车缝" && doc.getElementById("workers-mainLog").value === "9" && !window.eval("hasDraft()"),
    "本厂打卡框带出上次填的工序/人数，光打开不算有没提交的内容");
  doc.getElementById("proc-mainLog").value = "锁边";
  ok(window.go("orders") === false && at() === "detail" && mask().innerHTML.includes("还有内容没提交"), "填了没提交就离开：先问，页面不动");
  A.modalCancel(); window.history.back(); await sleep(150);
  ok(at() === "detail" && doc.getElementById("proc-mainLog").value === "锁边", "按返回键也一样先问，填的内容还在");
  await A.modalOk(); await sleep(150);
  ok(at() === "orders", "确认离开才走");
  window.history.forward(); await sleep(150); window.go("orders", null, "force"); await sleep(150);

  // ---- 后台重画(红点变了、窗口拉宽)、换季节都不能冲掉正在填的新订单 ----
  window.eval(`filt.season = "SS${y + 1}"`); window.go("new"); await sleep(100);
  doc.getElementById("nf-styleNo").value = "填到一半"; doc.activeElement.blur();
  window.eval("state.unread = { total: 99 }"); await A.refreshUnread();
  ok(doc.getElementById("nf-styleNo").value === "填到一半", "填新订单时来了新消息，已填的内容还在");
  A.pickSeason("FW" + (y + 1));
  ok(at() === "new" && window.eval("filt.season") === "SS" + (y + 1) && mask().innerHTML.includes("还有内容没提交"), "填到一半点别的季节：先问，季节不先变");
  A.modalCancel(); A.pickSeason("FW" + (y + 1)); await A.modalOk(); await sleep(100);
  ok(at() === "orders" && window.eval("filt.season") === "FW" + (y + 1), "确认后才换到那一季");
  A.setF("season", "");
  window.go("detail", o1.id); A.toggleBasic(); await sleep(50);
  doc.getElementById("nf-desc").value = "改了还没存"; A.toggleFollower();
  ok(doc.getElementById("nf-desc").value === "改了还没存" && mask().innerHTML.includes("还有内容没提交"), "订单明细改了没存，再点生产明细的编辑会先问");
  A.modalCancel(); window.go("orders", null, "force"); await sleep(100);

  // ---- 列表封面用小图，没有小图的退回原图 ----
  const cover = () => window.eval(`coverImgHtml(["/uploads/ab-1.jpg", "/uploads/cd.jpg"])`);
  ok(cover().includes('src="/uploads/ab-1.jpg.t.jpg"') && window.eval(`coverImgHtml(["/uploads/a.heic"])`).includes('src="/uploads/a.heic"'),
    "封面先要小图；不认识的格式直接用原图");
  const covBox = doc.createElement("div"); covBox.innerHTML = cover();
  const covImg = covBox.querySelector("img"); window.coverFailed(covImg);
  ok(covImg.getAttribute("src") === "/uploads/ab-1.jpg" && cover().includes('src="/uploads/ab-1.jpg"') && covImg.dataset.gallery.includes("/uploads/ab-1.jpg\""),
    "没有小图就换成原图，之后重画也不再去要；点开大图始终是原图");
  const cv = window.HTMLCanvasElement.prototype, fetch1 = window.fetch, posts = [];
  cv.getContext = () => ({ fillRect() {}, drawImage() {} });
  cv.toBlob = function (cb) { cb(new window.Blob([this.width + "x" + this.height], { type: "image/jpeg" })); };
  // 只拦小图上传，页面自己的定时请求照常走
  window.fetch = (u, o) => /\/thumb\//.test(u) ? (posts.push(o.method + " " + u), Promise.resolve({ ok: true })) : fetch1(u, o);
  Object.defineProperty(covImg, "naturalWidth", { value: 1500 }); Object.defineProperty(covImg, "naturalHeight", { value: 2000 });
  window.coverLoaded(covImg); window.coverLoaded(covImg); await sleep(50);
  window.fetch = fetch1;
  ok(posts.join() === "POST /api/upload/thumb/ab-1.jpg" && cover().includes('src="/uploads/ab-1.jpg.t.jpg"'),
    "原图显示后缩一张传上去，只传一次；传好后重画就用小图");

  // ---- 网慢时连点两下只提交一次 ----
  window.eval(`window.__n = 0; const f = () => once("t", () => new Promise(r => { window.__n++; setTimeout(r, 60); })); window.__two = Promise.all([f(), f()]);`);
  await window.__two;
  ok(window.__n === 1 && window.eval("inFlight.size") === 0, "同一个提交没回来之前再点不会重复提交，回来后能再点");

  // ---- 季节名带空格：是某一季的追加单，进订单「季节」下拉，不单独建一季(服务端重启会把它并回去) ----
  const s0 = st().seasons.join();
  ok(await window.eval(`createSeason("SS${y + 1}  EXTRA")`) === "SS" + (y + 1) && st().seasons.join() === s0
    && st().fields.order.find(f => f.k === "subSeason").options.includes(`SS${y + 1} EXTRA`), "新建季节写「SS EXTRA」：加进那一季的「季节」下拉，不多出一季");
  ok(await window.eval(`createSeason("QQ77 EXTRA")`) === "" && st().seasons.join() === s0, "空格前那一季还不存在：不建，提示先建那一季");

  // ---- 详情页：跳转条、订单明细不重复抬头里的货号款式、去掉一直显示的「一旦填写不可修改」红框 ----
  window.go("detail", o1.id); await sleep(300);
  ok([...doc.querySelectorAll(".jumpbar button")].map(b => b.textContent).join() === "明细,生产,验货,小结"
    && ["g-order", "g-prod", "g-insp", "g-follow"].every(c => app().includes(`A.jumpTo('${c}')`) && doc.querySelector(".page > ." + c)),
    "详情页有跳转条：明细/生产/验货/小结，对应的板块都在");
  let jumped = true; try { A.jumpTo("g-prod"); } catch (e) { jumped = false; }
  ok(jumped, "点跳转条不报错");
  const infoLabels = [...doc.querySelectorAll(".g-order .row-label")].map(x => x.textContent);
  ok(!infoLabels.some(t => ["货号", "款式名", "款式"].includes(t)) && infoLabels.includes("数量"), "订单明细不再重复抬头里已有的货号/款式名/款式");
  A.toggleBasic(); await sleep(150);
  ok(!!doc.getElementById("nf-styleNo") && !!doc.getElementById("nf-styleName") && !!doc.getElementById("nf-style"), "编辑订单明细时货号/款式名/款式照样能改");
  A.toggleBasic(); await sleep(150);
  ok(!app().includes("一旦填写") && !app().includes("不可以再次修改"), "去掉一直显示的「一旦填写不可以再次修改」红框(填之前的确认框里照样会说)");

  // 动态加工点：新增(只填名字) -> 改名 -> 打卡(要求填工序/人数/预计下车时间，跟本厂一致)
  await A.addSubPrompt(o1.id); await sleep(100);
  doc.getElementById("m-input").value = "新加工点X";
  await A.modalOk(); await sleep(400);
  const newSub = st().orders.find(o => o.id === o1.id).subs.find(s => s.name === "新加工点X");
  ok(!!newSub, "新增加工点成功，名字是自己填的，不用先填工序/人数/预计下车时间");
  window.go("detail", o1.id); await sleep(300);
  ok(app().includes("加工点") && app().includes(`<span class="tag hl">新加工点X</span>`),
    "新加工点显示在生产进度里，标题是「加工点」+高光标签展示名字(跟本厂同样式)");
  // 打卡这个加工点要求填工序/人数/预计下车时间，跟本厂一致
  const subKey = "sub:" + newSub.id;
  ok(!!doc.getElementById("proc-" + subKey) && !!doc.getElementById("workers-" + subKey) && !!doc.getElementById("est-" + subKey),
    "加工点打卡框里有生产工序/车工人数/预计下车时间三个必填项");
  A.toggleAdd(subKey); await sleep(100);
  doc.getElementById("txt-" + subKey).value = "打卡测试-缺必填项";
  await A.addLog(o1.id, subKey); await sleep(300);
  ok(!st().orders.find(o => o.id === o1.id).subs.find(s => s.id === newSub.id).log.some(e => e.text === "打卡测试-缺必填项"),
    "加工点打卡不填工序/人数/预计下车时间不会提交成功");
  doc.getElementById("proc-" + subKey).value = "车缝";
  doc.getElementById("workers-" + subKey).value = "8";
  doc.getElementById("est-" + subKey).value = "2026-08-10";
  doc.getElementById("txt-" + subKey).value = "打卡测试-含必填项";
  await A.addLog(o1.id, subKey); await sleep(400);
  window.go("detail", o1.id); await sleep(300);
  ok(app().includes("打卡测试-含必填项") && app().includes("生产工序：车缝") && app().includes("车工人数：8"),
    "加工点打卡填齐三项后成功，打卡记录里展示这三项");
  // 改名：只改名字
  A.renameSub(o1.id, newSub.id); await sleep(100);
  doc.getElementById("m-input").value = "新加工点X改名后";
  await A.modalOk(); await sleep(400);
  const renamedSub = st().orders.find(o => o.id === o1.id).subs.find(s => s.id === newSub.id);
  ok(renamedSub.name === "新加工点X改名后", "改名只改名字");

  // 验货：业务员创建「发现问题」，本单下厂员填「整改情况」，双方都不能越权
  window.go("detail", o1.id); await sleep(300);
  ok(app().includes("＋ 新增") && app().includes("三、验货问题"), "管理员(等同业务员权限)能看到验货新增入口");
  A.forceLogout(); await sleep(150);
  doc.getElementById("lg-phone").value = "13811112222"; doc.getElementById("lg-pass").value = "123456"; // 陈晓芳(sales)
  await A.login(); A.dismissWelcome(); await sleep(400);
  window.go("detail", o1.id); await sleep(400);
  ok(app().includes("＋ 新增"), "业务员能看到验货新增入口");
  A.toggleAdd("insp"); await sleep(100);
  doc.getElementById("insp-items").querySelector(".insp-p").value = "UI测试-发现的新问题";
  await A.saveInsp(o1.id); await sleep(500);
  ok(app().includes("UI测试-发现的新问题"), "业务员通过界面创建的验货问题显示出来");
  ok(app().includes("待整改"), "新建的问题整改情况显示「待整改」");
  ok(app().includes('onclick="A.editInspFix'), "权限统一后，业务员也能看到「填写整改」链接");

  A.forceLogout(); await sleep(150);
  doc.getElementById("lg-phone").value = "13855556666"; doc.getElementById("lg-pass").value = "123456"; // 王建国(follower, 负责o1)
  await A.login(); A.dismissWelcome(); await sleep(400);
  window.go("detail", o1.id); await sleep(400);
  ok(app().includes("＋ 新增") && app().includes("三、验货问题"), "权限统一后，下厂员也能看到验货「新增」入口");
  const newItem = st().orders.find(o => o.id === o1.id).inspections.flatMap(g => g.items).find(i => i.problem === "UI测试-发现的新问题");
  ok(!!newItem, "下厂员能看到业务员刚创建的问题");
  A.editInspFix(o1.id, st().orders.find(o => o.id === o1.id).inspections.find(g => g.items.some(i => i.id === newItem.id)).id, newItem.id);
  await sleep(150);
  doc.getElementById("m-input").value = "UI测试-已整改";
  await A.modalOk(); await sleep(500);
  ok(app().includes("UI测试-已整改"), "下厂员通过界面填写的整改情况显示出来");

  window.go("account"); await sleep(600);
  ok(!app().includes("不点退出的话"), "已移除登录状态说明文字");
  ok(!app().includes("服装生产进度") && !app().includes("一对一私聊")
     && !app().includes("职位可直接下拉修改") && !app().includes("员工离职请用")
     && !app().includes("除内置的业务员"), "多余的说明文案已全部移除");

  A.forceLogout(); await sleep(200);
  ok(app().includes("<svg") && app().includes("login-logo"), "登录页使用 SVG 应用图标");
  // 电脑端（jsdom 非移动 UA）不显示"安装到手机"
  ok(!app().includes("install-cta"), "电脑端不显示安装到手机");
  // 电脑端安装入口在右上角账号菜单里；jsdom 是电脑 UA，走「安装到电脑」的步骤
  A.install(); await sleep(150);
  ok(doc.getElementById("mask").classList.contains("show") && doc.getElementById("mask").innerHTML.includes("安装到电脑"),
     "电脑上点安装弹出「安装到电脑」步骤");
  A.modalCancel(); await sleep(100);

  // ---- 重新打开App(已登录态，token还有效)：静态欢迎界面先兜底(不空白)，接着 JS 接管欢迎界面，1.5秒后进正常页面 ----
  const freshToken = (await (await fetch(BASEU + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "13800000000", password: "123456" }) })).json()).token;
  const html2 = fs.readFileSync(ROOT + "/index.html", "utf8");
  ok(html2.includes("天津锦利国际贸易有限公司") && html2.includes("跟单系统") && html2.includes('id="app">'),
    "index.html 里已内置静态欢迎界面，JS 跑起来之前手机屏幕不会是空的");
  const dom2 = new JSDOM(html2, { runScripts: "dangerously", url: BASEU + "/", virtualConsole: vc });
  const win2 = dom2.window;
  // JS 还没执行前，静态版本已经在屏幕上了
  ok(win2.document.getElementById("app").innerHTML.includes("天津锦利国际贸易有限公司"), "JS 执行前就已经显示静态欢迎界面，不是空白");
  win2.fetch = (u, o) => fetch(new URL(u, BASEU + "/").toString(), o);
  win2.FormData = FormData; win2.Blob = Blob; win2.URL.createObjectURL = () => "blob:x"; win2.URL.revokeObjectURL = () => {};
  win2.localStorage.setItem("daka_token", freshToken);
  loadFrontend(win2);
  await sleep(100);
  ok(win2.eval("showWelcome") && win2.document.getElementById("app").innerHTML.includes("跟单系统"),
    "重新打开已登录的App，JS 接管后欢迎界面依然在(不会中间掉一下空白)");
  await sleep(2200);
  ok(!win2.eval("showWelcome") && win2.document.getElementById("app").innerHTML.includes("订单列表"),
    "欢迎界面展示一会儿后自动进入正常页面");

  // ---- 本地数据缓存：像微信一样，下次打开先用上次缓存瞬间显示，不用干等网络 ----
  const cachedRaw = win2.localStorage.getItem("daka_cache_v1");
  ok(!!cachedRaw, "刷新成功后会把订单/用户等数据缓存到本地(daka_cache_v1)");
  const cached = JSON.parse(cachedRaw || "{}");
  ok(cached.token === freshToken && Array.isArray(cached.orders) && cached.orders.length > 0,
    "本地缓存的数据里包含当前账号 token 和订单列表");
  win2.eval("state.orders = []; loadStateCache();");
  ok(win2.eval("state.orders.length") > 0, "loadStateCache() 能把本地缓存的数据立即同步回 state，不用等网络返回");

  console.log(`\n结果：PASS ${pass}, FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR", e); process.exit(1); });
