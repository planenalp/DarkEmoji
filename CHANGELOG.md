# Changelog

> 记录每次推送到 GitHub 的改动。约定：每次 `git push` 前，在顶部追加一段「本次改动」再一起提交。
> 信封 vN 不是软件发布版本（「信封 vN」= 密文格式号，写在密文头部第 1 个字节）；软件当前正式版本为 v1.0（产品版本号，与格式号无关）。

## 2026-12-20 · 第三十二次推送（10:3x，v1.0 修订 7 —— 回主页链接改用站点根路径，版本仍为 v1.0）

**v1.0 第七次同日修订：从 About 页（顶部标题、底部图标）与 404 页（中央图标）返回主页后，地址栏由 `https://darkemoji.com/index.html` 变为规范形式 `https://darkemoji.com/`；顺带修掉 404 在非根路径下点 Logo 弹回 404 的潜伏缺陷；`v1.0` 标签与 Release 再次平移，`DarkEmoji-v1.0.zip` 重传（源码 zip/tar.gz 仍由 GitHub 自动生成）**

- **⚠ 格式：信封 v9 保持不变**（`ENVELOPE_VERSION=0x09`；`vectors.json` 零差异）。软件版本仍为 **v1.0**（页脚/README/头注未变）；`c825bbe` 算入 v1.0，`v1.0` tag 与 GitHub Release 同步平移至本次提交，附件重建替换。
- **回主页地址栏回到规范根路径（`c825bbe`）**：About 顶部标题的点击跳转、About 底部图标 `#backBtn` 与 404 中央图标 `#logoLink` 的 `href` 原为相对路径 `index.html`，浏览器据此显示 `darkemoji.com/index.html`。现于 http(s) 下统一指向站点根 `/`（`about.js` 派生 `homeHref` 供标题与 `#backBtn` 共用；`404.html` 在脚本内给 `#logoLink` 设 `/`），与 `index.html` 早已声明的 `<link rel="canonical" href="https://darkemoji.com/">` 一致——两个 URL 服用的本就是同一份 `index.html`，内容、SEO 与既有外链均无差异。`file://`（双击下载包本地打开）保持 `index.html`，因该场景下 `/` 会指向磁盘根目录。404 内联脚本内容变动后按规则重算 `sha256`（`lxAPR1mr…`）并同步 CSP。
- **顺带修掉 404 潜伏缺陷**：404 会替任意不存在的路径出页且地址栏 URL 保持不变（如 `darkemoji.com/xxx`），旧相对链接在该情形解析为 `/xxx/index.html`，点 Logo 会弹回 404 页；改为绝对根路径后正常回主页。
- **验证**：无头 Chrome **14/14**——http(s) 下 `#backBtn` / `#aboutTitle` / `#logoLink` 三处点击后 `location.pathname` 均为 `/` 且主页已挂载、嵌套路径 `/some/deep/path` 的 404 Logo 解析到站点根并落 `/`、404 点空白换主题照旧触发且不导航；`file://` 下三处 `href` 保持 `index.html` 并打开 `/index.html`；0 异常、0 CSP 违规。`node --check` 通过、404 两段内联脚本哈希 2/2 匹配 CSP、回归 **46/46**。回归清单新增 **C12**（总数 60，全部正常/已修复）；上线前审计第七轮未跑（改动仅两文件、无格式面影响）。


## 2026-12-20 · 第三十一次推送（08:3x，v1.0 修订 6 —— 日语 About 链接翻译修正，版本仍为 v1.0）

**v1.0 第六次同日修订：修正日语界面底部 About 链接仍显示英文 `About` 的漏翻（主页与 About 页两处，改为「概要」）；审计规范 Phase 1 补上跨语言同值扫描与逐语言渲染抽检；`v1.0` 标签与 Release 再次平移，`DarkEmoji-v1.0.zip` 重传**

- **⚠ 格式：信封 v9 保持不变**（`ENVELOPE_VERSION=0x09`；`vectors.json` 零差异）。软件版本仍为 **v1.0**（页脚/README/头注未变）；`4502306` 算入 v1.0，`v1.0` tag 与 GitHub Release 同步平移至本次提交，附件重建替换。
- **日语 About 链接漏翻修正（`4502306`）**：`language.js` 的日语 `aboutLinkText`（主页底部 About 按钮）与 `about.js` 的日语 `aboutLink`（About 页底部同款链接）一直沿用英文 `About`，而其余五种语言均已本地化（关于 / 關於 / 소개 / О программе）。两处统一改为「概要」（与中/韩短标签风格一致，日语 Web 界面常用译法）；其余语言与条目未动。
- **审计规范补强（`docs/pre_release_audit.md`，仅本地）**：Phase 1 新增两项强制检查——① 跨语言同值扫描：对每个非英文语言列出与英文逐字相同的条目并逐条判定（品牌/专名白名单除外）；② 运行时逐语言渲染抽检：无头浏览器逐个语言打开页面核对关键文案，默认语言冒烟不能替代。此前这两项缺失导致该漏翻穿过键对齐、占位符、空值检查与默认语言冒烟测试。
- **验证**：无头 Chrome 六语言逐一验证 `index.html` 与 `about.html` 底部 About 链接（en `About` / zh-Hans `关于` / zh-Hant `關於` / ja `概要` / ko `소개` / ru `О программе`），`html lang` 同步，0 异常、0 console 报错；`node --check` 2/2；回归 **46/46**。

## 2026-12-20 · 第三十次推送（08:2x，v1.0 修订 5 —— PBKDF2 档位重构与信封 v9）

**v1.0 第五次同日修订（含格式变更）：PBKDF2 彻底移除 100k → 500k/1M/5M/10M/50M/100M，Custom 首次默认 500k，100M 列入高成本档；Argon2id 内存标题精简为 Memory (MB, t=3)；信封 v8 → v9（v8 及更早密文全部作废）；`v1.0` 标签与 Release 再次平移，`DarkEmoji-v1.0.zip` 重传**

- **⚠ 格式变更：信封 v8 → v9**（`ENVELOPE_VERSION = 0x09`；`NO_PASSWORD_SECRET = envelope-v9`；worker AAD 版本字节 `0x09`；`worker-sources.js` 重建）：PBKDF2 迭代档位映射删除 100k（原槽位 0），现为 `500k(0) / 1M(1) / 5M(2) / 10M(3) / 50M(4) / 100M(5)`；不再兼容旧密文——**所有旧 v8 及更早密文在头部校验阶段被明确拒绝**（按用户「彻底移除 100k、不考虑兼容性」决定）。`vectors.json` 经 `--gen` 重算（meta envelopeVersion 9、e2e iterations 500000、header iterationIndex 1）。
- **PBKDF2 档位调整（`0e39e87`、`93291f8`）**：界面由 `100k/500k/1M/5M/10M/50M` 改为 `500k/1M/5M/10M/50M/100M`；Custom 首次默认由 100k 改为 **500k**（+ Base64 + v4.0），Standard 仍为 1M；`100M` 与 `50M` 同列高成本档（不做实时预览/后台校准，只显示算术预测 + 「迭代次数极高，加解密耗时较长」提示；预测约 12 秒，首次真跑后按本机实测校准）。
- **KDF 内存标题精简（`e64cba1`）**：六语言 `optionArgon2MemLabel` 由「Argon2id Memory (MB, t=3)」改为「Memory (MB, t=3)」（内存（MB，t=3）/ 記憶體（MB，t=3）/ メモリ (MB, t=3) / 메모리 (MB, t=3) / Память (MB, t=3)）；About `optIter` 六语言前缀同步。
- **About / README（六语言 / 中英）**：PBKDF2 范围 → 500k–100M；高成本档说明改为「最重的四个 KDF 档位（Argon2id 1024/2048 MB 与 PBKDF2 50M/100M）」；`optIter` 示例耗时更新为 `500k ≈ 0.05s、1M ≈ 0.1s、50M ≈ 5s、100M ≈ 10s`；产品/文案/测试中已无 100k 残留。
- **验证**：回归 **46/46**（测试样例统一 100k→500k、forge 默认同步、header 向量 index 2→1、拒绝测试改为 v8(0x08) 拒绝 / 0x09 接受、新增 PBKDF2-100M 提取用例；约 33 秒）；`node --check` 8/8；`build_emoji.py` 幂等；无头 Chrome 三页全 200 / 0 异常（档位按钮 `500k…100M`、初始 1M、Custom 500k、100M 预测约 0:12 + 警告；About 文案渲染正常）；上线前审计第六轮 PASS WITH WARNINGS（BLOCKER 0；报告与隔离清单仅本地 `docs/`，无新增隔离项）。


## 2026-12-20 · 第二十九次推送（07:3x，v1.0 修订 4 —— 404 主题模式与全站同步，版本仍为 v1.0）

**v1.0 第四次同日修订：404 页主题不再随机——与主页/About 同规则（手动存储优先、否则系统偏好、默认深色），点击空白切换并持久化同一 `localStorage.theme`，无手动选择时实时跟随系统，跨标签同步，`meta theme-color` 联动；`v1.0` 标签与 Release 再次平移，`DarkEmoji-v1.0.zip` 重传（源码 zip/tar.gz 仍由 GitHub 自动生成）**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08`；`vectors.json` 零差异）。软件版本仍为 **v1.0**（页脚/README/头注未变）；`c43607d` 算入 v1.0，`v1.0` tag 与 GitHub Release 同步平移至本次提交，附件重建替换。
- **404 主题全站同步（`c43607d`）**：`<head>` 脚本改为与 index/about 完全相同的主题规则（`localStorage.theme` 手动选择优先，否则 `prefers-color-scheme`，默认深色），首帧设置 `data-theme`、`meta theme-color`（新增）并预绘 `<html>` 背景；`applyTheme()` 同步绘 `html`/`body`、`data-theme` 与 `theme-color`；点击空白调用 `setThemeByName(..., true)` 持久化 `localStorage.theme`（与主页标题切换共用同一键，跨页生效）；无存储时监听 `matchMedia('(prefers-color-scheme: dark)')` 实时跟随系统（同 `index.js`），并监听 `storage` 事件做跨标签同步；两段内联脚本 sha256 重算并更新 CSP（head `sha256-tYuNplZ…`、body `sha256-McoFVuZJ…`）。
- **验证**：无头 Chrome 11/11 通过（无存储/系统浅深、存储覆盖系统、系统实时切换、404 点击空白切深色并持久化→index 打开即深色、index 点标题切浅色→404 打开即浅色、ru 语言正常、0 CSP/console 报错）；三页冒烟全 200 / 0 异常（系统浅色下 index/about/404 三页 `data-theme=light` 一致）；回归 **46/46**；`node --check` 8/8；`build_emoji.py` 幂等；上线前审计第五轮 PASS WITH WARNINGS（BLOCKER 0；报告与隔离清单仅本地 `docs/`，无新增隔离项）。


## 2026-12-20 · 第二十八次推送（07:2x，v1.0 修订 3 —— 404 整页换色与 Logo 回主页修正，版本仍为 v1.0）

**v1.0 第三次同日修订：修复 404 页点击空白只在 Logo 宽度竖条换色（改为整页画布随主题切换）、404 Logo 链接由写死域名改为 `index.html`（与 About 底部 Logo 一致）；`v1.0` 标签与 Release 再次平移至本次提交，`DarkEmoji-v1.0.zip` 重传**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08`；`vectors.json` 零差异）。软件版本仍为 **v1.0**（页脚/README/头注未变）；`7d21603`、`c00334c` 继续算入 v1.0，`v1.0` tag 与 GitHub Release 同步平移，附件重建替换。
- **404 整页换色修复（`7d21603`）**：404 页 `html/body` 为居中 flex 布局、`body` 未设宽度会被内容撑开（英文「PAGE NOT FOUND」约 247px，换成中文「页面不存在」后缩到 Logo 宽度 160px）；且头部脚本只给 `<html>` 画了一次随机背景色，`applyTheme()` 只重绘 `<body>` 背景 → 点击空白只能在窄竖条里切换两种颜色。修复：`applyTheme()` 同时更新 `document.documentElement` 与 `body` 背景；`html, body` 增加 `width: 100%`；body 内联脚本 sha256 重算并同步 CSP（新哈希 `m4D7v…`，两段脚本哈希 2/2 匹配）。无头验证：桌面 1280×800 与手机 390×844 点击空白处，`html` 与 `body` 背景同时整页翻转，六语言 7 情景 7/7 通过、0 CSP/console 报错。
- **404 Logo 回主页链接（`c00334c`）**：原写死 `https://darkemoji.com/` → 改为 `href="index.html"`，与 `about.html` 底部返回 Logo（`#backBtn`）完全一致（中途 `d7db0ff` 的根相对 `/` 已被本提交取代）。无头验证：解析为 `/index.html`，点击 Logo 正常跳回首页（title `DarkEmoji`），0 报错。
- **验证**：回归 **46/46**；`node --check` 8/8；`build_emoji.py` 幂等；404 内联脚本语法与 CSP 哈希匹配；无头桌面/移动换色与语言矩阵通过。


## 2026-12-20 · 第二十七次推送（07:1x，v1.0 修订 —— 404 六语言与俄语数词修正，版本仍为 v1.0）

**v1.0 再次同日修订：404 页六语言自包含本地化、俄语两条 v6.4 提示改数词无关句式、H3 iPhone 真机复验关闭；`v1.0` 标签与 Release 再次平移至本次提交，`DarkEmoji-v1.0.zip` 重传为最新版本**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08`；`vectors.json` 零差异，v8 密文双向兼容）。软件版本号仍为 **v1.0**（页脚/README/CHANGELOG 头注不变）；本次提交 `03a09c5` 继续算入 v1.0，`v1.0` tag 与 GitHub Release 同步平移，附件 `DarkEmoji-v1.0.zip` 重建替换。
- **404 页六语言本地化（`03a09c5`）**：`404.html` 保持完全自包含（无外部请求/无语言包），内嵌 en / zh-Hans / zh-Hant / ja / ko / ru 词典（`PAGE NOT FOUND` / `页面不存在` / `頁面不存在` / `ページが見つかりません` / `페이지를 찾을 수 없습니다` / `СТРАНИЦА НЕ НАЙДЕНА`）；语言规则与主页一致——`localStorage.language` 手动选择优先（未知存储值回退英文，与 `getTranslation` 一致），否则按 `navigator.languages` 检测，不支持的语言回退英文；同步 `<html lang>`；仅修改 body 内联脚本，重算 sha256 并更新 CSP 的 script-src 哈希（两段脚本哈希 2/2 匹配）。无头 Chrome 8 种情景（zh-TW / 存储 ja / ru / ko / zh-CN / en / 存储 fr / 系统 de）8/8 通过，0 异常、0 CSP 报错。
- **俄语两条提示修正（`03a09c5`）**：`language.js` ru `decPredCleaned` / `encPredDirty` 改为不依赖俄语数词变格的句式，任何计数（0/1/2–4/5+）语法成立，并用词与 About 俄语统一（`невидимые форматирующие символы`）：`Из входа автоматически удалены посторонние символы (невидимые форматирующие символы и т. п.): {0}`；`Во входе есть невидимые форматирующие символы: {0} — они будут зашифрованы как есть (без очистки)`。
- **H3 关闭**：用户 2026-12-20 在 iPhone Safari 真机做简单加解密测试通过；回归清单 H3 勾选关闭（55 条全部正常/已修复，0 待处理）。
- **验证**：回归 **46/46**；`node --check` 8/8；`build_emoji.py` 幂等；无头 Chrome 三页冒烟全 200 / 0 异常 / 0 失败请求（404 默认渲染 `页面不存在`/`lang=zh-Hans`）；上线前审计第四轮 PASS WITH WARNINGS（BLOCKER 0；报告与隔离清单仅本地 `docs/`，无新增隔离项）。


## 2026-12-20 · 第二十六次推送（06:5x，v1.0 修订 —— 粘贴容错与 About 说明，版本仍为 v1.0）

**v1.0 同日修订：富文本编辑器粘贴污染修复（最终方案＝码点门 + 粘贴口清洗 + 报数提示）、加密侧撤销消毒只报数、About 六语言说明同步；`v1.0` 标签与 Release 平移至本次提交，发布包 `DarkEmoji-v1.0.zip` 重传为含本次修复的版本**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08`；本轮无任何加密格式、头字段或 `vectors.json` 变动，v8 密文双向兼容）。软件版本号仍为 **v1.0**（页脚、README、CHANGELOG 头注均不变）；本次 5 笔提交算入 v1.0，`v1.0` tag 与 GitHub Release 同步指向本次修订后的提交，附件 `DarkEmoji-v1.0.zip` 以同口径重建替换。
- **粘贴污染根因（B 站发布框）**：B 站动态发布框是 `contenteditable` DIV，粘贴密文时会在文本最前注入一个 U+200B（零宽空格；取证：`CP=67/64 EXTRA=[200B… 0020 … 000A] MISSING=[]`），落在 24 字形公开头部的第 0 位，把整个头部序列挤错一位，版本/进制/bodyLength 解坏 → `INVALID_CIPHER`（尾部空格与换行此前已被「表外字形跳过」语义吸收，旧免疫失效的原因正是：控制符不属于字形 + 落在严格逐位的头部区）。
- **修复演进（`5d3d0c5` → `2e18084` → `26afc7b`）**：
  - `5d3d0c5`（v6.3）：加解密双侧白名单消毒（剥离隐形格式控制符；`sanitizePastedCiphertext`/`stripFormatControls`）+ 回归 41/41。
  - `2e18084`（v6.3.1）：预测框不显示（预测路直读原值未过消毒）→ 消毒下沉中央解析器 `extractEncryptionParametersInWorker` → 42/42。
  - `26afc7b`（v6.4，最终方案）：撤销加密侧消毒（明文一个字符都不动），解密改**码点门**——头部解析用「头部字母表码点集」门（`parseHeaderFromText`），正文解码用「本单 1024 字形码点集 ∪ 头部门」门（`buildStreamGateCps`，最紧档 533–580 cp，对合法密文可证恒等；含代理对劈裂救场）；旧「表外字形跳过」保留为第二层、AEAD 为第三层（表内真字形被换/删/插照旧 fail-closed）；解密框**粘贴口清洗**（原生粘贴事件与 Paste 按钮，仅解密模式；`cleanPastedCiphertext` 认得密文才清理，非密文原样放行）；解密预测框新增报数行 `decPredCleaned`（N 个外来字符已自动清理）；加密侧零消毒、只报数：预测/实时预览顶部加 `encPredDirty` 提示（含不可见格式字符将原样加密、不做清理）；`language.js` 六语各增 2 键；`window` 导出 `cleanPastedCiphertext`、`countFormatControls`。
- **About 文案（`923a184`、`9841e31`）**：六语言同步更新三处——§4 `d3` 增「解码前先滤掉不属于本条密文字形表的杂字符（编辑器塞入的零宽空格等）」、`e1` 增「加密不改动你的输入：含不可见格式字符也原样加密，只在输出框提示」、§9 `tips` 增「编辑器塞入的不可见格式字符在粘贴进解密框时自动清理并提示，不影响解密」；随后按「每条信息只说一次」精简（简中 e1 103→82 / d3 179→164 / tips 236→181 字）。
- **验证**：回归 **46/46**（旧消毒器用例替换为 11 项门禁/粘贴口用例：B 站形态可解且计数=3、合法密文过门恒等、206A/180E 等隐形控制符全剥、载荷原子零接触、v11 专属字形经 v11 门零接触、代理对劈裂复原、真字形篡改 fail-closed、加密侧零消毒原样还原、`countFormatControls` 只数不改、中央解析器免疫+报数=3、`cleanPastedCiphertext` 清洗/透传）；`node --check` 8/8；`build_emoji.py` 幂等（`worker-sources.js` 未变）；无头 Chrome 三页冒烟全 200 / 0 异常 / 0 失败请求（index 13 请求、about 6、404 1），新提示文案渲染正常；上线前审计第三轮 PASS WITH WARNINGS（BLOCKER 0，报告与隔离清单仅存本地 `docs/`）。
- **已知小项（不阻断）**：俄语 `decPredCleaned` / `encPredDirty` 在 `{0}` 为 1 或 2–4 时数词变格不够精确，待后续优化；iPhone Safari CSP 真机复验（H3）仍需用户侧完成。


## 2026-12-20 · 第二十五次推送（03:2x，v1.0 正式发布）

**v1.0 正式发布：高成本 KDF 档位预测降级、下载文本扩展名白名单统一、进度条与解密回执、About 隐私政策 §12 与六语言校对、上线前审计清理、正式站 SEO / 图标 / 版权行 / theme-color / JSON-LD**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08`；本轮无任何加密格式、头字段或 `vectors.json` 变动，v8 密文双向兼容）。
- **v1.0 正式版本与版权行**：软件正式版本号定为 **v1.0**（两页页脚 `.site-version`、README 中英标题、本文件头注）；两页页脚扩为 `© 2025–2026 planenalp · MIT License · v1.0`（2025 年建站，区间 2025–2026；`LICENSE` 版权行同步 `2025-2026`）；`MIT License` 链接仓库 `LICENSE`（新标签页），样式以 `.footer .site-version a` 抵消页脚胶囊规则。页脚三按钮与版权行间距：桌面 灰框→按钮 20px / 按钮→版权文字 10px（字形 9px），≤768px 两处同降 10px（`de00ff8`；中间曾试 20/20 对称，按用户决定 `32458be` 回滚）。
- **高成本 KDF 档位预测降级（`8a706c5`）**：Argon2id 1024/2048 MB 与 PBKDF2 50M 三档下，实时预览与后台校准不再真跑 KDF（根治 iPhone 选 Argon2id 2048 秒刷新崩溃）；输入文字时输出框直接显示纯算术尺寸/耗时预测；预测末尾追加六语提示（`predArgonMemWarn`：约 1/2 GB 内存、低内存设备可能失败或崩溃；`predPbkdf2SlowWarn`：迭代次数极高、加解密耗时较长）；解密侧预测按密文头部 KDF 档追加同提示，并顺带修正 PBKDF2 解密固定耗时恒 250ms 默认（拼 `tierKey`）。全设备统一，无设备判断。
- **下载文本扩展名白名单统一 + 删除 legacy base64 分支（`0a56c90`）**：解密下载侧原 63 项 `TEXT_LIKE_EXT` 改为共用加密侧 77 项 `TEXT_FILE_EXTENSIONS`，修 `sass/vue/svelte/kts/m/mm/cc/cxx/zsh/fish/graphql/gql/proto/sub` 等文本文件解密后点下载报「Base64 转换为二进制失败」；删除不可达 legacy base64 分支及死链（`base64ToBinary` / `_base64ToBinary_sync`、`emojiCipher.base64ToBinaryInWorker`、worker 两个 base64 任务、i18n `alertBase64ToBinaryFailed` ×6、notify 长键条目），重建 `worker-sources.js`。
- **About / README 文案**：隐私说明独立为 §12「Privacy Policy」（六语，`99058e0`）；§5 `optKdf` 末尾补高成本三档不实时出密文预览的说明（六语）；§11 `privNote` 补 localStorage 校准缓存；§4 `procTrust` 六语「没有任何网络请求 / with no network requests」改为「整个加解密流程在浏览器内完成，不会向任何服务器发送你的数据」（`346dbd5`）；README 特性 / 隐私 / 浏览器支持同步高成本档、`.gz` 下载、校准缓存（`2a4035a`）；移除 beta 期「不向后兼容」声明（`669e919`）；六语言校对修 11 处（ru 乌克兰字母 `і` 与软音符、ja 汉字「解包」、ko `gzSizeB` 三处、ja/ko About 链接等，`69d902f`）。
- **进度条 / 输入输出**：三个进度条控件图标 14→20→30→25px（`53c534d`/`d059b43`/`456ba07`）；两套手写进度条外壳收拢为共享 `createProgressBarShell()`（`64f719e`）；上传文件解密后的输出框 caption 末尾附还原文件尺寸（`c99171e`）；移除旧 `content.txt` 粘贴文本别名（`da38d0f`）。
- **上线前审计与清理**：按扩充版清单执行两轮审计均 PASS WITH WARNINGS（BLOCKER 0）；删死代码 D1–D4（`language.js` 重复 `closeDropdowns` 死副本与 `window.currentLanguage` 死导出、`emojiCipher.js` `binaryToBase64InWorker`、`index.js` 4 行占位注释，`b928927`）；删 `dev/sw-stream-exp` 与失效 `dev/argon2-test.html`；`.gitignore` 增 `.env` / `.env.*` / `*.key` / `*.pem`（`d041452`）；清本地探针残留约 2.96 GB；回归清单更新为 53 回归 + 1 待办（H3 iPhone Safari CSP 真机复验，用户侧）。
- **正式站 SEO / 图标 / 体验（`6685c6f`）**：两页补 `meta description`、`canonical`、Open Graph 与 Twitter Card（`summary_large_image`，配 `assets/og-image.png` 1200×630 品牌图）；新增 `assets/icons/`（apple-touch-icon 180、192 any、512 any、512 maskable）、根 `favicon.ico`（16/32/48 三尺寸 PNG-in-ICO）、`site.webmanifest`（standalone，含 maskable）、`robots.txt`、`sitemap.xml`（2 个 URL）；两页 `<noscript>` 顶部加中英双语提示条（`.noscript-notice`，仅禁用 JS 时显示）。404 页保持自包含未动。图标与 OG 图由无头 Chrome 从品牌 SVG 确定性渲染。
- **theme-color 与 JSON-LD（`e118251`）**：两页 `meta name="theme-color"`（深色 `#000000` / 浅色 `#face64`）；内联引导脚本首屏按实际主题（存储优先，否则系统）写入并重算两页 CSP sha256（index `ON60…`、about `/AW/…`）；`index.js` 的 `applyThemeAttribute` 与初始化同步（点击标题切换、系统自动跟随、手动存储覆盖三路一致）。两页内联 JSON-LD：index `WebApplication`（类别 / 平台 / 免费 Offer / MIT license）、about `WebPage`（`isPartOf` WebSite）；实测 CSP 0 违规（非执行数据块无需 hash）。
- **验证**：回归 **35/35**；`node --check` 9 个文件通过；`build_emoji.py` 幂等；无头 Chrome 各轮全过——高成本档 E2E 31 项、文档/页脚 38 项、元数据/图标/noscript 24 项、theme-color/JSON-LD 15 项、页脚间距 4 组（0 异常 0 失败请求、CSP 0 违规）；`vectors.json` 与上次推送零差异。
- **发布物**：tag `v1.0` 与 GitHub Release；附件 `DarkEmoji-v1.0.zip`（`git archive` 生成，仅含仓库跟踪的 60 个上线文件，不含本地 `docs/`、`dev/`、`notes/`、`.workbuddy/`、`.git-local/` 等）以及 GitHub 自动生成的 Source code zip / tar.gz。


## 2026-12-19 · 第二十四次推送（14:3x，12:57 前的最后一版）

**GB 级大文件下载链路（FSA 流式 / 紧凑密文输出）、FSA 完成边界与进度条体系、模式切换状态一致性、进度条前段压缩、About 文案补齐、全站调试日志清理、六语言文案校对**

- **⚠ 格式：信封 v8 保持不变**（`ENVELOPE_VERSION=0x08` 与上次推送一致，vectors 与 `test/` 零差异）——本轮全部是实现层与文案层改动，v8 密文双向兼容，无作废。
- **GB 级大文件下载链路（安全加固轮之后最大的一轮）**：Chromium 无法读/流/下载超过约 512 MiB 的单个 Blob（448 MiB 可用、512 MiB 即失败），1 GB 视频密文（约 3.4 GB UTF-8）因此预览空白、直连下载报网络错误、gzip 下载失败。三层解法：① 密文/明文以 **Blob parts** 存放并携带小型预览头，`File System Access`（FSA）流式写盘，`gzWorker` 以 4 MiB 分块 + ack 握手节流（`ec40f97`）；② **无痕/隐私窗口**把 Blob 存储放在内存里且总量封顶 2 GB，>300 MiB 正文改由加密 worker 以 transferable 2 MB 批次回传**紧凑密文字节**（IV + AEAD 段，约 1× 正文体积）存进 `encryptState.outputCompact`，下载时按预计算 UTF-8 字形表 `createGlyphByteExpander` 现场展开成字形流（`a62fa8a`）；③ 解密明文同样在 Blob 分块跨过 **1 GiB** 时切到 `Uint8Array` 分块（`plainSink.memoryAfterBytes`），且**开始新加密/解密即释放**本模式旧结果与对侧模式的大缓存，避免陈旧缓存叠到 2 GB 天花板（`c59219c`）。实测（无痕 Chrome 159）：996 MiB 全链往返通过——密文 3,293,934,542 B、gz 1,493,201,309 B（gunzip 哈希相符）、解密还原 mp4 哈希与原文件一致；1100 MiB 轮 7 个 Blob 分块 + 2 个 Uint8Array 分块共 1,153,433,600 B 还原一致。
- **FSA 下载「完成边界」的连环根因修**：`writable.close()` 在 Chromium 里会在 `.crswap` 改名为最终文件之后**继续挂起十几秒**（提交/扫描），期间浏览器仍占着文件，导致——进度条卡在 99%、还原/下载按钮狂转、刚下载的文件拖回解密报 `NotReadableError`。中途试过读侧绕路（有界重试 250ms→2s 退避 3 分钟窗口 + 一次性「文件被占用」toast `toastFileBusyWaiting`；拖放时同步捕获 `getAsFileSystemHandle()`、失败时用 `FileSystemFileHandle.getFile()` 刷新陈旧的 File 引用），最终定位到**正确语义**并收拢为一笔根因修（`b61fde2`）：**FSA 下载只有当 `writable.close()` resolve 才算完成**——直连/还原/紧凑保存全部 `await close()` 后才报成功，gzip 流式路径在 close 挂起期间显示明确的**非绿「最终化中」态**（`progressFinalizing` 六语言、控件禁用），resolve 后才转 100% 绿并隐藏；读侧绕路相应回退，真正的 `NotReadableError` 现在报「读取文件失败」而不是误归因于密码（`1906674`/`63f1e14`/`5e530b6`/`80c2892`/`e978b7f` 完整链条保留在历史里）。
- **大文件下载进度条（补齐交互）**：FSA 流式保存（大密文直连、紧凑字形展开、还原后的大二进制）是带 ~19s `close()` 尾巴的长任务，此前只有按钮转圈。现抽出共享控制器 `createDownloadProgress()`（gzip 也改用它，行为不变），**接受保存对话框即挂条**（先于首字节），写入循环经 `hooks.onProgress` 逐字节回报（实测 ≥8 次单调步进），末字节后条满但**不转绿**并禁控，`close()` resolve 才给 100% 绿 + 释放按钮；条上停止按钮经 `__DOWNLOAD_STOPPED` 协作式取消（条回 0%、writable `abort`、无成功态、无 alert）。锚点下载（单 Blob / 字符串分块 / 文本 / base64）**故意保留纯转圈**——浏览器下载管理器无可观测进度，硬做进度条就是「挂上即 100%」的假装饰（`f797a08`）。同时统一成功反馈：两条锚点密文分支补 `finishDownloadUI()`（原仅定时清 `is-processing`、600ms 窗口会被下一次点击吞掉），被停止的 .gz 任务不再闪现已保存态（`e0830b5`）。
- **模式/输入/清空的状态一致性审计修**（`1a61607`、`5877a98`）：修六处串台问题——清空输入未清 `cachedInputData`、未撤在途预测，导致上传文件在切回时复活、陈旧预测回填输出框；解密改密码或新密文非法时旧明文仍可显示/复制；清空 Output 框后隐藏结果仍可下载/复制且缓冲存活；在途预测在 `switchMode` 后写进对侧模式的框；`switchMode` 未撤换预测；失效辅助函数清的是**当前**模式的 `outputCache` 而非**被失效**的那个。现输入/密码/选项变更会先抹掉陈旧的框再排新预测，`beginFreshInput()` 统一覆盖拖放与选择器上传，解密预测在「未展示过结果」时挺过密码变更，`update*Prediction` 在每次 await 后复核 mode/seq/result；从解密切回加密时按解密侧对称地重排上传文件的体积/耗时预测。
- **进度条前段压缩**（`6d1e6a9`）：流式主体之前的所有阶段（setup / KDF / hkdf / 头部解析）不论文件多大都在 ~1s 内完成，墙钟时间全由字节驱动的主体占据——此前加密一上来就吃掉 28%、解密 26%，中段看着像「跳到一半再爬」。现权重改为**加密 1 | 2 | 1 | 93 | 2**（KDF 带保留 2..5，即最高档参数下仍可见 3% 行程）、**解密 头部 0-1 / KDF 1-4 / hkdf 4-5 / 主体 5-97 / 收尾 97-100**，主线程前奏标记同步压到 1..4、解密密钥派生标记 26→5。字节格式零变动。
- **About 文案补齐**：§8 六语言补**压缩下载（.gz）体积约为原文两倍以内**的说明（`03334f1`）；同节六语言**桥接 Base 讨论**——原文直冲「但并非越大越好」却从未介绍它所争论的 Base 选项，现先点名输出基数是拉小体积差的那颗旋钮（每字形位元数越多 → 字形数越少），再落到「并非越大越好」的两侧损耗推理并收在 Base1024；同时**单位术语不再在同一语言内混脚本**：zh-Hans 字节/位比特、zh-Hant 位元組/位比特、ja バイト/ビット、ko 바이트/비트、ru байт/бит（「256-bit AEAD」一并本地化），en 保持英文（`c708f0f`）。
- **全站调试日志清理**（`596f2ff`）：FSA/gzip 下载路径（`finalizePickedWritable` / `saveWithProgress` / gz 流式下载）每次保存都会打印 finalizing / finalized / MiB 行，连同已无用的 label 入参与 `updateProgress` 内一行注释掉的 `console.warn` 一并删除；生产用诊断（`console.error` / `console.warn` 的回退通知与失败报告）有意保留。
- **六语言文案校对**（`8a1fe8f`）：修 ja/ko/ru 的 `Emoji` 术语违反本地化惯例、`optBase` 内的字面 markdown、日语语法与简体中文泄漏、韩语/俄语语法、跨页链接与标题的本地化、PBKDF2/Argon2id 措辞、英语符号。
- **验证**：回归 **35/35**；`vectors.json` 幂等（与远端零差异，格式冻结未被扰动）；无头 Chrome 159（http + file://）+ CDP 探针链：`_readpath_reach_probe` 19 PASS、`_gz_progress_probe` OK、`_gz_bytes_probe`、`_download_guard_probe`、`_compact_output_probe`（字形流与旧路径逐字节相同）、`_huge_stream_probe` / `_huge_file_probe`（130 MiB UI 轮 429,930,751 B 密文精确直写、194,897,521 B gzip 流）、`_plain_switch_probe`、`_dl_direct_progress_probe`、`_mode_state_matrix_probe`（场景 B–S）；3s 注入式 `close()` 延迟探针验证「挂起期为非绿最终化态、resolve 后才成功」。

## 2026-12-19 · 第二十三次推送（最终交接，03:13）

**信封 v8（nonce 8+4、22B AAD）、三页 CSP、About §3 强度指南 + §11 免责声明、About 样式外置与内联 display 迁移、t=3 标签、页脚语言按钮本地名、密码忽略提示即时化、档位文案对齐**

- **⚠ 格式变更：信封 v7 → v8**（`ENVELOPE_VERSION=0x08`；v7 及更早密文全部作废）：① nonce = `baseIV[0..7]`（8 字节随机前缀）‖ `uint32LE(段号)`，用满 12 字节 baseIV（段号上限 2^32 段 ≈ 4 PiB）；② AAD 15B → 22B：`[0xDE,0x08] ‖ 前缀 8B ‖ 段号 4B ‖ isFinal ‖ flags(bit0=hasPassword) ‖ bodyLength(u48LE)`；流式加密早期不知总长，故 bodyLength 只在末段 AAD 写真实值（其余段填 0），flags 与前缀每段都写；`encryptStreamInit`/`decryptStreamInit` 新增 `hasPassword` 入参；`NO_PASSWORD_SECRET=envelope-v8`；vectors `--gen` 重算，回归 35/35。
- **CSP meta（安全加固第 2 条）**：三页均加 Content-Security-Policy meta。index / about：`default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: 'sha256-<内联引导脚本 hash>'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'`；404 自包含页用更严策略（`default-src 'none'` + 两个内联脚本 sha256 + `style-src 'unsafe-inline'` + `img-src data:` + `base-uri 'self'`）。注意：改页面内联引导脚本必须重算该页 hash；`'wasm-unsafe-eval'` 需 Safari/iOS 16+。
- **About 页**：新增 §3「如何把强度拉高」（密码第一要素 / 两个互斥强度旋钮 / 强度拿时间换 / 与其它选项无关 / 接收方付同代价与 2048 内存风险），原 §3–§9 顺延为 §4–§10；新增 §11「免责声明与隐私说明」（两段免责声明 + 隐私说明；微调两处：补「法律另有强制性规定的除外」、把「网络环境」改为设备/浏览器/自身操作）。六语言同步。
- **About 样式 / index 内联迁移**：About 自有样式外置 `src/css/about.css`（88 行逐 token 守恒，落位 `index.css` 之后）；`index.html` 的 4 个 `display:none` 迁入 CSS（JS 显示分支写显式自然值），10 个首帧 `opacity:0` 护栏保留内联（常驻 CSS 做不到仅首帧隐藏）。
- **文案**：Argon2id 内存标签六语言加 `, t=3`（俄语保持原字序），About 六语言同步；About `optKdf` 档位列表、高内存说明与 README 同步为 64–2048 MB（清理 32–1024 旧口径）。
- **页脚语言按钮**：显示当前语言本地名（简体中文 / 繁體中文 / English / 日本語 / 한국어 / Русский），下拉菜单仍英文按字母序。
- **密码忽略提示提前**：无密码密文但输入了密码 → 点击解密后解析头部即弹 toast（6ms 级、解密开始前），删除解密完成后的重复提示与不再使用的 `passwordIgnored` 返回字段。
- **验证**：回归 35/35；Chrome 159 无头 CDP（http + file://）：三页 CSP 违规 0、4 组加解密往返全过（原生 / Argon2id × AES / ChaCha）、语言/主题/404 正常、负向注入未授权内联脚本被拦；About 七视口逐字节渲染对照；toast 6ms 出现 vs 解密 247ms 完成；六语言按钮遍历和单行/居中验证。**待 iPhone 真机复验 CSP（Safari 16+ 的 WASM 内存档）**。

## 2026-12-18 · 第二十二次推送（21:47 后；推送点 `e0e1bac`，本段 2026-12-19 补记）

**信封 v7（档表去 32 加 2048）、下载守卫、顶部提示统一 + notify.js、下载菜单滑出、大文件只读锁修复、页脚三钮居中、Maximum 默认 2048、死代码清扫、仓库卫生**

- **⚠ 格式变更：信封 v6 → v7**（`ENVELOPE_VERSION=0x07`；v6 及更早密文全部作废）：Argon2id 内存档去掉 32、末尾加 2048（64 / 128 / 256 / 512 / 1024 / 2048 MB，t=3 p=1）。2048 标称档实际 `memKiB=2080704`（约 2031.94 MiB，库硬上限，标称差 0.8%）；新档只许末尾追加。vectors `--gen` 重算，回归 35/35。
- **下载守卫**：当前输入没有完整跑过一次加密/解密就点下载 → 顶部提示并拦截，不再静默下载旧结果；空页面沿用「没有可下载的内容」，有输入未跑才提示先加密/解密（.txt 与 .gz 同规则）。
- **提示体系统一**：全站 26 处 `alert()` 改为顶部黄底 toast（`notify/notifyRaw` 单通道；3 秒/6 秒分级 + 长文加时 + 穿透式悬停暂停），并拆出独立 `src/js/notify.js`（加载序 language → notify → index；about/404 未载）。
- **下载菜单**：两选项改为上滑出/下滑入（刚体贴裁剪边）；按压缩放；两行文案缩短为 Direct / Compressed（六语言），修 iPhone 截断。
- **大文件切模式只读锁修复**：`hasUploadedFile` 补认 `isStreamedEncryptFile`（>8MiB 流式加密形态），锁回切后输入框不再可打字。
- **页脚三钮**：改 `1fr auto 1fr` 网格 + `justify-self`，中间语言按钮恒定居中、两侧恢复自然宽度。
- **Maximum 预设**：Argon2id 默认档 1024 → 2048。
- **死代码/仓库卫生**：删上传侧不可达堆 join 分支；清理 JS/CSS 死声明、死亡选择器、注释掉的代码与零引用加密辅助函数（worker 镜像重建）；删 `.cursorindexingignore`；`docs/` 转为本地专属；两个被强制入库的探针出库。
- **验证**：回归 35/35；相关探针（下载守卫、通知、菜单、大文件锁、2048 档、页脚等）在本地 test/ 通过。

## 2026-12-18 · 第二十一次推送（05:20）

**信封 v6（流式分段认证加密）+ v6.1 真机修复轮 + gzip 下载容器 + 解密侧「上传即预测」**

- **⚠ 格式变更：信封 v5 → v6，v5 及更早的密文全部作废**（铁律：不做旧格式兼容）。新密文由 v6 生成，只被 v6 解；旧密文解密会得到明确的格式拒绝。
- **信封 v6：流式分段 AEAD，单一全尺寸管线**（不分大小双路径）。密文 = `[12B 基础 IV][段0 密文‖标签]…`，段明文 ≤1MiB；每段随机数与段号绑定、附加认证数据带「末段」标记，防段序重排/删除/复制/截断；任何一段验不过即整体失败并拒绝吐部分明文。从此 GB 级文件与一段短文本走同一条路，全程流式、不整档驻留内存。
- **v6.1 真机验收修复轮**（字节格式与 v6 一致，v6 密文照解）：
  - **压缩探测回退**：先试压前 16MiB，无收益整份改走不压缩（密文内的方式字节如实记 0）。恢复 v5 的「取小」保证——短文本不再因盲选 deflate 而变长。
  - **压缩管道背压**：修复浏览器压缩实现对大文件无界排队导致的 GB 级压缩内存溢出崩溃（与物理内存无关，是浏览器单标签页堆上限）。
  - **完整性自检改滑动窗口**：前 8MiB 逐段全检，超出部分按窗口抽样（末窗必验），任何体积常开。100MB 级自检耗时明显下降。
  - **主线程 Blob 化**：超大密文与会话明文以 Blob 分片存放，不再以字符串驻留 JS 堆。
- **下载可选 gzip 容器**：输出区下载按钮展开两个选择——`直接下载` / `压缩下载`。压缩下载产出 `DarkEmoji-<时间戳>.gz`（内部信封的压缩方式不变，只是外层容器换成通用 gzip，任意工具可解）。iOS 走系统分享面板。
- **透明 `.gz` 解密**：上传 `.gz`（或任意文件带 gzip 魔数）自动先解压再解密切文，无需手工先解开；小文件全量解、大文件流式解。
- **压缩下载进度条**：改在专用 worker 里跑压缩，进度条按速率预算推进（不依赖压缩器产出字节），彻底修复「随机数据大文件卡 4%」；停止能真实回退到 0。
- **输出区预测 + 本机耗时校准**：输出区显示三行——预计输出 / 直接下载尺寸与耗时 / 压缩下载尺寸与耗时；耗时优先用本机真实加密回灌的实测速率，其次两点微基准，最后按公式估（Argon2 按内存档折算）。
- **解密侧「上传即预测」（只读，零新增风险）**：解密模式下拖入/选文件/粘贴密文，**不必点解密**，输出区立刻显示预计还原尺寸（两态区间）与耗时，带密码的密文额外提示「需要正确密码」；`.gz` 与 `.txt` 各按各的读法。尺寸读自密文**公开头部**（24 个字形），密码只决定用哪把钥匙、不决定配钥匙耗时，故未填密码也能预测。**全程只读不写**：六个选项变量在任何场景前后逐字节相等，「点解密时自动选中原加密选项」的既有行为一行未动。两条边界修：解密成功后再拖新密文会自动重触预测（不必先手清输入框）；缺密码/密码错误的弹窗点确定后**不再清空**预测（失败的解密不碰公开头部，预测依旧为真）。
- **未加密/未解密就点下载 = 弹提示并拦截**，不再静默下载旧结果（六语言文案）。
- **下载菜单对齐与交互**：菜单改为输出区按钮行的网格流内元素（与下载格共享列轨道、结构级对齐，根治固定层在缩放/DPR 分数下的错位与 iOS 捏合漂移）；按压变色、外点关闭、边框跟随高亮、页面级菜单层级等多处修正。
- **大文件提示全端化**：>100MB 上传、>500MB 密文解密均弹提示（原仅移动端的触屏探测会误判触屏 PC）；默认文件名 `content.txt` → `Text.txt`（旧名仍识别）。
- **About 页**：六语言同步说明 v6 的分段认证、试压回退（e2）与自检抽样窗口（e8）。
- **验证**：加密格式回归 35/35；解密预测探针 12/12、重触发探针 14/14、失败保留探针 16/16（均含「六选项变量逐字节相等」不变式与反向对照）；100MB 级加密/下载/分享 iOS 与桌面真机验收通过。
- **仓库卫生**：`.gitignore` 收拢探针临时目录与本地伴生仓规则；调试期临时记录脚本已在推送前全部摘除（`index.html` 净零）。

## 2026-12-16 · 第二十次推送（07:26）

**About 页加解密流程重写 + 信封 v5（压缩/头部优化）+ 多项修复**

- **About「三、加解密算法：完整流程」重写**：加密 8 步 / 解密 4 步 + 信任总结，全部对照真实代码撰写，六语言新写；原「加密算法」三条说明并入「四、各个选项是什么意思」的「加密算法：」一条。解密第 1 步补充：选项菜单自动切换到密文记录的值、无密码密文带（错误）密码照样能解并有弹窗提示。
- **信封 v4 → v5（旧密文一律作废，铁律）**：
  - 压缩只跑 deflate 一遍、与"不压缩"二取小（gzip 通道删除——与 deflate 同一 DEFLATE 引擎只差几字节容器头，跑两遍纯浪费；大文件压缩耗时减半）。
  - 公开头字母表换成本序规则重新生成（v4.0 中 ≤7 字节成本带内哈希选取并打乱）：平均 8.42 → 4.50 字节/字形，头部约 202 → 108 字节，**每条密文净省近 100 字节**。
  - 冻结测试向量 `--gen` 重算，回归 18/18。
- **修复"快速刷新时三个文本框短暂消失"**：visibility 过渡延迟此前不区分方向，防闪屏门控释放时被一起延迟 0.3s；延迟改为只作用于收起方向（桌面+移动共 8 条规则），恢复即时、淡出动画保留。
- **加密下载文件名统一**：大文件分块下载不再叫 `darkemoji-<字符数>-chars.txt`（调试遗留名，且泄露明文规模），与其余出口一致用 `DarkEmoji-<时间戳>.txt`；解密下载本就统一还原原始文件名，核查无分叉。
- **清理"超大文件引用"死码**：保险丝从未被触发（两端均为死路径），连同 4 组六语言文案一并删除，行为零变化。
- 真机验证：加解密往返（含大文件）、About 六语言、快速刷新、下载命名，全部通过。

## 2026-12-15 · 第十九次推送（23:08）

**全站字体统一**

- `body` 的系统字体栈（原被注释掉）正式启用，作为全站唯一字体来源：`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`。
- 新增全局规则 `button, input, textarea, select { font-family: inherit }`，修复表单控件不继承字体、各自用浏览器默认字体的问题（原本三个输入框的灰字因此不一致）。
- 主站 index / about 共用此 CSS：标题、副标题、菜单按钮、页脚 About/语言/GitHub、input/output/password 三个框及其占位灰字全部统一。
- `404.html` 独立的 h1/p 中文字体栈改为同一套系统字体栈（页面内容是英文，原字体栈本就回退 sans-serif）。
- 清理 `input[type=text]` 上冗余的局部 `font-family: inherit`（已被全局规则覆盖）。
- 真机验证：三个框灰字一致、按钮数字无换行/错位，index/about/404 三页字形协调。

## 2026-12-15 · 第十八次推送（21:52）

**开源协议：MIT**

- 新增根目录 `LICENSE`（MIT，Copyright (c) 2026 planenalp），含标准 NO WARRANTY 免责条款；README 中英各加「License / 开源协议」一节。
- 合规补漏：`argon2-bundled.min.js`（argon2-browser，MIT，底层 PHC 参考实现 Apache-2.0/MIT 双协议）打包时丢失了原件署名头，按 MIT「副本须保留署名」要求补回（署名以官方 LICENSE 为准：Copyright © 2021 Antelle）；`@noble/ciphers` 署名头原本就在，未动。
- 按惯例重跑 `build_emoji.py` 同步 `worker-sources.js` 镜像（仅署名头传播，无其它变化）；加密格式回归 18/18 通过。
- GitHub 仓库页将自动显示 MIT 协议标识。

## 2026-12-15 · 第十七次推送（21:37）

**About 页底部返回图标上下间距改为等距 30px**

- 原可见像素间距上 20 / 下 40（2:1 偏斜，观感"上紧下松"）；`.back-wrap` margin 由 `2px 0 18px` 改为 `12px 0 8px`，配合卡片底边距 16 与页脚顶边距 20，图标可见边缘上下各 30px。
- 只改 about.html 页内样式一行（含算式注释），共享的 `.footer`/`.about-container` 边距未动，主页零影响；移动端媒体查询不涉及此 margin，手机上同样 30/30。
- 验证：用户本地目测通过。

## 2026-12-15 · 第十六次推送（21:29）

**输入框占位符文案升级 + 术语/品牌名国际化规范**

- 占位符文案：加密态输入/输出 = `Input text or any file` / `Output Emoji`；解密态 = `Input Emoji` / `Output text or original file`；六语言（英/简/繁/日/韩/俄）全部同步，index.html 英文默认值一并更新（消除 i18n boot 首帧旧文案闪现）。
- 格式规范：按主流 UI 惯例（Apple HIG / Material / Fluent）统一为句首大写、无句号结尾；Password (optional) 系列本就合规未动。
- 术语统一：`Emoji` 作为产品核心术语在全部语言保留英文大写原词，不再本地化（絵文字/이모지/эмодзи → Emoji），避免跨语言歧义。
- 品牌名不译：`mainTitle` 六语言全部统一为 `DarkEmoji`（原 暗表情/ダーク絵文字/다크이모지/Тёмные эмодзи 全部废弃），与域名/GitHub/logo/title 一致；About 页标题与 tooltip（about.js）同步；副标题本就是术语无需处理。404 页与 README 核查无涉及面。
- 验证：node --check 通过；全仓库扫描旧文案与自译品牌名零残留；浏览器六语言 × 加密/解密态占位符与标题目视确认。

## 2026-12-15 · 第十五次推送（19:13）

**iPhone 键盘弹出时输入框自动位移改规则：顶边对齐可见区顶部 10px**

- 问题：旧规则是"框体移入键盘上方剩余空白居中"，实际输入框略偏离居中、密码框完全靠下被键盘遮住半行（且从未接入位移逻辑——监听被注释掉了）、横屏时偶发完全不上移被键盘整个盖住。
- 改法（保持原框架与平滑滚动，只换定位目标）：新常量 `KEYBOARD_TOP_GAP = 10`；CSS 给 `#inputText/#outputText/#password` 加 `scroll-margin-top: 10px`，`scrollIntoView({block:'start'})` 落点正好距顶 10px；JS 每次计算顶边与 10px 的差值，>6px 才平滑滚动（旋转时仍瞬时对齐防打架）；键盘弹出时目标点恒在键盘上方，横竖屏都不可能被遮挡。
- 密码框启用 focus 监听；单行框不做高度压缩只滚动对齐（防振荡熔断护栏保留）；Expanded 输入框仍压缩到可见区（`vv.height - KEYBOARD_TOP_GAP`，魔法数字并入常量）；顺带修正捏合缩放时 `vv.offsetTop` 边界。
- 验证：用户 iPhone 真机实测通过。

## 2026-12-15 · 第十四次推送（17:55）

**iPhone「下载后上传按钮永久失灵」根治：iOS 下载改走 navigator.share 分享面板**

- 现象：iPhone 上只要发生过一次 blob 下载（点过 Download 即触发，无需下载完成），之后所有点击上传按钮都打不开文件选择器（日志实锤：点击同毫秒收到 cancel），刷新页面才能恢复；Chrome iOS 必现，Safari 不出现。
- 根因：`<a download>` blob 下载在 iOS 浏览器外壳（Safari 下载 UI / Chrome iOS 自家下载管理器）关闭面板后残留脏的模态呈现状态，毒化同文档内后续文件选择器；属浏览器外壳 bug（WebKit Bug 321847 家族；Chrome iOS 下载模块 crbug 1027058 家族），页面 JS 无法清除。
- 修复：`iosShareViaSheet()` —— 仅 iOS（含 iPadOS 伪装 Mac 特判）且 `navigator.canShare({files})` 支持时，用 `navigator.share({files:[file]})` 交付文件（走另一个呈现控制器，坏状态机根本不被触发）；分享失败/不支持自动回退原 `<a download>` 路径。两处下载入口（普通下载、大文件分块下载）接入。安卓/桌面行为零变化。
- 排查过程（多轮弯路，已全部回滚未入库）：①下载后重建 input → 面板悬置期换元素无效；②cancel/transition 吞点击、程序化重试打开 → 真机 100% 复现证明 iOS 直接无视非手势打开且毒化后续点击；③保留 blob URL 不回收 → 无效；④检测中毒签名自动刷新自愈 → 有效但治标，根治后删除。最终 `git checkout` 丢弃全部未提交实验，在第十三次推送基线上仅重做 share 方案（+51/−3）。
- 关键认知：iOS Chrome/Safari 的「上传偶需点两次」是 WebKit Bug 321847 通病（弹窗吃掉用户激活，下一次点击必成），与本次「下载后永久失灵」是两个独立问题；后者才是 Chrome iOS 下载管理器 bug。
- 验证：Playwright 仿真桌面/安卓走原路径不变、iOS 分享面板拿到原文件名、iOS 下载→上传链路弹窗正常；用户 iPhone Chrome + Safari 双浏览器实测正常。

## 2026-12-15 · 第十三次推送（15:22）

**iPhone 两个暗 bug 修复：Paste 转圈死等 + 键盘弹出时输入框底边高频跳动**

- 现象一：iPhone 点 Paste 后系统"粘贴"授权气泡卡在中间态时，`clipboard.readText()` 的 Promise 永不 settle，按钮转圈只能靠刷新页面解除。
  - 修复：5 秒超时停转圈（不 abort 读取本身）；超时后迟到授权仍生效——气泡晚点了内容照样自动填入，但仅当输入框仍为空且无更新的粘贴请求（防覆盖用户手输、防连点竞态；顺带修掉原有的"慢结果反超快结果"竞态）。
- 现象二：授权气泡悬置时点输入框，iOS 键盘反复弹出/收起，视口高频 resize 与键盘自适应布局形成反馈回路，输入框底边高频上下跳动。
  - 修复：振荡熔断——键盘可见状态 1.5 秒内翻转 3 次即冻结布局不再响应视口，失焦自动复位。
- 根因关联：iOS 剪贴板有"新鲜复制直接放行 / 陈旧粘贴弹气泡确认"两种模式（解释"有时弹有时不弹"）；卡在半中间时同时诱发上述两个独立故障。
- 验证：Playwright 仿真 6 场景全过（气泡忽略、迟到点击、手输防覆盖、连点竞态、正常粘贴、键盘振荡冻结+失焦复位）。

## 2026-12-15 · 第十二次推送（14:32）

**顶边浮动提示（toast）改为主题反色配色，替换硬编码颜色**

- 原状：`showToast` 内联硬编码 蓝/红/橙底 + 白字，与全站黄黑配色不协调。
- 现状：样式移入 `src/css/index.css`（`.dark-emoji-toast`），复用主题反转对 `--title-active-bg` / `--title-active-color`：黑暗主题 = #face64 黄底黑字，浅色主题 = 黑底黄字；阴影改用 `--shadow-color` 跟随主题。
- 受益提示（全部 4 处 toast 调用）：密文未设密码时密码被忽略、解码文件失败、提取加密参数出错；`type` 参数保留仅作 `data-toast-type` 记录，不再影响颜色。
- 其余 30+ 处原生 `alert()` 为浏览器系统弹窗，不受影响。
- 验证：Playwright（Edge）实测两种主题下计算样式为黄底黑字 / 黑底黄字，符合要求。

## 2026-12-15 · 第十一次推送（14:15）

**主题切换闪烁修复（View Transitions 交叉淡化）+ About 脚本外移 + 图标/favicon 统一 + About-主页错位修复 + README 双语化**

主题切换闪烁（`src/js/index.js` + `src/css/index.css` + `404.html`）：
- 根因（逐帧截屏实测）：0.3s 颜色插值中，背景（黑→黄）与文字（黄→黑）中途经过同一中间色，对比度塌缩（标题最低 51%、按钮 ~68%），文字瞬间"消失再浮现"即用户所见闪烁。
- 修复：主题切换改用 View Transitions API 做「旧画面→新画面」0.3s 交叉淡化（两张全对比度快照叠化，数学上不存在塌缩）；切换期间 `theme-bypass` 抑制逐元素过渡防混染；不支持该 API 的浏览器退化为瞬切；reduced-motion 压到 1ms。实测复测最低对比度升至 64%–84%，用户确认不再复现。
- i18n 启动门控：`html.i18n-boot` + CSS 隐藏 body 直到语言脚本翻译完毕，防英文占位先被画出；3s 兜底释放 + noscript 兜底。

About 页（`about.html` 503→201 行 + 新文件 `src/js/about.js`）：
- 底部 312 行内联脚本（六语言字典+逻辑）外移为 `src/js/about.js`；head 防闪烁引导保留内联。
- 补挂与主页同款 favicon（静态 base64 标签）。

图标重做（`about.html` + `404.html`）：
- About 底部返回图标：箭头 → favicon 同款半黑半黄脸谱（内联 SVG，40px，热区 44px）；404 logo 从 `<img>`+base64 双图重构为同款内联 SVG。
- 最终交互（用户多轮定稿）：默认永远 favicon 原始配色（不随主题反色），仅悬停/键盘聚焦时两色整体反转；404 同步；按压缩放统一 scale(0.95)/0.12s + reduced-motion。

404 页：
- favicon 改为与主页逐字节一致的静态标签，删除 JS 动态设置冗余；h1 与 logo 间隙 +10px；随机主题决定提前至 head 内联脚本并直接涂 `<html>`（消除加载白闪）；主题切换同样走交叉淡化；CSS 全部中文注释译英。

布局错位修复（`src/css/index.css`）：
- `html { scrollbar-gutter: stable }`：About 长文出滚动条挤窄可用宽度导致与主页中线偏 ~8px，恒定预留滚动条空间后两页中线严格一致。

代码卫生：`src/css/index.css` 102 条中文注释全部译英（此前漏扫 CSS 层）、`index.html`/`about.html`/`404.html` 内联区中文注释清零；全仓库注释现已 100% 英文。

README 双语化：英上中下双板块（分隔线），并补充功能特性、隐私说明、浏览器支持、格式兼容说明等章节。

验证：用户 Edge 实测主题切换不再闪烁；三页内联脚本解析通过、CSS 配平、回归 18/18。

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
