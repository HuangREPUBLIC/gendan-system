"use strict";
// 启动：挂到 window、处理从系统通知进来的跳转、boot

window.go = go; window.A = A;

// 从系统通知进来(?order= / ?chat= / ?notifs=)时直接跳转，并清掉参数
function openFromPush() {
  try {
    const q = new URLSearchParams(location.search);
    const order = q.get("order"), chat = q.get("chat"), notifs = q.get("notifs");
    if (!order && !chat && !notifs) return;
    history.replaceState(null, "", location.pathname);
    if (order) go("detail", order);
    else if (notifs) go("notifs");
    else if (chat) { go("chat"); A.openChat(chat); }
  } catch (e) {}
}

// 正在填写(编辑表单、打卡框、弹窗、输入框有焦点)时不能整页重画，会冲掉没保存的内容
const userIsBusy = () => editingBasic || editingFollower || !!modalState || !!document.querySelector("#app .addbox.show")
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
  render();
  if (showWelcome) A.dismissWelcome();
  if (state.me) { A.refreshUnread(); A.refreshNotifUnread(); A.loadContacts(true); openFromPush(); }
  setInterval(() => { if (state.me) { A.refreshUnread(); A.refreshNotifUnread(); autoRefresh(5 * 60 * 1000); } }, 10000);
  setInterval(() => {
    if (!state.me) return;
    if (route.v === "chat") { if (state.chat.activeId) A.loadConversation(); else A.loadContacts(); }
  }, 4000);
  document.addEventListener("visibilitychange", () => autoRefresh(60 * 1000));
})();
