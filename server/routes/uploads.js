"use strict";
// 订单照片上传
const fs = require("fs");
const path = require("path");
const express = require("express");
const multer = require("multer");
const { uid, UPLOAD_DIR } = require("../db");
const { PHOTO_EXT } = require("./helpers");

const router = express.Router();

const photoStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, uid() + PHOTO_EXT[file.mimetype])
});
const upload = multer({
  storage: photoStorage, limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, !!PHOTO_EXT[file.mimetype])
});
router.post("/upload", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "只支持 JPG / PNG / GIF / WebP 格式的图片" });
  res.json({ url: "/uploads/" + req.file.filename });
});

// 列表用的小图：浏览器缩好传上来，服务器只存不处理(内存小)。放在原图旁边叫「原文件名.t.jpg」；原图得在，已有的不覆盖
router.post("/upload/thumb/:name", express.raw({ type: "image/jpeg", limit: "200kb" }), (req, res) => {
  const { name } = req.params, b = req.body;
  if (!/^[\w-]+\.(jpe?g|png|gif|webp)$/i.test(name) || !Buffer.isBuffer(b) || b[0] !== 0xff || b[1] !== 0xd8) return res.status(400).json({ error: "小图格式不对" });
  const full = path.join(UPLOAD_DIR, name), thumb = full + ".t.jpg";
  if (!fs.existsSync(full)) return res.status(404).json({ error: "原图不存在" });
  if (!fs.existsSync(thumb)) {
    // 先写临时文件再改名：小图带长缓存，不能让人读到写了一半的
    const tmp = path.join(UPLOAD_DIR, uid() + ".tmp");
    try { fs.writeFileSync(tmp, b); fs.renameSync(tmp, thumb); }
    catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    console.log("小图", name, req.user.id);  // 万一哪张小图不对，查得到谁传的；删掉那个 .t.jpg 会自动重做
  }
  res.json({ ok: true });
});

module.exports = router;
