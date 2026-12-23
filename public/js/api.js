"use strict";
// 请求服务端、刷新数据、本地缓存

async function api(method, path, body) {
  const headers = {};
  if (state.token) headers.Authorization = "Bearer " + state.token;
  const opts = { method, headers };
  if (body !== undefined) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  const r = await fetch("/api" + path, opts);
  if (r.status === 401 && state.token) { A.forceLogout(); throw { error: "登录已失效，请重新登录" }; }
  let j = null; try { j = await r.json(); } catch (e) { }
  if (!r.ok) throw (j || { error: "请求失败" });
  return j;
}
// 记发起的时间：慢网下自动刷新不会叠着发，失败了也不会每 10 秒重试一次；writes 是 run() 改单的次数
let lastRefreshAt = 0, writes = 0;
// canApply：下载回来时问一次现在能不能换数据；没换返回 false
async function refresh(canApply) {
  lastRefreshAt = Date.now();
  const w = writes, b = await api("GET", "/bootstrap");
  // 下载途中本地改过单(这份是改之前的旧数据)、或正在填表不能换：作废，下一轮再拉
  if (w !== writes || (canApply && !canApply())) { lastRefreshAt = 0; return false; }
  state.me = b.me; state.users = b.users; state.formerUsers = b.formerUsers || []; state.fields = b.fields;
  state.factories = b.factories; state.orders = b.orders; state.roles = b.roles || [];
  state.seasons = b.seasons || [];
  saveStateCache();
  return true;
}
// 本地缓存上次的数据，打开时先显示再后台刷新；跟 token 绑定
const STATE_CACHE_KEY = "daka_cache_v1";
function saveStateCache() {
  try {
    localStorage.setItem(STATE_CACHE_KEY, JSON.stringify({
      token: state.token, me: state.me, users: state.users, formerUsers: state.formerUsers, fields: state.fields,
      factories: state.factories, orders: state.orders, roles: state.roles, seasons: state.seasons
    }));
  } catch (e) { /* 存储满了/不可用就算了，不影响功能 */ }
}
function loadStateCache() {
  try {
    const c = JSON.parse(localStorage.getItem(STATE_CACHE_KEY) || "null");
    if (!c || c.token !== state.token) return;
    state.me = c.me; state.users = c.users; state.formerUsers = c.formerUsers || []; state.fields = c.fields;
    state.factories = c.factories; state.orders = c.orders; state.roles = c.roles; state.seasons = c.seasons;
  } catch (e) { /* 缓存损坏就忽略，走正常的网络加载 */ }
}

// 网慢时连点两下会提交两份：同一个动作没回来之前不再发；等得久就先提示一声
const inFlight = new Set();
async function once(key, fn) {
  if (inFlight.has(key)) return toast("上一条还在提交，稍等", true);
  inFlight.add(key);
  const slow = setTimeout(() => toast("正在提交…", true), 500);
  try { return await fn(); } finally { clearTimeout(slow); inFlight.delete(key); }
}

async function run(fn, okMsg) {
  try {
    const r = await fn(); writes++;
    // 改单的接口都回传整单：只换掉这一单，不用全部重新下载；改完自己看不到这单了(换了业务员等)才整包刷新
    const i = r && r.id && r.values && r.logs && isRelated(r) ? state.orders.findIndex(o => o.id === r.id) : -1;
    if (i >= 0) { state.orders[i] = r; saveStateCache(); } else await refresh();
    render(); if (okMsg) toast(okMsg);
  }
  catch (e) { toast((e && e.error) || "操作失败"); }
}
