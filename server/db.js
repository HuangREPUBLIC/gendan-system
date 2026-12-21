"use strict";
/* 数据层：Node 内置 node:sqlite。
 * users 账号 / settings 配置(JSON) / orders 订单(业务数据存 JSON)；时间统一用毫秒时间戳 */
const { DatabaseSync } = require("node:sqlite");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// 数据目录可用环境变量 DATA_DIR 指定
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, "daka.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_active ON users(phone) WHERE deleted = 0;
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    text TEXT NOT NULL,
    attachment TEXT,
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(from_user, to_user, created_at);
  CREATE INDEX IF NOT EXISTS idx_msg_unread ON messages(to_user, read_at);
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    season TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    order_id TEXT,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    read_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_notif_unread ON notifications(user_id, read_at);
  -- 推送订阅：一台设备一行，endpoint 唯一
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    ua TEXT,
    created_at INTEGER NOT NULL,
    last_ok_at INTEGER,
    fail_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
`);

const uid = () => crypto.randomBytes(9).toString("base64url");

function getSetting(key, fallback) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? JSON.parse(row.value) : fallback;
}
function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, JSON.stringify(value));
}

const DEFAULT_ROLES = [
  { k: "sales", label: "业务员", template: "sales", core: true },
  { k: "follower", label: "下厂员", template: "follower", core: true }
];
// 默认季节：去年到后年，SS/FW 各一个
function defaultSeasons() {
  let y;
  try { y = +new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", year: "numeric" }).format(new Date()); }
  catch (e) { y = new Date().getFullYear(); }
  const list = [];
  for (let yy = y - 1; yy <= y + 2; yy++) list.push("SS" + yy, "FW" + yy);
  return list;
}
function columnExists(table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col);
}

// 补上建表语句里没有、后来才加的列：新库、老库启动时都要跑，可重复运行
function ensureDefaults() {
  if (!columnExists("messages", "attachment")) {
    db.exec("ALTER TABLE messages ADD COLUMN attachment TEXT");
    console.log("[db] 已为 messages 表补上 attachment 列");
  }
  // 通知的结构化字段；老通知这几列为 NULL，前端退回纯文本
  if (!columnExists("notifications", "actor_name")) {
    db.exec("ALTER TABLE notifications ADD COLUMN actor_name TEXT");
    db.exec("ALTER TABLE notifications ADD COLUMN order_label TEXT");
    db.exec("ALTER TABLE notifications ADD COLUMN what TEXT");
    console.log("[db] 已为 notifications 表补上 actor_name/order_label/what 列");
  }
  // 同一人连续改同一单时合并成一条：actor_id 用来认人，merged 记合并了几次
  if (!columnExists("notifications", "actor_id")) {
    db.exec("ALTER TABLE notifications ADD COLUMN actor_id TEXT");
    db.exec("ALTER TABLE notifications ADD COLUMN merged INTEGER NOT NULL DEFAULT 1");
    console.log("[db] 已为 notifications 表补上 actor_id/merged 列");
  }
  // 个人看订单范围：NULL 跟随职位，own/all/factory 单独设置；factory 时 scope_factories 存工厂名单(JSON)
  if (!columnExists("users", "scope")) {
    db.exec("ALTER TABLE users ADD COLUMN scope TEXT");
    console.log("[db] 已为 users 表补上 scope 列");
  }
  if (!columnExists("users", "scope_factories")) {
    db.exec("ALTER TABLE users ADD COLUMN scope_factories TEXT");
    console.log("[db] 已为 users 表补上 scope_factories 列");
  }
  // 2026-12：发货日期可填多次(date→dates，老值转数组)；数量下面加「追加数量」
  const fields = getSetting("fields", null);
  const ship = fields && fields.production.find(f => f.k === "shipDate");
  if (ship && ship.type === "date") {
    ship.type = "dates";
    if (!allFieldsOf(fields).some(f => f.k === "qtyAdd")) {
      const sec = fields.order.some(f => f.k === "qty") ? fields.order : fields.production;
      sec.splice(sec.findIndex(f => f.k === "qty") + 1, 0, { k: "qtyAdd", label: "追加数量", type: "number" });
    }
    // 字段设置和订单数据一个事务里改：中途失败全回滚，下次启动重来
    const upd = db.prepare("UPDATE orders SET data = ? WHERE id = ?");
    const iso = x => { const m = String(x).trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/); return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : String(x); };
    db.exec("BEGIN");
    try {
      setSetting("fields", fields);
      for (const r of db.prepare("SELECT id, data FROM orders").all()) {
        let d; try { d = JSON.parse(r.data); } catch (e) { console.warn("[db] 订单数据坏了，跳过", r.id); continue; }
        const v = d.values || (d.values = {});
        if (Array.isArray(v.shipDate)) continue;
        v.shipDate = v.shipDate ? [iso(v.shipDate)] : [];
        upd.run(JSON.stringify(d), r.id);
      }
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    const dupRows = db.prepare("SELECT UPPER(TRIM(json_extract(data,'$.values.styleNo'))) n, COUNT(*) c FROM orders WHERE n <> '' GROUP BY n HAVING c > 1").all();
    if (dupRows.length) console.warn("[db] 已有重复货号（以后不能再新增重复的）：", dupRows.map(x => x.n).join("、"));
    console.log("[db] 发货日期已改成可填多次，已加「追加数量」");
  }
  ensureSubSeason();
}
const allFieldsOf = f => [...f.order, ...f.production];
// 2026-12：侧边栏的季节下面，每单还有自己的「订单季节」(特殊需求，如 EXTRA)，改它不会挪出所在季节。
// 已有的「FW2728 EXTRA」这类季节并进「FW2728」，原名记在订单的季节里。可重复运行
function ensureSubSeason() {
  const fields = getSetting("fields", null);
  if (fields && !allFieldsOf(fields).some(f => f.k === "subSeason")) {
    const i = fields.order.findIndex(f => f.k === "sales");
    fields.order.splice(i + 1, 0, { k: "subSeason", label: "季节", type: "select", options: [] });
    setSetting("fields", fields);
    console.log("[db] 订单明细加了「季节」(特殊需求)");
  }
  const seasons = getSetting("seasons", []);
  const spaced = seasons.filter(s => s.includes(" "));
  if (spaced.length) mergeSpacedSeasons(seasons, spaced);
  // 单子的季节改成下拉：选项在「表单配置」里加，已经用到的(如 FW2728 EXTRA)先放进去
  const f2 = getSetting("fields", null), sub = f2 && allFieldsOf(f2).find(f => f.k === "subSeason");
  if (sub && (sub.type === "text" || spaced.length)) {
    const used = db.prepare("SELECT DISTINCT TRIM(json_extract(data,'$.values.subSeason')) v FROM orders WHERE TRIM(COALESCE(json_extract(data,'$.values.subSeason'),'')) <> ''").all().map(r => r.v);
    Object.assign(sub, { type: "select", options: [...new Set([...(sub.options || []), ...used])] });
    setSetting("fields", f2);
    console.log("[db] 订单的「季节」改成下拉，选项：", sub.options.join("、") || "(无)");
  }
}
function mergeSpacedSeasons(seasons, spaced) {
  const upd = db.prepare("UPDATE orders SET season = ?, data = ? WHERE id = ?");
  db.exec("BEGIN");
  try {
    for (const name of spaced) {
      const base = name.split(" ")[0];
      for (const r of db.prepare("SELECT id, data FROM orders WHERE season = ?").all(name)) {
        let d; try { d = JSON.parse(r.data); } catch (e) { continue; }
        d.values = d.values || {};
        if (!String(d.values.subSeason || "").trim()) d.values.subSeason = name;
        upd.run(base, JSON.stringify(d), r.id);
      }
    }
    const next = [];
    for (const s of seasons) { const b = s.split(" ")[0]; if (!next.includes(b)) next.push(b); }
    setSetting("seasons", next);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  console.log("[db] 已把", spaced.join("、"), "并进对应季节，原名记在订单的季节里");
}

// 首次运行填充演示数据
function seedIfEmpty() {
  const n = db.prepare("SELECT COUNT(*) c FROM users").get().c;
  if (n > 0) return;

  const now = Date.now();
  const mkUser = (name, phone, role) => {
    const id = uid();
    db.prepare("INSERT INTO users(id,name,phone,password_hash,role,deleted,created_at) VALUES(?,?,?,?,?,0,?)")
      .run(id, name, phone, bcrypt.hashSync("123456", 10), role, now);
    return id;
  };
  const boss = mkUser("老板", "13800000000", "admin");
  const s1 = mkUser("陈晓芳", "13811112222", "sales");
  const s2 = mkUser("林志远", "13833334444", "sales");
  const f1 = mkUser("王建国", "13855556666", "follower");
  const f2 = mkUser("刘敏", "13877778888", "follower");
  const nameOf = { [boss]: "老板", [s1]: "陈晓芳", [s2]: "林志远", [f1]: "王建国", [f2]: "刘敏" };

  setSetting("roles", DEFAULT_ROLES);
  setSetting("factories", {
    fabric: ["恒信面料行", "锦源纺织"],
    emb: ["锦绣绣花厂", "华艺印花厂", "美达绣印"],
    prod: ["宏发制衣厂", "联诚服装厂", "永盛制衣"]
  });
  setSetting("seasons", defaultSeasons());
  setSetting("fields", {
    order: [
      { k: "sales", label: "业务员", type: "user-sales", core: true },
      { k: "subSeason", label: "季节", type: "select", options: [] },
      { k: "styleNo", label: "货号", type: "text" },
      { k: "img", label: "款式图", type: "image" },
      { k: "styleName", label: "款式名", type: "text" },
      { k: "style", label: "款式", type: "text" },
      { k: "qty", label: "数量", type: "number" },
      { k: "qtyAdd", label: "追加数量", type: "number" },
      { k: "desc", label: "款式描述", type: "textarea" },
      { k: "deadline", label: "订单交期", type: "date", quick: true, lock: false },
      { k: "fabricProg", label: "面料进度", type: "log" },
      { k: "embProg", label: "绣印进度", type: "log" },
      { k: "preSample", label: "产前样进度", type: "log" },
      { k: "factory", label: "服装工厂", type: "factory-prod" },
      { k: "fabricFactory1", label: "面料工厂1", type: "factory-fabric" },
      { k: "fabricFactory2", label: "面料工厂2", type: "factory-fabric" },
      { k: "embFactory", label: "绣花工厂", type: "factory-emb" },
      { k: "printFactory", label: "印花工厂", type: "factory-emb" }
    ],
    production: [
      { k: "follower", label: "下厂员", type: "user-follower", core: true },
      { k: "cutting", label: "裁剪进度", type: "log" },
      { k: "ironing", label: "整烫进度", type: "log" },
      { k: "packing", label: "包装进度", type: "log" },
      { k: "shipDate", label: "发货日期", type: "dates", quick: true, lock: true }
    ]
  });

  const T = (d, h, m) => new Date(2026, 6, d, h, m).getTime();
  const L = (by, d, h, m, text) => ({ id: uid(), by, byName: nameOf[by], t: T(d, h, m), text });
  const emptyLogs = () => ({ fabricProg: [], embProg: [], preSample: [], cutting: [], ironing: [], packing: [] });
  // 验货：业务员填发现问题，下厂员后续填整改情况
  const insp = (problemer, d, h, m, pairs) => ({
    id: uid(), t: T(d, h, m), by: problemer, byName: nameOf[problemer], photos: [],
    items: pairs.map(([fixer, problem, fix]) => ({
      id: uid(), problem, problemBy: problemer, problemByName: nameOf[problemer], problemAt: T(d, h, m),
      fix: fix || "", fixBy: fix ? fixer : null, fixByName: fix ? nameOf[fixer] : "",
      fixAt: fix ? T(d, h, m + 30) : null, notes: []
    }))
  });
  const insertOrder = (season, createdBy, values, logs, mainLog, subs, inspections, followIssues) => {
    db.prepare("INSERT INTO orders(id,season,created_by,created_at,updated_at,data) VALUES(?,?,?,?,?,?)")
      .run(uid(), season, createdBy, T(1, 9, 0), now,
        JSON.stringify({ values, logs: Object.assign(emptyLogs(), logs), mainLog, subs, inspections, followIssues }));
  };

  insertOrder("SS2027", s1,
    { sales: s1, styleNo: "SS27-T012", styleName: "女装印花短袖T恤", style: "圆领短袖", qty: "3200",
      desc: "32支精梳棉，前胸水浆印花，领口撞色包边", deadline: "2026-08-15", fabricFactory1: "恒信面料行",
      embFactory: "华艺印花厂", follower: f1, factory: "宏发制衣厂", shipDate: [] },
    { fabricProg: [L(s1, 8, 10, 20, "面料已下机染色，预计12日到仓"), L(f1, 13, 9, 5, "面料到仓 2860kg，已验布，色差合格")],
      embProg: [L(f1, 15, 14, 30, "印花版已确认，16日上机")],
      preSample: [L(f1, 5, 16, 0, "产前样已寄客户，等确认意见")],
      cutting: [L(f1, 17, 8, 40, "已开裁，2张裁床，预计19日裁完"), L(f1, 19, 17, 10, "裁剪完成，共3250件裁片，含备损")] },
    [L(f1, 19, 17, 30, "车缝上线2条，日产约400件")],
    [ { id: uid(), name: "加工点1（新星印花厂）", log: [L(f1, 18, 9, 0, "外发印花 800件，预计20日回厂")] } ],
    [ insp(s1, 18, 15, 0, [[f1, "首件肩缝有轻微起皱", "已调整缝纫机张力，返修3件后正常"]]) ],
    [ { id: uid(), by: s1, byName: "陈晓芳", t: T(16, 11, 20), text: "客户要求包装改用平铺装，每箱40件，已通知工厂", photos: [] } ]
  );

  insertOrder("SS2027", s2,
    { sales: s2, styleNo: "SS27-D031", styleName: "碎花吊带连衣裙", style: "连衣裙", qty: "1800",
      desc: "全棉印花梭织布，腰部松紧，裙摆压褶", deadline: "2026-08-28", fabricFactory1: "锦源纺织",
      embFactory: "美达绣印", follower: f2, factory: "联诚服装厂", shipDate: [] },
    { fabricProg: [L(s2, 14, 9, 30, "坯布已进印花厂，预计20日出成品布")],
      preSample: [L(f2, 17, 10, 15, "产前样制作中，预计21日完成")] },
    [], [], [], []
  );

  insertOrder("FW2026", s1,
    { sales: s1, styleNo: "FW26-J105", styleName: "男装连帽夹克", style: "夹克外套", qty: "2600",
      desc: "尼龙面料防泼水，前胸绣花logo，双层帽", deadline: "2026-07-30", fabricFactory1: "恒信面料行",
      embFactory: "锦绣绣花厂", follower: f1, factory: "永盛制衣", shipDate: ["2026-07-28"] },
    { fabricProg: [L(s1, 1, 10, 0, "面料6月28日已全部到仓")],
      embProg: [L(f1, 3, 15, 0, "绣花片已回厂，数量核对无误")],
      preSample: [L(f1, 2, 9, 0, "产前样客户已确认")],
      cutting: [L(f1, 6, 8, 30, "裁剪完成")],
      ironing: [L(f1, 16, 14, 0, "大烫进行中，已完成约60%"), L(f1, 19, 16, 40, "整烫全部完成")],
      packing: [L(f1, 19, 18, 0, "开始包装，预计22日完成，每箱30件")] },
    [L(f1, 10, 9, 0, "车缝完成，尾查中")],
    [ { id: uid(), name: "加工点1（汇丰加工厂）", log: [L(f1, 8, 9, 0, "800件已完成回厂")] } ],
    [ insp(s1, 12, 14, 0, [
        [f1, "拉链头个别拉合不顺", "供应商已换新拉链头，全检更换"],
        [f1, "帽绳长短不一约20件", "已返工统一长度"]
      ]) ],
    [ { id: uid(), by: boss, byName: "老板", t: T(13, 8, 50), text: "此单交期紧，包装完成后立即安排出货，物流已订", photos: [] } ]
  );

  console.log("[db] 已填充演示数据（管理员 13800000000 / 密码 123456）");
}

module.exports = { db, uid, getSetting, setSetting, seedIfEmpty, ensureDefaults, DATA_DIR, UPLOAD_DIR };
