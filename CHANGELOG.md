# Changelog

> 记录每次推送到 GitHub 的改动。约定：每次 `git push` 前，在顶部追加一段「本次改动」再一起提交。
> 加密格式自信封 v4 起不向后兼容：v3 及更早的密文一律作废（项目铁律：不做旧格式兼容）。

## 2026-12-15 · 第六次推送（08:15）

**About 页说明重组与勘误**

- 删除独立的 `optAuto1024` / `optLock` 条目，内容并入原条目（About 33 → 31 项）。
- `optBase`：并入「为什么自动选 1024」，明确 Base1024 是体积最优解（更大/更小基数都会让密文更大）。
- `optVer`：并入「Output Base 与 Emoji Version 自动锁定最优组合」的说明。
- `optIter`：改为成本参数，同一槽位同时介绍 Iteration Count（PBKDF2）与 Memory（Argon2id）两套档位。
- 「七、密文为什么更大」（sizeB）末尾补充：并非越大越好，Base1024 是甜点/综合最优解（6 语言）。

## 2026-12-15 · 第五次推送（07:46）

**页面加载即预热词表与 Worker（消除首次输入的等待）**

- 新增 `preloadEmojiLibraryForCurrentVersion()`：DOMContentLoaded 时异步预加载公开头字母表 + 当前版本词表、创建常驻 Worker、并把词表注册进 Worker。
- 之前首次输入会一次性等待「词表 fetch/解析 + Worker 创建（含 argon2/chacha 加载）+ 词表 postMessage」，现在提前到页面加载完成，首次加密不再额外卡顿。
- 预热失败静默降级，真正加解密时仍有懒加载兜底。

## 2026-12-15 · 第四次推送（07:41）

**新建 CHANGELOG.md**（本文件）：回填以下历次改动，并确立「每次推送前更新本文件」的约定。

## 2026-12-15 · 第三次推送（07:40）

**字母表按成本选字形 + 版本/基数双向自动锁定最优组合 + 信封 v4 + About 文档**

- 正文字母表：由「密钥随机洗牌取子集」改为「按 UTF-8 字节数最少取前 `baseN` 个字形」（公开规则、不写进密文）。体积从 6.13~8.42x 降到 **3.15~3.43x**（Base1024）。
- 双向自动锁定：选 Emoji 版本自动切 Base1024；选 base 自动切该基数最优版本（并列取最老：Base64~512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。
- 预设：Standard / Maximum 默认改为 **Base1024 + v12.0**（最优且版本最老、兼容最好）；Custom 首次仍为 100k + Base64 + v4.0。
- 信封 0x03 → **0x04**；旧密文全部作废。
- 体积预测改为按真实子集平均字节计算。
- About：新增 `optAuto1024`（为什么自动选 1024）与 `optLock`（为什么锁定最优组合），并扩充 `optIter` / `optKdf` 的意义·代价·取舍（均 6 语言）。

## 2026-12-15 · 第二次推送（05:15）

**13 个 Emoji 版本 + 三预设 + Argon2id + 密码生成**

- Emoji 版本改为 v4.0–v18.0 全部 13 个（菜单 5+5+3 三行、末行三个均分）；新增统一生成脚本 `build_emoji.py`；冻结公开头字母表 `header-alphabet.json`。
- 顶部预设改为 Custom / Standard / Maximum（自动切换 + 记忆自定义）。
- 新增 Argon2id KDF（32 / 64 / 128 / 256 / 512 / 1024 MB 六档，统一 t=3 / p=1）；信封升 v3。
- 密码生成 16 → 20 位；Generate 后保持隐藏、不自动复制。
- 移除 Dummy Emoji 功能（实测体积换不来抗爆破收益）。

## 2026-12-15 · 第一次推送（02:10）

**仓库初始化 + 死键清理 + Dummy 文案修正**

- 建立本地 Git 基线；加入 `.gitignore` / `.nojekyll`，排除 `.workbuddy/`、`.specstory/`、`emoji-generate-tool/`、`test/`、`.bak-deadcode/` 等本地目录。
- 保留 `CNAME`（darkemoji.com）、`README.md`；`test/` 样例数据不再入库。
- 删除未引用的翻译死键（4 个键 × 6 语言 + About 的 `back`）。
- 归档并删除 `.bak-deadcode/`；建立本地手机 HTTPS 测试环境（`dev/`，仅本地）。
- About 中 Dummy Emoji 的说明改为准确表述。
