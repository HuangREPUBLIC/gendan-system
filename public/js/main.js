"use strict";
// 启动：挂到 window、处理从系统通知进来的跳转、boot

window.go = go; window.A = A;

// 从系统通知进来(?order= / ?chat= / ?notifs=)时直接跳转，并清掉参数
function openFromPush() {
  try {
    const q = new URLSearchParams(location.search);
    const order = q.get("order"), chat = q.get("chat"), notifs = q.get("notifs");
    if (!order && !chat && !notifs) return;
    history.replaceState(navNow(), "", location.pathname);
    if (order) go("detail", order);
    else if (notifs) go("notifs");
    else if (chat) { go("chat"); A.openChat(chat); }
  } catch (e) {}
}

// 新建订单、详情页里填了还没提交的内容(打卡框里带出来的上次内容不算)
function hasDraft() {
  const isNew = route.v === "new"; if (!isNew && route.v !== "detail") return false;
  const o = state.orders.find(x => x.id === route.id);
  if ((editingBasic || editingFollower) && o && Object.keys(changedValues(o)).length) return true;
  if (Object.entries(photoDraft).some(([k, v]) => (isNew || k !== "img") && v.length) || Object.keys(photoPending).length) return true;
  return [...document.querySelectorAll(isNew ? "#app main input, #app main textarea" : "#app .addbox.show input, #app .addbox.show textarea")].some(el => el.type !== "file" && el.value !== el.defaultValue);
}
// 要丢掉没提交的内容前先问一句；返回 false 表示先拦下了
function askDrop(fn) { confirmDanger("还有内容没提交", "继续的话，刚填的内容就没了。", fn, "不保存"); return false; }
// 刷新、关闭网页也拦一下(iPhone 不支持，拦不住)；电脑安装版不弹提示、直接关不掉窗口，所以不拦
window.addEventListener("beforeunload", e => { if (state.me && hasDraft() && !/Electron\//.test(navigator.userAgent)) e.preventDefault(); });
// 正在填写(新建订单、编辑表单、打卡框、弹窗、输入框有焦点)时不能整页重画，会冲掉没保存的内容
const userIsBusy = () => route.v === "new" || editingBasic || editingFollower || !!modalState || !!document.querySelector("#app .addbox.show")
  || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName);
// 订单列表不会自己更新：回到前台、或一直开着时整包刷新；正在填东西就不刷
const canAutoRedraw = () => !document.hidden && !!state.me && ["orders", "detail", "notifs"].includes(route.v) && !userIsBusy();
// shortcut: 每次整包下载全部订单，单量或同时在线的人多了改成只取有变化的单
function autoRefresh(maxAge) {
  if (Date.now() - lastRefreshAt < maxAge || !canAutoRedraw()) return;
  // 下载回来时已经开始填了就不换数据：表单显示的是旧值，换了再保存会把别人刚改的盖回去
  refresh(canAutoRedraw).then(ok => { if (ok) render(); }).catch(() => {});
}

(async function boot() {
  // 已登录时先展示欢迎界面(index.html 里有静态的一份)，数据回来前不露出空页面
  if (state.token) {
    loadStateCache();  // 先用缓存数据填上
    showWelcome = true; render();
    // 网络不通不能退出登录(工厂信号差、发版重启)；登录真失效时 api() 已经退出了
    const refreshP = refresh().catch(() => {
      showWelcome = false;
      if (state.token) toast(state.me ? "网络不通，先显示上次的数据" : "网络不通，请稍后重试");
    });
    // 欢迎界面至少 1.5 秒，跟网络请求并行
    await Promise.all([refreshP, new Promise(r => setTimeout(r, 1500))]);
  }
  // 刷新页面(电脑右上角的刷新键)回到刷新前那一页
  const h = history.state;
  if (state.me && h && h.v && h.v !== "orders") { go(h.v, h.id, "pop"); if (h.chat) A.openChat(h.chat, true); }
  else { render(); history.replaceState(navNow(), ""); }
  if (showWelcome) A.dismissWelcome();
  if (state.me) { A.refreshUnread(); A.refreshNotifUnread(); A.loadContacts(true); openFromPush(); }
  setInterval(() => { if (state.me) { A.refreshUnread(); A.refreshNotifUnread(); autoRefresh(5 * 60 * 1000); } }, 10000);
  setInterval(() => {
    if (!state.me) return;
    if (route.v === "chat") { if (state.chat.activeId) A.loadConversation(); if (!state.chat.activeId || isDesk()) A.loadContacts(); }
  }, 4000);
  document.addEventListener("visibilitychange", () => autoRefresh(60 * 1000));
})();
