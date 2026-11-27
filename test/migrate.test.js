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

fs.rmSync(DATA_DIR, { recursive: true, force: true });
console.log(`\n结果：PASS ${pass}, FAIL ${fail}`);
process.exit(fail ? 1 : 0);
