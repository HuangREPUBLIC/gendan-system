"use strict";
// 锦利跟单 桌面版：独立窗口打开线上跟单系统（数据都在服务器上，几台电脑看到的是同一份）。
const { app, BrowserWindow, shell, Menu } = require("electron");
const path = require("path");

const URL = process.env.DAKA_URL || "https://glorytianjin.com/";
const HOST = new globalThis.URL(URL).host;

if (!app.requestSingleInstanceLock()) app.quit(); // 双击两次只开一个窗口

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640, show: false,
    title: "锦利跟单", icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.maximize();
  win.once("ready-to-show", () => win.show());
  win.loadURL(URL);
  // 站外链接用系统浏览器开，不在 跟单窗口里跳走
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (new globalThis.URL(url).host !== HOST) { shell.openExternal(url); return { action: "deny" }; }
    return { action: "allow" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (new globalThis.URL(url).host !== HOST) { e.preventDefault(); shell.openExternal(url); }
  });
  // 断网 / 服务器连不上：给一页提示，点了重试
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3 = 被新的跳转取消，不算失败
    win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<body style="font:16px system-ui;text-align:center;padding-top:20vh;color:#334">
      <p>连不上跟单系统服务器，检查一下网络。</p><button style="font-size:15px;padding:8px 20px" onclick="location.href='${URL}'">重试</button></body>`));
  });
  // 导出 Excel：默认存到「下载」文件夹，存完在文件夹里显示
  win.webContents.session.on("will-download", (_e, item) => {
    item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    item.once("done", (_ev, state) => { if (state === "completed") shell.showItemInFolder(item.getSavePath()); });
  });
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: "视图", submenu: [
    { role: "reload", label: "刷新" }, { role: "resetZoom", label: "原始大小" }, { role: "zoomIn", label: "放大" }, { role: "zoomOut", label: "缩小" },
    { role: "togglefullscreen", label: "全屏" }] }]));
  createWindow();
});
app.on("window-all-closed", () => app.quit());
