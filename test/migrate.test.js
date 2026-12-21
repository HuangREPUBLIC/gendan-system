/** 升级测试：老库缺后来才加的列，启动时 ensureDefaults 要能补上，且可重复运行 */
const { spawnSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n); } };

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "daka-migrate-"));
const dbPath = path.join(__dirname, "..", "server", "db.js");

// 先按老版本的表结构建库(没有这些新列)，再走正常启动的 ensureDefaults，连跑两次
const r = spawnSync(process.execPath, ["-e", `
  const { DatabaseSync } = require("node:sqlite");
  const old = new DatabaseSync(${JSON.stringify(path.join(DATA_DIR, "daka.db"))});
  old.exec(\`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE messages (id TEXT PRIMARY KEY, from_user TEXT NOT NULL, to_user TEXT NOT NULL, text TEXT NOT NULL,
      created_at INTEGER NOT NULL, read_at INTEGER);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, order_id TEXT, text TEXT NOT NULL,
      created_at INTEGER NOT NULL, read_at INTEGER);
  \`);
  old.close();
  const d = require(${JSON.stringify(dbPath)});
  d.ensureDefaults();
  d.ensureDefaults();
  console.log(JSON.stringify(Object.fromEntries(["users", "notifications", "messages"].map(t =>
    [t, d.db.prepare("PRAGMA table_info(" + t + ")").all().map(c => c.name)]))));
`], { encoding: "utf8", env: Object.assign({}, process.env, { DATA_DIR }) });
ok(r.status === 0, "老库补列连跑两次都不报错(幂等)");
const cols = JSON.parse(r.stdout.trim().split("\n").pop() || "{}");
const has = (t, names) => names.every(c => (cols[t] || []).includes(c));
ok(has("users", ["scope", "scope_factories"]), "users 表补上 scope / scope_factories 列");
ok(has("notifications", ["actor_name", "order_label", "what", "actor_id", "merged"]), "notifications 表补上 actor_name / order_label / what / actor_id / merged 列");
ok(has("messages", ["attachment"]), "messages 表补上 attachment 列");

// 2026-12 数据升级：发货日期转数组、加追加数量/季节字段、「FW2728 EXTRA」并进「FW2728」，连跑两次结果不变
const DIR2 = fs.mkdtempSync(path.join(os.tmpdir(), "daka-migrate2-"));
const r2 = spawnSync(process.execPath, ["-e", `
  const d = require(${JSON.stringify(dbPath)});
  d.setSetting("fields", { order: [{ k: "sales", label: "业务员", type: "user-sales", core: true }, { k: "styleNo", label: "货号", type: "text" }, { k: "qty", label: "数量", type: "number" }],
    production: [{ k: "shipDate", label: "发货日期", type: "date", quick: true, lock: true }] });
  d.setSetting("seasons", ["SS2027", "FW2728 EXTRA"]);
  const ins = d.db.prepare("INSERT INTO orders(id,season,created_by,created_at,updated_at,data) VALUES(?,?,?,?,?,?)");
  ins.run("a", "FW2728 EXTRA", "u", 1, 1, JSON.stringify({ values: { styleNo: "X1", shipDate: "2026/7/28" } }));
  ins.run("b", "SS2027", "u", 1, 1, JSON.stringify({ values: { styleNo: "X2", shipDate: "" } }));
  d.ensureDefaults(); d.ensureDefaults();
  const o = id => { const r = d.db.prepare("SELECT season, data FROM orders WHERE id = ?").get(id); return { season: r.season, values: JSON.parse(r.data).values }; };
  console.log(JSON.stringify({ fields: d.getSetting("fields"), seasons: d.getSetting("seasons"), a: o("a"), b: o("b") }));
`], { encoding: "utf8", env: Object.assign({}, process.env, { DATA_DIR: DIR2 }) });
ok(r2.status === 0, "12 月数据升级连跑两次不报错" + (r2.status ? "：" + r2.stderr.slice(-300) : ""));
const m = JSON.parse(r2.stdout.trim().split("\n").pop() || "{}");
const fk = (m.fields ? [...m.fields.order, ...m.fields.production] : []);
ok(fk.find(f => f.k === "shipDate").type === "dates" && fk.findIndex(f => f.k === "qtyAdd") === fk.findIndex(f => f.k === "qty") + 1, "发货日期改成可填多次，追加数量紧跟数量");
ok(fk.filter(f => f.k === "subSeason").length === 1 && fk.find(f => f.k === "subSeason").label === "季节"
  && fk.find(f => f.k === "subSeason").type === "select" && fk.find(f => f.k === "subSeason").options.join() === "FW2728 EXTRA", "加了一次每单自己的「季节」下拉，已用到的 FW2728 EXTRA 进了选项");
ok(m.a.season === "FW2728" && m.a.values.subSeason === "FW2728 EXTRA" && m.a.values.shipDate.join() === "2026-07-28", "EXTRA 的单并进 FW2728，原名记在单子的季节里，老发货日期转成标准格式");
ok(Array.isArray(m.b.values.shipDate) && !m.b.values.shipDate.length && m.seasons.join() === "SS2027,FW2728", "空发货日期变空数组；季节列表只剩 SS2027、FW2728");
fs.rmSync(DIR2, { recursive: true, force: true });

fs.rmSync(DATA_DIR, { recursive: true, force: true });
console.log(`\n结果：PASS ${pass}, FAIL ${fail}`);
process.exit(fail ? 1 : 0);
