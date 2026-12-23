const BASE = (process.env.BASE_URL || "http://localhost:3000") + "/api";
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("PASS " + n); } else { fail++; console.log("FAIL " + n); } };
async function call(method, path, token, body) {
  const h = { "Content-Type": "application/json" };
  if (token) h.Authorization = "Bearer " + token;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}
(async () => {
  // login wrong
  ok((await call("POST", "/login", null, { phone: "13800000000", password: "x" })).status === 400, "错误密码拒绝");
  // admin login
  const adm = await call("POST", "/login", null, { phone: "13800000000", password: "123456" });
  ok(adm.status === 200 && adm.j.token, "管理员登录");
  const aT = adm.j.token, aId = adm.j.user.id;
  // bootstrap
  const boot = await call("GET", "/bootstrap", aT);
  ok(boot.status === 200 && boot.j.orders.length === 3 && boot.j.users.length === 5, "bootstrap 返回订单与用户");
  ok(boot.j.me.role === "admin", "me 是管理员");
  const orders = boot.j.orders, users = boot.j.users;
  const o1 = orders.find(o => o.values.styleNo === "SS27-T012");
  const wang = users.find(u => u.name === "王建国"), liu = users.find(u => u.name === "刘敏"), chen = users.find(u => u.name === "陈晓芳");

  // sales / follower login
  const sT = (await call("POST", "/login", null, { phone: "13811112222", password: "123456" })).j.token; // 陈晓芳(o1 业务员)
  const wT = (await call("POST", "/login", null, { phone: "13855556666", password: "123456" })).j.token; // 王建国(o1 下厂员)
  const fT = (await call("POST", "/login", null, { phone: "13877778888", password: "123456" })).j.token; // 刘敏(负责 o2，跟 o1 无关)

  // 谁负责的内容谁有权限：跟 o1 无关的下厂员不能在 o1 上打卡
  ok((await call("POST", `/orders/${o1.id}/logs`, fT, { key: "cutting", text: "非本单下厂员打卡" })).status === 403, "跟本单无关的下厂员不能在此订单打卡");
  // 本单负责下厂员(王建国)能打卡
  ok((await call("POST", `/orders/${o1.id}/logs`, wT, { key: "cutting", text: "本单下厂员打卡" })).status === 200, "本单负责下厂员能打卡");
  // admin can log
  const al = await call("POST", `/orders/${o1.id}/logs`, aT, { key: "cutting", text: "管理员打卡测试" });
  ok(al.status === 200 && al.j.logs.cutting.some(e => e.text === "管理员打卡测试" && e.byName === "老板"), "管理员打卡并自动记名");
  // 业务员(陈晓芳 创建 o1) 只能碰"一、订单明细"，"二、生产明细"不行；下厂员反过来
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "fabricProg", text: "业务员更新面料" })).status === 200, "业务员更新订单明细(一)进度");
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "ironing", text: "业务员想打卡生产明细" })).status === 403, "业务员不能在生产明细(二)打卡");
  ok((await call("POST", `/orders/${o1.id}/logs`, wT, { key: "fabricProg", text: "下厂员想打卡订单明细" })).status === 403, "本单负责下厂员不能在订单明细(一)打卡");
  // 产前样是业务员跟客户确认的环节，归业务员管：字段从「二、生产明细」挪到「一、订单明细」的
  // 绣印进度后面，业务员由此天然拿到打卡权，能及时更新确认结果
  const fieldsNow = (await call("GET", "/bootstrap", aT)).j.fields;
  ok(fieldsNow.order.some(f => f.k === "preSample") && !fieldsNow.production.some(f => f.k === "preSample"),
    "产前样进度已归入「一、订单明细」");
  ok(fieldsNow.order.findIndex(f => f.k === "preSample") === fieldsNow.order.findIndex(f => f.k === "embProg") + 1,
    "产前样进度紧跟在绣印进度后面");
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "preSample", text: "业务员更新产前样" })).status === 200,
    "本单业务员能在产前样进度打卡");
  ok((await call("POST", `/orders/${o1.id}/logs`, wT, { key: "preSample", text: "下厂员想打卡产前样" })).status === 403,
    "产前样归业务员管，下厂员不能在这里打卡");
  ok((await call("POST", `/orders/${o1.id}/logs`, fT, { key: "preSample", text: "无关的人想打卡" })).status === 403,
    "跟本单无关的人不能在产前样进度打卡");
  // 历史记录不会因为字段换板块而丢失（演示数据里本来就有产前样打卡记录）
  ok((await call("GET", `/orders/${o1.id}`, sT)).j.logs.preSample.length >= 1, "产前样的历史打卡记录仍在");
  // sales edit "一、订单明细"(含指定下厂员) ok，改"二、生产明细"其它内容不行；下厂员反过来，
  // 但下厂员不能自己改派"下厂员"这个字段(那算业务员管的事)；跟本单无关的下厂员两边都不行
  ok((await call("PATCH", `/orders/${o1.id}`, sT, { values: { desc: "改过的款式描述" } })).status === 200, "业务员改自己订单「一、订单明细」");
  ok((await call("PATCH", `/orders/${o1.id}`, sT, { values: { follower: wang.id } })).status === 200, "业务员能指定/改派下厂员(算「一、订单明细」的内容)");
  ok((await call("POST", `/orders/${o1.id}/subs`, sT, { name: "业务员想加加工点" })).status === 403, "业务员不能改「二、生产明细」的其它内容(比如加工点)");
  ok((await call("PATCH", `/orders/${o1.id}`, fT, { values: { desc: "x" } })).status === 403, "跟本单无关的下厂员不能改基本信息");
  ok((await call("PATCH", `/orders/${o1.id}`, wT, { values: { desc: "王建国想改订单明细" } })).status === 403, "本单负责下厂员不能改「一、订单明细」");
  ok((await call("PATCH", `/orders/${o1.id}`, wT, { values: { shipDate: "2026-09-20" } })).status === 200, "本单负责下厂员能改「二、生产明细」的内容(比如发货日期)");
  ok((await call("PATCH", `/orders/${o1.id}`, wT, { values: { follower: wang.id } })).status === 403, "下厂员不能自己改派「下厂员」这个字段，那算业务员管的事");

  // 订单列表可见范围：业务员/下厂员只看跟自己相关的，主管/管理员不受限
  const sList = (await call("GET", "/orders", sT)).j;
  ok(sList.every(o => o.values.sales === chen.id || o.createdBy === chen.id), "业务员的订单列表里都是自己相关的订单");
  const fList = (await call("GET", "/orders", fT)).j;
  ok(!fList.some(o => o.id === o1.id), "跟 o1 无关的下厂员，订单列表里看不到 o1");
  ok((await call("GET", `/orders/${o1.id}`, fT)).status === 403, "跟本单无关的下厂员不能直接查看这单详情");
  ok((await call("GET", `/orders/${o1.id}`, sT)).status === 200, "本单业务员能查看订单详情");
  ok((await call("GET", "/orders", aT)).j.length === (await call("GET", "/bootstrap", aT)).j.orders.length, "管理员的订单列表不受限，跟 bootstrap 全量一致");

  // create order: 任意登录用户仍可建单(建单后自己就是负责人)
  ok((await call("POST", "/orders", fT, { season: "SS2027", values: { styleNo: "X" } })).status === 200, "下厂员能建单");
  const co = await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "NEW-1", styleName: "新单" } });
  ok(co.status === 200 && co.j.values.sales === chen.id, "业务员建单并自动带上自己");

  // import
  const imp = await call("POST", "/orders/import", sT, { orders: [
    { season: "SS2027", values: { styleNo: "IMP-1", styleName: "导入甲", follower: wang.id } },
    { season: "SS2027", values: {} } ] });
  ok(imp.status === 200 && imp.j.imported === 1, "批量导入跳过空单");

  // ROLE CHANGE: admin can change others (王建国 follower -> sales), NOT self
  ok((await call("PATCH", `/users/${aId}`, aT, { role: "follower" })).status === 400, "不能改自己的职位");
  const rc = await call("PATCH", `/users/${wang.id}`, aT, { role: "sales" });
  ok(rc.status === 200 && rc.j.role === "sales", "管理员下拉改他人职位(下厂员→业务员)");
  await call("PATCH", `/users/${wang.id}`, aT, { role: "follower" }); // 改回
  // non-admin cannot change roles
  ok((await call("PATCH", `/users/${liu.id}`, sT, { role: "sales" })).status === 403, "业务员不能改职位");

  // user delete: cannot self, cannot admin; can others
  ok((await call("DELETE", `/users/${aId}`, aT)).status === 400, "不能删除自己");
  const newU = await call("POST", "/users", aT, { name: "临时工", phone: "13900008888", role: "follower" });
  ok(newU.status === 200, "创建员工");
  ok((await call("DELETE", `/users/${newU.j.id}`, aT)).status === 200, "删除员工(软删)");
  ok((await call("POST", "/login", null, { phone: "13900008888", password: "123456" })).status === 400, "被删员工无法登录");

  // custom field
  const cf = await call("POST", "/fields", aT, { section: "production", label: "吊牌进度", type: "log" });
  ok(cf.status === 200 && cf.j.production.some(f => f.label === "吊牌进度"), "新增自定义打卡字段");
  ok((await call("POST", "/fields", aT, { section: "production", label: "吊牌进度", type: "log" })).status === 400, "同名字段不能重复添加");
  ok((await call("POST", "/fields", aT, { section: "order", label: "乱写类型", type: "hack" })).status === 400, "不认识的字段类型不能添加");
  ok((await call("POST", "/fields", aT, { section: "order", label: "空选项", type: "multiselect", options: [] })).status === 400, "下拉多选必须填选项");
  const ms = await call("POST", "/fields", aT, { section: "order", label: "洗水方式", type: "multiselect", options: ["酵洗", "石洗", "酵洗"] });
  ok(ms.status === 200 && ms.j.order.find(f => f.label === "洗水方式").options.join() === "酵洗,石洗", "新增下拉多选字段，重复选项自动去掉");

  // 文本字段改成「选人：员工」：已填的姓名换成员工 id，名单外的原样保留
  const pm = (await call("POST", "/fields", aT, { section: "order", label: "打版师", type: "text" })).j.order.find(f => f.label === "打版师");
  ok((await call("PATCH", `/orders/${o1.id}`, aT, { values: { [pm.k]: "王建国" } })).status === 200, "文本类型的打版师先填姓名");
  const pr = await call("PATCH", `/fields/order/${pm.k}`, aT, { type: "user-staff" });
  ok(pr.status === 200 && pr.j.order.find(f => f.k === pm.k).type === "user-staff", "打版师字段改成「选人：员工」");
  ok((await call("GET", `/orders/${o1.id}`, aT)).j.values[pm.k] === wang.id, "改类型后，订单里的姓名自动换成员工 id");
  ok((await call("PATCH", `/fields/order/${pm.k}`, aT, { type: "log" })).status === 400, "普通字段不能改成进度打卡");
  const mv = await call("PATCH", `/fields/order/${pm.k}`, aT, { after: "sales" });
  ok(mv.status === 200 && mv.j.order[1].k === pm.k && mv.j.order[0].k === "sales", "打版师可以挪到业务员下面");
  ok((await call("PATCH", `/fields/order/${pm.k}`, aT, { after: "nope" })).status === 400, "放到不存在的字段后面会被拒绝");
  ok((await call("PATCH", `/fields/order/${pm.k}`, sT, { type: "text" })).status === 403, "非管理员不能改字段");
  ok((await call("PATCH", "/fields/order/sales", aT, { type: "text" })).status === 400, "核心字段不能改类型");
  await call("DELETE", `/fields/order/${pm.k}`, aT);

  // inspection + follow
  ok((await call("POST", `/orders/${o1.id}/inspections`, aT, { problems: ["P"] })).status === 200, "新增验货记录(业务员/管理员创建)");
  ok((await call("POST", `/orders/${o1.id}/follow`, aT, { text: "跟单问题测试" })).status === 200, "新增跟单问题");

  // ---- 照片 ----
  // 打卡带照片，且恶意/外部 URL 被过滤，只留 /uploads/ 路径
  const lp = await call("POST", `/orders/${o1.id}/logs`, aT, { key: "cutting", text: "带图打卡",
    photos: ["/uploads/a1.jpg", "javascript:alert(1)", "https://evil.com/x.jpg", "/uploads/a2.jpg"] });
  const cutE = lp.j.logs.cutting.find(e => e.text === "带图打卡");
  ok(lp.status === 200 && cutE.photos.length === 2 && cutE.photos[0] === "/uploads/a1.jpg", "打卡照片保存且只留 /uploads/ 路径");
  // 只发照片、不写字也可以
  ok((await call("POST", `/orders/${o1.id}/logs`, aT, { key: "cutting", text: "", photos: ["/uploads/only.jpg"] })).status === 200, "只发照片也能打卡");
  // 文字和照片都空则拒绝
  ok((await call("POST", `/orders/${o1.id}/logs`, aT, { key: "cutting", text: "", photos: [] })).status === 400, "文字照片都空被拒");
  // 编辑打卡只改文字，照片保留
  const eid = cutE.id;
  const ed = await call("PATCH", `/orders/${o1.id}/logs/cutting/${eid}`, aT, { text: "改了字" });
  const cutE2 = ed.j.logs.cutting.find(e => e.id === eid);
  ok(ed.status === 200 && cutE2.text === "改了字" && cutE2.photos.length === 2, "编辑打卡改字不丢照片");
  // 验货带照片；只发照片、不写发现问题也行
  ok((await call("POST", `/orders/${o1.id}/inspections`, aT, { problems: [], photos: ["/uploads/insp.jpg"] })).status === 200, "验货只加照片也能存");
  const ins = await call("GET", `/orders/${o1.id}`, aT);
  ok(ins.j.inspections.some(g => (g.photos || []).includes("/uploads/insp.jpg") && g.items.length === 0), "验货照片已保存(无问题条目)");
  // 跟单带照片
  const fl = await call("POST", `/orders/${o1.id}/follow`, aT, { text: "带图跟单", photos: ["/uploads/f1.jpg"] });
  ok(fl.status === 200 && fl.j.followIssues.some(e => e.text === "带图跟单" && (e.photos || []).includes("/uploads/f1.jpg")), "跟单照片已保存");
  // 已有记录的照片可以增删：打卡、验货、跟单小结
  const ph = await call("PATCH", `/orders/${o1.id}/logs/cutting/${eid}`, aT, { text: "改了字", photos: ["/uploads/a.jpg", "/uploads/new.jpg"] });
  ok(ph.j.logs.cutting.find(e => e.id === eid).photos.join() === "/uploads/a.jpg,/uploads/new.jpg", "打卡记录能删掉一张、再加一张照片");
  const inspG = ins.j.inspections.find(g => (g.photos || []).includes("/uploads/insp.jpg"));
  ok((await call("PATCH", `/orders/${o1.id}/inspections/${inspG.id}`, aT, { photos: [] })).status === 400, "没有问题条目的验货不能把照片删光");
  const ip = await call("PATCH", `/orders/${o1.id}/inspections/${inspG.id}`, aT, { photos: ["/uploads/insp2.jpg"] });
  ok(ip.status === 200 && ip.j.inspections.find(g => g.id === inspG.id).photos.join() === "/uploads/insp2.jpg", "验货照片可以替换");
  const flE = fl.j.followIssues.find(e => e.text === "带图跟单");
  ok((await call("PATCH", `/orders/${o1.id}/follow/${flE.id}`, fT, { text: "x" })).status === 403, "无关的人不能改别人的跟单小结");
  const fp = await call("PATCH", `/orders/${o1.id}/follow/${flE.id}`, aT, { text: "改过的跟单", photos: [] });
  ok(fp.status === 200 && fp.j.followIssues.find(e => e.id === flE.id).photos.length === 0, "跟单小结的文字和照片都能改");
  // 款式图多图相册
  const alb = await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "ALB-1", img: ["/uploads/p1.jpg", "/uploads/p2.jpg", "/uploads/p3.jpg"] } });
  ok(alb.status === 200 && Array.isArray(alb.j.values.img) && alb.j.values.img.length === 3, "款式图可存多张");

  // export xlsx (admin only)，导出全部内容(订单基本信息/生产进度/验货问题/跟单小结)，可按季节筛选
  // 跟页面同一条路：先取一次性下载链接，再下载
  const exportFile = async (token, season) => {
    const t = await call("POST", "/export/ticket", token, { season });
    return t.status === 200 ? fetch(BASE.replace(/\/api$/, "") + t.j.url) : { status: t.status };
  };
  const exp = await exportFile(aT);
  const buf = Buffer.from(await exp.arrayBuffer());
  ok(exp.status === 200 && buf.slice(0, 2).toString() === "PK" && buf.length > 500, "导出真实 .xlsx (PK 头)");
  ok((await exportFile(sT)).status === 403, "非管理员不能导出");
  const XLSX = require("xlsx");
  const wb = XLSX.read(buf, { type: "buffer" });
  ok(["订单基本信息", "生产进度", "验货问题", "跟单小结"].every(n => wb.SheetNames.includes(n)), "导出含四个分表：基本信息/生产进度/验货问题/跟单小结");
  const baseHeader = XLSX.utils.sheet_to_json(wb.Sheets["订单基本信息"], { header: 1 })[0];
  ok(baseHeader.filter(h => h === "货号").length === 1, "「订单基本信息」表头里「货号」不重复出现两次");
  ok(baseHeader.includes("发货日期"), "「订单基本信息」表头包含发货日期字段");
  const inspSheet = XLSX.utils.sheet_to_json(wb.Sheets["验货问题"]);
  ok(inspSheet.some(r => r["发现问题"] === "首件肩缝有轻微起皱"), "验货问题表含发现问题内容");
  // 按季节筛选导出
  const expFiltered = await exportFile(aT, o1.season);
  const wbF = XLSX.read(Buffer.from(await expFiltered.arrayBuffer()), { type: "buffer" });
  const baseRows = XLSX.utils.sheet_to_json(wbF.Sheets["订单基本信息"]);
  ok(baseRows.length > 0 && baseRows.every(r => r["季节"] === o1.season), "按季节筛选导出后只含该季节的订单");
  const noMatch = await exportFile(aT, "不存在的季节XYZ");
  const wbEmpty = XLSX.read(Buffer.from(await noMatch.arrayBuffer()), { type: "buffer" });
  ok(XLSX.utils.sheet_to_json(wbEmpty.Sheets["订单基本信息"]).length === 0, "筛选不存在的季节时导出为空");

  // ---- 导出真正嵌入图片(款式图 + 打卡/验货/跟单照片)，而不是"（有图）"文字或裸链接 ----
  const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const fd = new FormData();
  fd.append("image", new Blob([pngBytes], { type: "image/png" }), "test.png");
  const upRes = await fetch(BASE + "/upload", { method: "POST", headers: { Authorization: "Bearer " + aT }, body: fd });
  const upJ = await upRes.json();
  ok(upRes.status === 200 && upJ.url, "上传测试图片成功(供嵌图测试用)");

  // ---- 列表小图：浏览器缩好传上来，放在原图旁边 ----
  const upName = upJ.url.split("/").pop(), jpg = n => Buffer.from([0xff, 0xd8, 0xff, n]);
  const putThumb = async (name, body, tok = aT, type = "image/jpeg") => (await fetch(BASE + "/upload/thumb/" + name,
    { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": type }, body })).status;
  const getThumb = () => fetch(new URL(upJ.url + ".t.jpg", BASE));
  ok((await getThumb()).status === 404, "还没有小图时返回 404，页面会改用原图");
  ok(await putThumb(upName, jpg(1), "bad") === 401 && await putThumb("no-such.jpg", jpg(1)) === 404
    && await putThumb(upName, Buffer.from("<html>")) === 400 && await putThumb("..%2Fdaka.db", jpg(1)) === 400
    && await putThumb(upName, jpg(1), aT, "text/plain") === 400 && await putThumb(upName, Buffer.alloc(300 * 1024, 0xff)) === 413,
    "没登录、原图不存在、不是 JPG、路径乱写、太大的小图都不收");
  ok(await putThumb(upName, jpg(1)) === 200 && await putThumb(upName, jpg(2)) === 200
    && Buffer.from(await (await getThumb()).arrayBuffer()).equals(jpg(1)), "小图存好就能取到，已有的不会被覆盖");
  ok(await putThumb(upName + ".t.jpg", jpg(1)) === 400, "不会给小图再做小图");

  const imgOrder = await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "IMGTEST-1", img: [upJ.url] } });
  ok(imgOrder.status === 200, "创建带款式图的测试订单");
  const mlog = await call("POST", `/orders/${imgOrder.j.id}/logs`, aT,
    { key: "mainLog", text: "嵌图测试打卡", process: "车缝", workers: "5", estDone: "2026-08-01", photos: [upJ.url] });
  ok(mlog.status === 200, "本厂打卡带照片(供嵌图测试用)");

  const exp2 = await exportFile(aT);
  const buf2 = Buffer.from(await exp2.arrayBuffer());
  const AdmZip = require("adm-zip");
  const zip2 = new AdmZip(buf2);
  ok(!!zip2.getEntry("xl/drawings/drawing1.xml"), "「订单基本信息」表已嵌入款式图 drawing");
  ok(!!zip2.getEntry("xl/drawings/drawing2.xml"), "「生产进度」表已嵌入打卡照片 drawing");
  ok(zip2.getEntry("[Content_Types].xml").getData().toString("utf8").includes("drawing+xml"), "[Content_Types].xml 已声明 drawing 部件类型");
  const mediaEntries = zip2.getEntries().filter(e => e.entryName.startsWith("xl/media/"));
  ok(mediaEntries.length > 0, "xlsx 内含真实图片文件(xl/media)");
  ok(mediaEntries.some(e => e.getData().length === pngBytes.length), "嵌入的图片字节数与原图一致(未损坏)");

  const wb2 = XLSX.read(buf2, { type: "buffer" });
  const rows1raw = XLSX.utils.sheet_to_json(wb2.Sheets["订单基本信息"], { header: 1 });
  const styleRowIdx = rows1raw.findIndex(r => r[1] === "IMGTEST-1");
  ok(styleRowIdx > 0, "「订单基本信息」表能找到测试订单这一行");
  ok(!(rows1raw[styleRowIdx] || []).includes("（有图）"), "款式图列不再是「（有图）」占位文字");
  const drawing1Xml = zip2.getEntry("xl/drawings/drawing1.xml").getData().toString("utf8");
  ok(drawing1Xml.includes(`<xdr:row>${styleRowIdx}</xdr:row>`), "款式图图片锚定在测试订单所在的正确行");

  const rows2raw = XLSX.utils.sheet_to_json(wb2.Sheets["生产进度"], { header: 1 });
  const logRowIdx = rows2raw.findIndex(r => r[6] === "嵌图测试打卡");
  ok(logRowIdx > 0, "「生产进度」表能找到测试打卡这一行");
  ok(!(rows2raw[logRowIdx] || []).some(c => String(c || "").startsWith("/uploads/")), "打卡照片列不再是裸链接文字");
  const drawing2Xml = zip2.getEntry("xl/drawings/drawing2.xml").getData().toString("utf8");
  ok(drawing2Xml.includes(`<xdr:row>${logRowIdx}</xdr:row>`), "打卡照片图片锚定在测试打卡所在的正确行");

  // ---- 导入解析：WPS 导出的表格 !ref(声明的数据范围) 经常比实际数据大很多(最坏到 100 多万行)，
  // 之前会照着声明的范围去读，哪怕实际只有两三行数据，也要同步遍历上百万个空单元格，实测能卡住服务器 20+ 秒。
  // 现在改成按实际有数据的单元格收紧范围，这里验证：哪怕文件自己声明了一个夸张的大范围，解析也应该又快又准 ----
  const bigRangeWs = XLSX.utils.aoa_to_sheet([["货号", "款式名"], ["WPSBIG-1", "夸张范围测试款"], ["WPSBIG-2", "夸张范围测试款2"]]);
  bigRangeWs["!ref"] = "A1:AZ1048576"; // 模拟 WPS 留下的夸张 !ref，实际只有 3 行数据
  const bigRangeWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bigRangeWb, bigRangeWs, "Sheet1");
  const bigRangeBuf = XLSX.write(bigRangeWb, { type: "buffer", bookType: "xlsx" });
  // Node fetch(undici) 在这个测试文件跑到第60多个请求时，偶尔会复用一个已经失效的 keep-alive 连接导致 EPIPE/ECONNRESET，
  // 跟服务端逻辑无关(同样的请求用 curl/全新连接怎么测都是秒回、结果正确)，这里多重试几次、间隔一下再试，规避这个客户端连接池问题
  const tBig0 = Date.now();
  let bigRes;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const fdBig = new FormData();
      fdBig.append("file", new Blob([bigRangeBuf]), "big-range.xlsx");
      bigRes = await fetch(BASE + "/import/parse", { method: "POST", headers: { Authorization: "Bearer " + aT }, body: fdBig });
      break;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise(r => setTimeout(r, 200));
    }
  }
  const bigJ = await bigRes.json();
  const bigElapsed = Date.now() - tBig0;
  ok(bigRes.status === 200, "!ref 声明范围夸张的表格也能正常解析");
  ok(bigJ.rows && bigJ.rows.length === 3, "解析结果只有实际的3行数据，没有把上百万空行也读进来(表头+2行)");
  ok(bigElapsed < 5000, `!ref 夸张的表格解析耗时应该在几毫秒到几百毫秒级别，不应该卡住几十秒(实际耗时 ${bigElapsed}ms)`);

  // ---- 主管权限模板：能管理所有订单，不受"谁负责的内容谁有权限"限制 ----
  ok((await call("POST", "/roles", aT, { label: "测试业务员职位", template: "sales" })).status === 200, "可以创建业务员模板的职位");
  const supRoleResp = await call("POST", "/roles", aT, { label: "测试主管职位", template: "supervisor" });
  ok(supRoleResp.status === 200, "可以创建「主管权限」模板的职位");
  const supRoleK = supRoleResp.j.find(r => r.label === "测试主管职位").k;
  ok((await call("POST", `/orders/${o1.id}/logs`, fT, { key: "cutting", text: "还是下厂员模板" })).status === 403,
    "还是普通下厂员模板时，刘敏只能管自己负责的订单");
  await call("PATCH", `/users/${liu.id}`, aT, { role: supRoleK }); // 刘敏(fT)临时改成「主管权限」模板
  ok((await call("POST", `/orders/${o1.id}/logs`, fT, { key: "cutting", text: "主管模板打卡" })).status === 200,
    "改成「主管权限」模板后，能在任何订单上添加内容(打卡)");
  const othersLog = al.j.logs.cutting.find(e => e.text === "管理员打卡测试");
  ok((await call("PATCH", `/orders/${o1.id}/logs/cutting/${othersLog.id}`, fT, { text: "主管改的" })).status === 200,
    "主管权限能修改任何人的记录");
  ok((await call("DELETE", `/orders/${o1.id}/logs/cutting/${othersLog.id}`, fT)).status === 200,
    "主管权限能删除任何人的记录");

  // ---- 发货日期锁定：一旦填写，只锁这一个字段(除管理员外谁都不能再改)，订单其它内容不受影响 ----
  const lockOrder = await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "LOCK-1", styleName: "锁定测试" } });
  ok(lockOrder.status === 200, "创建锁定测试订单");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: "2026-09-01" } })).status === 200, "业务员(自己的单)未锁定时能设置发货日期，同时把订单锁定(供下面几条锁定测试用)");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { desc: "锁定后想改" } })).status === 200, "发货日期锁定不影响本单业务员改「一、订单明细」其它内容");
  ok((await call("POST", `/orders/${lockOrder.j.id}/logs`, fT, { key: "cutting", text: "主管仍能打卡" })).status === 200, "发货日期锁定不影响主管在此订单打卡");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: "2026-09-05" } })).status === 403, "发货日期锁定后，业务员还是不能再改发货日期");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: "" } })).status === 403, "发货日期锁定后，业务员不能清空发货日期(只有主管/管理员能清空/改)");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, fT, { values: { shipDate: "2026-09-06" } })).status === 200, "发货日期锁定后，主管能直接改成新日期(避免误触)");
  ok((await call("GET", `/orders/${lockOrder.j.id}`, sT)).j.values.shipDate.join() === "2026-09-06", "主管改的新日期确实生效了");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, fT, { values: { shipDate: "" } })).status === 200, "主管也能把它清空撤销");
  ok((await call("GET", `/orders/${lockOrder.j.id}`, sT)).j.values.shipDate.length === 0, "清空后发货日期确实是空的");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: "2026-09-08" } })).status === 200, "清空后重新解锁，业务员能再次设置发货日期");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, aT, { values: { desc: "管理员改的" } })).status === 200, "管理员仍能修改已锁定订单的其它内容");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, aT, { values: { shipDate: "2026-09-10" } })).status === 200, "管理员仍能修改已锁定的发货日期本身");

  // ---- 发货日期可以填多次：谁有权都能往后加，删/改已有的只有管理员或主管 ----
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: ["2026-09-10", "2026-09-20"] } })).status === 200, "业务员能追加第二次发货日期");
  ok((await call("GET", `/orders/${lockOrder.j.id}`, sT)).j.values.shipDate.join() === "2026-09-10,2026-09-20", "两次发货日期都存下来了");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { shipDate: ["2026-09-20"] } })).status === 403, "业务员不能删掉已有的发货日期");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, fT, { values: { shipDate: ["2026-09-20"] } })).status === 200, "主管能删掉一次发货日期");

  // ---- 货号全系统不能重复(不分大小写)：新建、导入、改货号都拦 ----
  ok((await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: " lock-1 " } })).status === 409, "同一季节不能新建同货号(不分大小写、去空格)");
  ok((await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "LOCK-1", subSeason: "EXTRA" } })).status === 200, "同款翻单：同季节里填了别的季节(EXTRA)就能再出现");
  ok((await call("POST", "/orders", sT, { season: "FW2027", values: { styleNo: "LOCK-1" } })).status === 200, "别的季节可以有同货号");
  ok((await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "LOCK-1", subSeason: "SS2027" } })).status === 409, "单子的季节填成所在季节，等于没填，照样算重复");
  const impDup = await call("POST", "/orders/import", sT, { orders: [{ season: "SS2027", values: { styleNo: "DUP-A" } }, { season: "SS2027", values: { styleNo: "dup-a" } }] });
  ok(impDup.status === 409 && impDup.j.duplicates.length === 1, "导入表里自己重复的货号被拦下并列出");
  ok((await call("POST", "/orders/import", sT, { orders: [{ season: "SS2027", values: { styleNo: "NEW-OK" } }, { season: "SS2027", values: { styleNo: "LOCK-1" } }] })).status === 409, "导入跟已有订单重复的货号整批不导");
  ok(!(await call("GET", "/bootstrap", aT)).j.orders.some(o => o.values.styleNo === "NEW-OK"), "有重复时一单都没导进去");
  const other = await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "LOCK-2" } });
  ok((await call("PATCH", `/orders/${other.j.id}`, sT, { values: { styleNo: "LOCK-1" } })).status === 409, "把货号改成别的单已有的也不行");
  ok((await call("PATCH", `/orders/${other.j.id}`, sT, { values: { styleNo: "LOCK-2" } })).status === 200, "货号不变照样能保存");
  ok((await call("GET", "/bootstrap", aT)).j.fields.order.some(f => f.k === "qtyAdd"), "订单明细里有「追加数量」");
  ok((await call("GET", "/bootstrap", aT)).j.fields.order.find(f => f.k === "subSeason").label === "季节", "订单明细里有每单自己的「季节」");
  const addOpt = await call("POST", "/fields/subSeason/options", sT, { name: " FW2728   EXTRA " });
  ok(addOpt.status === 200 && addOpt.j.order.find(f => f.k === "subSeason").options.includes("FW2728 EXTRA"), "业务员能在季节下拉里直接新增选项(多余空格合并)");

  // 同时加几个字段，key 不能撞(撞了改名/填值会落到别的字段上)
  await Promise.all([1, 2, 3, 4, 5, 6].map(i => call("POST", "/fields", aT, { section: "order", label: "撞键测试" + i, type: "text" })));
  const clashKeys = (await call("GET", "/bootstrap", aT)).j.fields.order.filter(f => f.label.startsWith("撞键测试")).map(f => f.k);
  ok(clashKeys.length === 6 && new Set(clashKeys).size === 6, "同时加多个字段，key 不会重复");
  for (const k of new Set(clashKeys)) await call("DELETE", `/fields/order/${k}`, aT);

  // ---- 字段放在谁后面就进谁那张卡片；发货那栏的新字段跟发货日期一样填后锁定 ----
  const pf = (await call("GET", "/bootstrap", aT)).j.fields;
  ok(pf.order.find(f => f.k === "deadline").quick && !pf.order.find(f => f.k === "deadline").lock, "订单交期是单独一栏，不锁定");
  ok(pf.production.find(f => f.k === "shipDate").quick && pf.production.find(f => f.k === "shipDate").lock, "发货日期是单独一栏，填后锁定");
  const sq = (await call("POST", "/fields", aT, { section: "production", label: "真实发货数量", type: "number", after: "shipDate" })).j.production;
  const sqF = sq.find(f => f.label === "真实发货数量");
  ok(sqF.quick && sqF.lock && sq.indexOf(sqF) === sq.findIndex(f => f.k === "shipDate") + 1, "放在发货日期后面的新字段进发货那栏，也是填后锁定");
  const ib = (await call("POST", "/fields", aT, { section: "production", label: "工厂联系人", type: "text", after: "follower" })).j.production.find(f => f.label === "工厂联系人");
  ok(!ib.quick && !ib.lock, "放在下厂员后面的新字段进第一张卡片，不锁定");
  const renamed = (await call("PATCH", `/fields/production/${sqF.k}`, aT, { label: "实发数量" })).j.production.find(f => f.k === sqF.k);
  ok(renamed.quick && renamed.lock, "只改名不传位置时留在原来那栏");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { [sqF.k]: "1180" } })).status === 200, "业务员能填还空着的实发数量");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, sT, { values: { [sqF.k]: "1200" } })).status === 403, "实发数量填了之后业务员不能再改");
  await call("PATCH", `/orders/${lockOrder.j.id}`, fT, { values: { [ib.k]: "张三" } });
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, fT, { values: { [ib.k]: "李四" } })).status === 200, "不锁定的新字段填了还能再改");
  ok((await call("PATCH", `/orders/${lockOrder.j.id}`, aT, { values: { [sqF.k]: "1200" } })).status === 200, "管理员能改已锁定的实发数量");
  const mvOut = (await call("PATCH", `/fields/production/${sqF.k}`, aT, { after: "follower" })).j.production.find(f => f.k === sqF.k);
  ok(!mvOut.quick && !mvOut.lock, "挪到下厂员后面就离开发货那栏，不再锁定");
  await call("DELETE", `/fields/production/${sqF.k}`, aT); await call("DELETE", `/fields/production/${ib.k}`, aT);
  await call("PATCH", `/users/${liu.id}`, aT, { role: "follower" }); // 测试收尾，把刘敏职位改回去
  await call("DELETE", `/roles/${supRoleK}`, aT); // 清理掉测试用的临时职位，避免影响其它测试文件对职位数量的断言(同一个 npm test 进程里所有测试文件共用一个服务端/数据库)
  // 上面创建的"测试业务员职位"没有人用，直接清理
  const rolesNow = (await call("GET", "/roles", aT)).j;
  const tempSalesRole = rolesNow.find(r => r.label === "测试业务员职位");
  if (tempSalesRole) await call("DELETE", `/roles/${tempSalesRole.k}`, aT);

  // ---- 应用内通知：订单被别人改动时，相关人员收到提醒，操作者自己不收 ----
  const nOrder = await call("POST", "/orders", sT, { season: "SS2027", values: { styleNo: "NOTIF-1", styleName: "通知测试款", follower: wang.id } });
  ok(nOrder.status === 200, "创建通知测试订单");
  const nId = nOrder.j.id;
  const unreadOf = async t => (await call("GET", "/notifications/unread-count", t)).j.total;
  const listOf = async t => (await call("GET", "/notifications", t)).j;

  await call("POST", "/notifications/read-all", wT);   // 先清干净，方便下面数增量
  await call("POST", "/notifications/read-all", sT);
  await call("POST", "/notifications/read-all", aT);
  ok(await unreadOf(wT) === 0, "标记全部已读后未读数归零");

  // 业务员(陈晓芳)改单 -> 下厂员(王建国)/管理员(老板)收到，操作者自己不收
  ok((await call("PATCH", `/orders/${nId}`, sT, { values: { shipDate: "2026-10-01" } })).status === 200, "业务员改发货日期(触发通知)");
  ok(await unreadOf(wT) === 1, "本单下厂员收到一条通知");
  ok(await unreadOf(aT) === 1, "管理员也收到通知");
  ok(await unreadOf(sT) === 0, "操作者自己不会收到自己改动的通知");
  const wNotifs = await listOf(wT);
  ok(wNotifs[0].orderId === nId && wNotifs[0].text.includes("陈晓芳") && wNotifs[0].text.includes("NOTIF-1")
    && wNotifs[0].text.includes("发货日期"), "通知内容说清了谁在哪张单改了什么，并带上订单 id 供跳转");
  ok(wNotifs[0].read === false, "新通知默认未读");

  // 打卡 / 验货 / 跟单小结 也会触发通知
  ok((await call("POST", `/orders/${nId}/logs`, wT, { key: "cutting", text: "通知测试打卡" })).status === 200, "下厂员打卡(触发通知)");
  ok((await call("POST", `/orders/${nId}/inspections`, sT, { problems: ["通知测试问题"] })).status === 200, "新增验货问题(触发通知)");
  ok((await call("POST", `/orders/${nId}/follow`, sT, { text: "通知测试跟单" })).status === 200, "新增跟单小结(触发通知)");
  const sNotifs = await listOf(sT);
  ok(sNotifs.some(n => n.text.includes("王建国") && n.text.includes("裁剪进度")), "打卡会通知到本单业务员，并写明是哪个环节");
  const wMerged = (await listOf(wT)).filter(n => !n.read);
  ok(wMerged.length === 1 && wMerged[0].merged === 3 && wMerged[0].what === "新增了跟单小结",
    "同一人半小时内在同一单的改单+验货+跟单合并成一条未读通知，显示最新动作和次数");
  ok(sNotifs.length > 0 && sNotifs[0].createdAt >= sNotifs[sNotifs.length - 1].createdAt, "通知列表按时间倒序");

  // 标记单条已读 / 全部已读
  const oneId = (await listOf(wT)).find(n => !n.read).id;
  ok((await call("POST", `/notifications/${oneId}/read`, wT)).status === 200, "标记单条通知已读");
  ok(await unreadOf(wT) === 0, "标记单条后未读数减一");
  // 已读之后再有改动另起一条；表单连没改的字段一起提交时，只报真正改了的
  const cur = (await call("GET", `/orders/${nId}`, sT)).j.values;
  delete cur.shipDate;  // 发货日期已锁，表单不会再提交它
  ok((await call("PATCH", `/orders/${nId}`, sT, { season: "SS2027", values: Object.assign({}, cur, { styleName: "改名后" }) })).status === 200, "整张表单提交，只改了款式名");
  const fresh = (await listOf(wT)).filter(n => !n.read);
  ok(fresh.length === 1 && fresh[0].what === "把「款式名」改成了改名后", "通知只写真正改了的「款式名」，不再列一堆没改的字段");
  const cnt = await unreadOf(wT);
  await call("PATCH", `/orders/${nId}`, sT, { season: "SS2027", values: Object.assign({}, cur, { styleName: "改名后" }) });
  ok(await unreadOf(wT) === cnt && (await listOf(wT)).find(n => n.id === fresh[0].id).merged === 1, "什么都没改的保存不发通知");
  ok((await call("POST", "/notifications/read-batch", sT, { ids: [fresh[0].id] })).status === 200 && await unreadOf(wT) === 1, "批量已读不能动别人的通知");
  await call("POST", "/notifications/read-batch", wT, { ids: [fresh[0].id] });
  ok(await unreadOf(wT) === 0, "批量标记已读");
  ok((await call("POST", `/notifications/${oneId}/read`, sT)).status === 403, "不能标记别人的通知为已读");
  ok((await call("POST", "/notifications/xxx-not-exist/read", wT)).status === 404, "标记不存在的通知返回404");
  ok((await call("POST", "/notifications/read-all", wT)).status === 200, "标记全部已读");
  ok(await unreadOf(wT) === 0, "全部已读后未读数归零");
  ok((await call("GET", "/notifications", null)).status === 401, "未登录不能读通知列表");
  // 删除通知：只能删自己的；清空已读只动自己那份，别人的通知不受影响
  const wList = await listOf(wT), sCount = (await listOf(sT)).length;
  ok((await call("DELETE", `/notifications/${wList[0].id}`, sT)).status === 403, "不能删除别人的通知");
  ok((await call("DELETE", `/notifications/${wList[0].id}`, wT)).status === 200, "删除自己的一条通知");
  ok(!(await listOf(wT)).some(n => n.id === wList[0].id), "删掉的通知不再出现在列表里");
  ok((await call("DELETE", "/notifications/xxx-not-exist", wT)).status === 404, "删除不存在的通知返回404");
  ok((await call("DELETE", "/notifications", wT)).status === 400, "不带 read=1 不会误删全部通知");
  ok((await call("DELETE", "/notifications?read=1", wT)).status === 200 && (await listOf(wT)).length === 0, "清空已读通知");
  ok((await listOf(sT)).length === sCount, "清空自己的已读通知不影响别人");

  // ---- 职位权限可配置：管理员在后台逐项开关，不用改代码 ----
  // 业务员默认不能在「二、生产明细」打卡
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "packing", text: "改开关前" })).status === 403,
    "默认状态下业务员不能在生产明细打卡");
  ok((await call("PATCH", "/roles/sales/perms", sT, { perms: { logProd: true } })).status === 403,
    "非管理员不能改职位权限");
  ok((await call("PATCH", "/roles/sales/perms", aT, { perms: { logProd: true } })).status === 200,
    "管理员打开业务员的「生产明细打卡」开关");
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "packing", text: "改开关后" })).status === 200,
    "开关一打开，业务员立刻能在生产明细打卡（不用改代码）");
  // 关键边界：放开的只是打卡权，改生产明细结构的权限不能跟着漏出去
  ok((await call("POST", `/orders/${o1.id}/subs`, sT, { name: "只有打卡权也想加加工点" })).status === 403,
    "只给打卡权不会连带放出「加工点管理」这类结构性编辑");
  ok((await call("PATCH", `/orders/${o1.id}`, sT, { values: { factoryNote: "x" } })).status !== 500,
    "改开关不会让订单编辑接口出错");
  // 恢复默认后行为回到原样
  ok((await call("PATCH", "/roles/sales/perms", aT, { perms: null })).status === 200, "恢复成模板默认权限");
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "packing", text: "恢复后" })).status === 403,
    "恢复默认后业务员又不能在生产明细打卡了");
  // 脏数据不能把权限撑大
  await call("PATCH", "/roles/sales/perms", aT, { perms: { logProd: "yes", 乱来: true, scope: "everything" } });
  ok((await call("POST", `/orders/${o1.id}/logs`, sT, { key: "packing", text: "脏数据" })).status === 403,
    "非法的权限值被忽略，不会意外放开权限");
  await call("PATCH", "/roles/sales/perms", aT, { perms: null });

  // ---- 看订单范围可以按人单独设置，优先于职位；能做什么仍看职位的勾选 ----
  const sc = (await call("POST", "/users", aT, { name: "范围测试", phone: "13900005555", role: "follower" })).j;
  const scT = (await call("POST", "/login", null, { phone: "13900005555", password: "123456" })).j.token;
  const so = (await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "SCOPE-1" } })).j;  // 跟他无关的单
  ok((await call("GET", `/orders/${so.id}`, scT)).status === 403, "跟随职位(下厂员只看自己)：看不到别人的单");
  ok((await call("PATCH", `/users/${sc.id}`, sT, { scope: "all" })).status === 403, "非管理员不能改看订单范围");
  ok((await call("PATCH", `/users/${sc.id}`, aT, { scope: "everything" })).status === 400, "看订单范围只认跟随职位/只看自己/看全部");
  const setAll = await call("PATCH", `/users/${sc.id}`, aT, { scope: "all" });
  ok(setAll.status === 200 && setAll.j.scope === "all", "管理员把这个人单独设成看全部");
  const scBoot = (await call("GET", "/bootstrap", scT)).j;
  ok(scBoot.me.scope === "all" && scBoot.orders.length === (await call("GET", "/bootstrap", aT)).j.orders.length,
    "单独设成看全部后能看到全部订单(他的职位仍是只看自己)");
  ok((await call("POST", `/orders/${so.id}/logs`, scT, { key: "packing", text: "看全部后打卡" })).status === 200,
    "看全部后，职位勾了的事(下厂员在生产明细打卡)在别人的单上也能做");
  ok((await call("PATCH", `/orders/${so.id}`, scT, { values: { styleName: "想改订单明细" } })).status === 403,
    "职位没勾的事(下厂员改订单明细)看全部后照样不行");
  await call("PATCH", "/roles/follower/perms", aT, { perms: { scope: "all" } });
  await call("PATCH", `/users/${sc.id}`, aT, { scope: "own" });
  ok((await call("GET", `/orders/${so.id}`, scT)).status === 403, "职位是看全部，但这个人单独设成只看自己：看不到别人的单");
  ok((await call("GET", "/bootstrap", scT)).j.orders.length === 0, "订单列表里也只剩自己的单");
  const backToRole = await call("PATCH", `/users/${sc.id}`, aT, { scope: "" });
  ok(backToRole.status === 200 && backToRole.j.scope === "", "改回跟随职位");
  ok((await call("GET", `/orders/${so.id}`, scT)).status === 200, "跟随职位后按职位(看全部)走");
  await call("PATCH", "/roles/follower/perms", aT, { perms: null });
  ok((await call("GET", `/orders/${so.id}`, scT)).status === 403, "职位恢复默认后又只看自己");
  // 主管职位的人单独设成只看自己：自己建的/当业务员、下厂员的单能看，别的单看不到也不再收到通知
  const supK = (await call("POST", "/roles", aT, { label: "范围测试主管", template: "supervisor" })).j.find(r => r.label === "范围测试主管").k;
  const sup = (await call("POST", "/users", aT, { name: "范围测试主管", phone: "13900005556", role: supK })).j;
  const supT = (await call("POST", "/login", null, { phone: "13900005556", password: "123456" })).j.token;
  ok((await call("GET", `/orders/${so.id}`, supT)).status === 200, "主管默认看全部");
  const supOldNote = (await call("POST", `/orders/${so.id}/follow`, supT, { text: "限制前写在别人单上的小结" })).j.followIssues
    .find(e => e.text === "限制前写在别人单上的小结");
  await call("PATCH", `/users/${sup.id}`, aT, { scope: "own" });
  const supOwn = (await call("POST", "/orders", supT, { season: "SS2027", values: { styleNo: "SCOPE-SUP" } })).j;
  ok((await call("GET", `/orders/${supOwn.id}`, supT)).status === 200, "主管单独设成只看自己：自己建的单照样能看");
  ok((await call("GET", `/orders/${so.id}`, supT)).status === 403, "主管单独设成只看自己：别人的单看不到");
  ok((await call("PATCH", `/orders/${so.id}/follow/${supOldNote.id}`, supT, { text: "偷偷改" })).status === 403
    && (await call("DELETE", `/orders/${so.id}/follow/${supOldNote.id}`, supT)).status === 403,
    "看不到的单上，自己以前写的记录也不能改删(不会借此读到整张单)");
  await call("PATCH", `/orders/${so.id}`, aT, { values: { styleName: "主管不该收到这条" } });
  ok(!(await call("GET", "/notifications", supT)).j.some(n => n.orderId === so.id), "也不再收到看不到的单的通知");
  // 只看指定工厂：订单上任一工厂(服装/面料/绣花/印花)在名单里就能看，加上自己相关的单；别的单看不到、也不收通知
  const fo = (await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "SCOPE-FAC", factory: "惠锦测试厂" } })).j;
  const fo2 = (await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "SCOPE-FAC2", embFactory: ["惠锦测试厂"] } })).j;
  const fo3 = (await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "SCOPE-FAC3", factory: "别的厂", fabricFactory1: ["惠锦测试厂2"] } })).j;
  const fo4 = (await call("POST", "/orders", aT, { season: "SS2027", values: { styleNo: "SCOPE-FAC4", fabricFactory2: ["惠锦测试厂 "] } })).j;
  ok((await call("PATCH", `/users/${sup.id}`, aT, { scope: "factory", factories: [" "] })).j.error === "请至少选一个工厂", "只看指定工厂时至少要选一个工厂");
  const setFac = await call("PATCH", `/users/${sup.id}`, aT, { scope: "factory", factories: ["惠锦测试厂", " 惠锦测试厂 "] });
  ok(setFac.status === 200 && setFac.j.scope === "factory" && JSON.stringify(setFac.j.scopeFactories) === '["惠锦测试厂"]', "设成只看惠锦(去掉重复和空格)");
  const facIds = (await call("GET", "/bootstrap", supT)).j.orders.map(o => o.id);
  ok(facIds.includes(fo.id) && facIds.includes(fo2.id) && facIds.includes(fo4.id) && facIds.includes(supOwn.id) && !facIds.includes(so.id),
    "只看到惠锦的单(服装/绣花/面料工厂是惠锦都算，前后多个空格也认)和自己建的单");
  ok(!facIds.includes(fo3.id), "别的厂的单看不到(名字只是像也不算)");
  ok((await call("GET", `/orders/${so.id}`, supT)).status === 403, "直接打开别的单也不行");
  ok(!(await call("GET", `/users/${sup.id}/logs`, supT)).j.some(r => r.orderId === so.id), "「我的打卡记录」里也不列看不到的单");
  ok((await call("POST", `/orders/${fo.id}/logs`, supT, { key: "fabricProg", text: "惠锦单上打卡" })).status === 200, "惠锦的单上照职位勾选能打卡");
  await call("PATCH", `/orders/${so.id}`, aT, { values: { styleName: "只看惠锦的主管不该收到" } });
  await call("PATCH", `/orders/${fo.id}`, aT, { values: { styleName: "只看惠锦的主管该收到" } });
  const facNotifs = (await call("GET", "/notifications", supT)).j;
  ok(facNotifs.some(n => n.orderId === fo.id) && !facNotifs.some(n => n.orderId === so.id), "只收到看得到的单的通知");
  const offFac = await call("PATCH", `/users/${sup.id}`, aT, { scope: "" });
  ok(offFac.j.scope === "" && offFac.j.scopeFactories.length === 0, "改回跟随职位后工厂名单清掉");
  // 只读：职位的权限全关掉就只能看，连自己以前写的记录也不能改删
  const roK = (await call("POST", "/roles", aT, { label: "范围测试只读", template: "supervisor" })).j.find(r => r.label === "范围测试只读").k;
  await call("PATCH", `/roles/${roK}/perms`, aT, { perms: { editOrder: false, editProd: false, logOrder: false, logProd: false, createOrder: false, inspect: false } });
  const ro = (await call("POST", "/users", aT, { name: "只读测试", phone: "13900005558", role: supK })).j;
  const roT = (await call("POST", "/login", null, { phone: "13900005558", password: "123456" })).j.token;
  const roNote = (await call("POST", `/orders/${so.id}/follow`, roT, { text: "只读前写的" })).j.followIssues.find(e => e.text === "只读前写的");
  await call("PATCH", `/users/${ro.id}`, aT, { role: roK });
  ok((await call("GET", `/orders/${so.id}`, roT)).status === 200, "只读的人照样能看");
  const roWrites = [
    await call("POST", `/orders/${so.id}/follow`, roT, { text: "只读后想写" }),
    await call("POST", `/orders/${so.id}/logs`, roT, { key: "fabricProg", text: "只读后想打卡" }),
    await call("PATCH", `/orders/${so.id}`, roT, { values: { styleName: "只读后想改" } }),
    await call("POST", "/orders", roT, { season: "SS2027", values: { styleNo: "只读后想新建" } }),
    await call("POST", `/orders/${so.id}/inspections`, roT, { problems: ["只读后想写验货"] }),
    await call("PATCH", `/orders/${so.id}/follow/${roNote.id}`, roT, { text: "只读后改自己的" }),
    await call("DELETE", `/orders/${so.id}/follow/${roNote.id}`, roT)
  ];
  ok(roWrites.every(r => r.status === 403), "只读：不能打卡、改单、新建、写验货和小结，连自己以前写的也不能改删");
  await call("DELETE", `/users/${ro.id}`, aT); await call("DELETE", `/roles/${roK}`, aT);
  for (const x of [fo, fo2, fo3, fo4]) await call("DELETE", `/orders/${x.id}`, aT);
  await call("DELETE", `/orders/${supOwn.id}`, aT); await call("DELETE", `/users/${sup.id}`, aT); await call("DELETE", `/roles/${supK}`, aT);
  await call("DELETE", `/orders/${so.id}`, aT); await call("DELETE", `/users/${sc.id}`, aT);

  // ---- 系统推送订阅（App 没打开时也能收到手机通知） ----
  ok((await call("GET", "/push/key")).status === 401, "未登录拿不到推送公钥");
  const vapid = await call("GET", "/push/key", aT);
  ok(vapid.status === 200 && typeof vapid.j.publicKey === "string" && vapid.j.publicKey.length > 20, "能拿到 VAPID 公钥");
  // 订阅信息缺 keys 属于脏数据，要拒绝，不能存进去等推送时才炸
  ok((await call("POST", "/push/subscribe", wT, { subscription: { endpoint: "https://x/1" } })).status === 400,
    "订阅信息不完整时拒绝");
  const fakeSub = (ep) => ({ endpoint: ep, keys: { p256dh: "BN" + "x".repeat(85), auth: "y".repeat(22) } });
  const sub1 = await call("POST", "/push/subscribe", wT, { subscription: fakeSub("https://push.example/aaa") });
  ok(sub1.status === 200 && sub1.j.devices === 1, "开启通知后记下这台设备");
  // 同一台设备重复订阅(关了又开)只该覆盖，不该攒出两条
  const sub1again = await call("POST", "/push/subscribe", wT, { subscription: fakeSub("https://push.example/aaa") });
  ok(sub1again.j.devices === 1, "同一台设备重复订阅不会产生重复记录");
  const sub2 = await call("POST", "/push/subscribe", wT, { subscription: fakeSub("https://push.example/bbb") });
  ok(sub2.j.devices === 2, "同一个人第二台设备单独记一条");
  // 订阅是私人的：别人不能拿 endpoint 把你的设备退订掉
  ok((await call("POST", "/push/unsubscribe", sT, { endpoint: "https://push.example/aaa" })).status === 403,
    "不能退订别人的设备");
  const off = await call("POST", "/push/unsubscribe", wT, { endpoint: "https://push.example/aaa" });
  ok(off.status === 200 && off.j.devices === 1, "关闭通知后这台设备被移除");
  // 「发送测试通知」按钮已去掉，接口也不再存在
  ok((await call("POST", "/push/test", wT)).status === 404, "测试通知接口已下线");
  // 推送发不出去时要自动清理——上面那个假 endpoint 根本发不出去。借同事发聊天消息触发真实推送，
  // 连续失败达到上限后这条订阅会被自己清掉，不会永远躺在库里每次都白发一遍
  for (let k = 0; k < 3; k++) {
    await call("POST", "/chat/with/" + wang.id, sT, { text: "推送清理测试" + k });
    await new Promise(r => setTimeout(r, 1200));   // 推送是后台发的，等它失败并记上一次
  }
  const resub = await call("POST", "/push/subscribe", wT, { subscription: fakeSub("https://push.example/ccc") });
  ok(resub.j.devices === 1, "发不出去的订阅会被自动清理掉");

  // ---- 意见反馈功能已整个下线：相关接口一律不存在(404)，不能有任何残留入口 ----
  ok((await call("POST", "/feedback", aT, { text: "还能提交吗" })).status === 404, "提交反馈接口已下线");
  ok((await call("GET", "/feedback", aT)).status === 404, "查看反馈列表接口已下线");
  ok((await call("GET", "/feedback/mine", aT)).status === 404, "查看自己反馈的接口已下线");
  ok((await call("PATCH", "/feedback/anyid", aT, { handled: true })).status === 404, "标记反馈已处理的接口已下线");

  // no-token blocked
  ok((await call("GET", "/bootstrap", null)).status === 401, "未登录被拦截");
  // 安全：公网"凭手机号自助改密"已移除（原来可盗号）
  ok((await call("POST", "/password/reset", null, { phone: "13800000000", newPassword: "x" })).status >= 400, "自助改密接口已下线（未登录无法改密）");

  console.log(`\n结果：PASS ${pass}, FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("ERROR", e); process.exit(1); });
