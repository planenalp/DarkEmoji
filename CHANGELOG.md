# Changelog

> 记录每次推送到 GitHub 的改动。约定：每次 `git push` 前，在顶部追加一段「本次改动」再一起提交。
> 加密格式自信封 v4 起不向后兼容：v3 及更早的密文一律作废（项目铁律：不做旧格式兼容）。

## 2026-12-15 · 第十次推送（12:16）

**新设备自动跟随系统语言 + 主题自动跟随系统亮暗（均可被用户手动选择覆盖）**

语言（`src/js/language.js` + `about.html` 内联脚本）：

- 新增 `detectSystemLanguage()`：按 `navigator.languages` 顺序匹配 zh（TW/HK/MO/Hant → 繁体，其余 → 简体）/ ja / ko / ru / en，全部不匹配时兜底英语。
- 用户从未手动选过语言 → 自动模式：**不写入 localStorage**，每次打开现算；标签页重新可见时重检，系统语言变化会在切回页面时跟上（浏览器无语言变化事件，重可见轮询是标准做法）。
- 用户手动选过语言（主页或 About 页）→ 照旧持久化并永远优先。`setLanguage()` 增加 `persist` 参数区分两种路径。
- About 页此前不跟随系统（永远英语兜底），现与主页同一套规则。

主题（`index.html` + `about.html` 内联引导脚本 + `src/js/index.js` + `src/css/index.css`）：

- 首次打开（无存储）跟随系统亮暗（`prefers-color-scheme`，未知/深色 → 暗色，维持 DarkEmoji 传统默认）；`matchMedia change` 监听实现**实时跟随**系统切换（含旧 Safari `addListener` 兼容）。
- 手动点标题切换 → 持久化，之后不再受系统影响（原有行为不变）。
- 消除首帧主题闪烁：`<head>` 最前加 `<meta name="color-scheme" content="light dark">`，CSS 各主题声明对应 `color-scheme`，浏览器预画布底色按系统选，不再闪黑；顺带修正暗色主题下滚动条/表单控件的配色跟随。

验证：Edge 真机（跟随+记忆+实时切主题+无闪烁）、语言 13 组模拟矩阵、回归 18/18、语法/内联脚本解析通过。

## 2026-12-15 · 第九次推送（09:38）

**修复解密后 UI 选项误显示 + 副标题 base 显示优化**

副标题：

- `updateSubtitle()` 此前用 `.replace('Base', '')` 去掉前缀，副标题显示成 `| AES | PBKDF2 | 1M | 1024 | v12.0 |`。
- 现直接显示档位原文，副标题变成 `| AES | PBKDF2 | 1M | Base1024 | v12.0 |`，与弹出菜单里的 `Base1024` 一致。
- 纯 UI 展示改动，不涉及加密格式；`index.js` 语法检查通过，回归 18/18 passed。

UI 选项恢复 bug：

- 根因：`extractEncryptionParametersInWorker()` 从密文头解析参数后，返回对象里漏了 `selectedKdf`；`setDecryptionOptions()` 因此把 KDF 回落到默认 PBKDF2，而 Maximum 其余档位（AES + Base1024 + v12.0）恰好等于 Standard，预设判定命中 Standard。解密本身不受影响（真实参数始终从密文头读取）。
- 修复：提取函数补回 `selectedKdf: header.kdfKey`，Argon2id 档位现在能正确恢复→亮起 Maximum。
- 追溯（git 历史）：bug 诞生于 `608b17f`（新增 Argon2id KDF，信封 v3）——该提交给 `setDecryptionOptions` 加了 `selectedKdf = 'PBKDF2'` 解构，却没同步给 `extractEncryptionParametersInWorker` 的返回对象补 `selectedKdf`。此后菜单的多次大改（三预设、v4.0–v18.0、成本字母表等）都未再触碰 extract 返回对象（`-S "selectedAlgorithm: header.algorithmKey"` 只命中最初的 `26335d9`），所以缺陷一直潜伏至今。
- 影响范围（真实提取函数 + 真实头部字节诊断确认）：只要是 KDF 档位丢失、且其余 4 项（算法/迭代/基数/版本）恰好凑成 Standard，UI 就会塌缩为 Standard。因此不止 Maximum——「自定义 Argon2 内存档但其它保持 Standard 值」同样会中招。纯 PBKDF2 的自定义组合（如 5M/Base512、ChaCha）恢复本来就正确，不受影响。
- 回归：升级为参数化测试，直接调真实提取函数覆盖 Standard / Custom 默认 / Maximum / Argon2 其余同 Standard / Argon2 自定义 / ChaCha 自定义 6 种组合，断言 5 个档位全部从头部正确还原；全套 18/18 passed。
- 注：加密格式未变，测试向量无需重生成。

## 2026-12-15 · 第八次推送（09:14）

**About 第四节选项小标题与菜单标签统一**

- 「四、各个选项是什么意思」每条 `<li>` 开头的小标题，此前中英混杂（如中文版 `Encryption Algorithm（加密算法）：`、`Output Base（输出基数）：`、`Emoji Version（Emoji 版本）：`），与弹出菜单标签对不上。
- 现按 6 种语言逐条改为菜单 `option*Label` 的原文：`optAlgo`→加密算法、`optKdf`→密钥派生、`optIter`→迭代次数 / Argon2id 内存（MB）、`optBase`→输出进制、`optVer`→Emoji 版本（其余语言同理）。逐字校验全部一致。
- 验证：`about.html` 内嵌脚本语法检查通过；6 语言 × 5 选项小标题与菜单标签逐条比对全部一致。

## 2026-12-15 · 第七次推送（09:06）

**格式冻结 + 测试向量 + 自动化回归 + 注释清理**

- 新增回归测试 `test/regression/`：`run-tests.mjs`（Node ≥18，直接驱动真实 emojiWorker / emojiCipher / chacha，无第三方依赖）+ 冻结向量 `vectors.json`。17 项覆盖三类校验——独立交叉校验（ChaCha 对 RFC 8439、PBKDF2/AES-GCM 对 node:crypto、HKDF 手工重算）、冻结向量（信封头 / 13 版成本字母表 SHA-256 摘要 / 3 条端到端确定性密文）、行为校验（往返 / 篡改必失败 / 错密码 / 无密码 / 头字段拒绝）。`.gitignore` 放行 `test/regression/` 入库。
- worker 加密增加测试用 iv 注入（`encryptData` 第四参 `ivOverride`，可选）；生产不传仍走 `crypto.getRandomValues` 随机，行为不变；`worker-sources.js` 镜像同步重生成。
- About 页：`optKdf` 补充「密钥派生选择（及其档位）不影响输出体积、只影响耗时」；`sizeB` 明确「密文约为原文的 3–4 倍」（6 语言）。
- 代码清理：emojiCipher / emojiWorker / index 三个源文件的中文注释全部译为英文，删除 6 处已注释掉的自动滚动死代码块与无意义注释。
- 本地存档（不入库）：新增 `notes/安全模型.md`、`notes/格式冻结与测试向量.md`。

验证：`node test/regression/run-tests.mjs` → 17/17 passed。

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
