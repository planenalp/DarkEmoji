# Changelog

> 记录每次推送到 GitHub 的改动。约定：每次 `git push` 前，在顶部追加一段「本次改动」再一起提交。
> 加密格式自信封 v4 起不向后兼容：v3 及更早的密文一律作废（项目铁律：不做旧格式兼容）。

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
