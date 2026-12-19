// About page: i18n dictionary and page logic (extracted from about.html).
// Theme is bootstrapped by the inline script in <head>; language follows
// the same auto/manual rule as the main page (see detectSystemLanguage).
(function () {
    const T = {
        en: {
            mainTitle: 'DarkEmoji',
            sub: 'Turn text & files into emoji · how it works & security',
            intro: 'DarkEmoji converts text or files into a long string of emoji right in your browser, and turns it back when decrypting. Your content is never uploaded to any server.',
            s1: '1. Two modes',
            enc: 'Encrypt (🔒): type text or upload a file → get emoji ciphertext.',
            dec: 'Decrypt (🔓): paste the emoji ciphertext back → restore the original text or file.',
            s2: '2. Password: the most important point',
            warnT: 'No password ≠ confidential.',
            warnB: 'Without a password, the key is derived from public parameters (a fixed, non-secret value plus the per-message salt), so anyone holding that emoji string can decrypt it. No-password mode only disguises content as emoji. Always set a password for sensitive content.',
            pwdB: 'With a password, a key is derived from your password plus a per-message salt using PBKDF2 or Argon2id, and the content is encrypted with authenticated encryption. The password is never stored and cannot be recovered from the ciphertext.',
            s3: '3. How to raise the strength',
            strIntro: 'The first and most important factor is the password itself.',
            str1: 'A long, complex password that mixes upper case, lower case, digits and symbols, and that you never reuse elsewhere, is worth more than any setting below.',
            str2: 'Besides the password there are two strength knobs, and only one of them is shown at a time: with PBKDF2 you raise the Iteration Count (up to 50M), with Argon2id you raise the Memory value in MB (up to 2048).',
            str3: 'The higher the value, the slower a brute-force attack runs - and the longer you yourself wait. Strength is bought with time; there is no free strength.',
            str4: 'Only those two knobs change the cost of an attack. The cipher algorithm (AES-256-GCM and ChaCha20-Poly1305 are both 256-bit AEAD, the same class), the output base and the Emoji version affect size and compatibility, not strength.',
            strNote: 'One trade-off worth knowing: the strength settings are stored inside the ciphertext header, so whoever decrypts pays the very same cost — the same waiting time, and about 2 GB of memory at 2048. On a phone or an older computer it may simply fail to open. For files you share with others pick a middle tier; keep 2048 for what you keep to yourself, on a device that can handle it, and test with a small file first.',
            s4: '4. Encryption & decryption algorithms: the full process',
            procIntro: 'This section walks through everything the tool actually does with your data, step by step — from pressing Encrypt to the emoji string you copy, and back again when decrypting. Every step runs inside your browser.',
            encFlowT: 'Encryption — what happens to your content:',
            e1: 'Pack: your text or file is wrapped into one small container holding a text/binary flag, the file name (kept so it can be restored later) and the raw bytes. Encryption never modifies your input: even if it contains invisible format characters (zero-width spaces, bidi controls), it is encrypted exactly as entered — only a notice is shown in the Output box.',
            e2: 'Compress: the data goes through one deflate pass. Common already-compressed formats (photos, videos, archives like jpg/png/mp4/zip) are recognized by file extension and skip compression entirely. For everything else the tool tries compression on the first chunk of data and, if it does not actually shrink the payload, automatically falls back to no compression — so compressible data shrinks and incompressible data never comes out bigger than uncompressed. The method actually used is recorded inside the encrypted payload and cannot be tampered with; the file name you chose is only a hint on the encrypting side.',
            e3: 'Fresh randomness: a 16-byte random salt is drawn from the cryptographic random generator built into your browser. It is different for every message, which is why the same content and password never produce the same emoji string twice.',
            e4: 'Key derivation: the salt is joined with your five chosen settings (cipher, KDF type, cost tier, output base, emoji version) and fed — together with your password — into PBKDF2 or Argon2id, producing 32 key bytes, which HKDF-SHA256 then expands into the final cipher key. If no password is set, a fixed public constant is used instead — that is exactly why no-password ciphertext is not confidential.',
            e5: 'Authenticated encryption: the payload is encrypted with AES-256-GCM or ChaCha20-Poly1305 under a fresh random 12-byte IV. Large payloads are processed as 1 MB segments streamed one after another — every segment gets its own authentication tag, and its position in the message is baked into both its nonce and its tag, so reordering, dropping, duplicating or truncating segments all make decryption fail. Any alteration, or a wrong IV or key, is caught before a single byte of content is released.',
            e6: 'Header: a 30-byte public header is assembled — the random salt verbatim up front, then the format version, the password flag, all chosen settings and the exact byte length of the encrypted body (those fields are lightly scrambled so identical settings do not produce identical-looking starts — cosmetic only, not a secret). Because these setting bytes are also folded into the key-derivation salt, tampering with any of them derives a different key and decryption fails: the header cannot be silently edited either.',
            e7: 'Emoji encoding: header and body are finally written as emoji — the header always as 24 glyphs, the body using the cheapest glyphs of your chosen Emoji version at the chosen base. The string appears in the output box, ready to copy or download.',
            e8: 'Self-check: while encrypting, the tool decodes the emoji output back and compares it byte-for-byte against what it just encrypted. The first 8 MB are checked continuously; beyond that the check continues in sampled windows so huge files stay fast — and since every segment carries its own authentication tag, anything the sampling does not re-verify still fails loudly at decryption time rather than ever handing you a silently wrong ciphertext.',
            decFlowT: 'Decryption — the reverse path:',
            d1: 'Header first: the leading 24 emoji are decoded into the header, which supplies everything needed — format version, algorithms, cost tiers, base, emoji version, salt and body length — and the option menus on the page automatically switch to match them, so you never have to configure anything by hand. If the message requires a password and none was entered, you are told before any heavy work starts; conversely, a no-password message decrypts fine even if you did enter one — the password is simply ignored, and a popup tells you so.',
            d2: 'Same key: the salt and header settings are re-fed into the identical KDF chain with your password, regenerating exactly the encryption key. A wrong password derives a different, unrelated key.',
            d3: 'Decode & verify: characters outside this ciphertext\'s own glyph alphabet are filtered out first (rich-text editors often add zero-width spaces, bidi controls or foreign text), then the remaining emoji are decoded into bytes; the recorded body length tells the tool exactly where each 1 MB segment starts and ends, and every segment is authenticated — with its own tag and its position baked in — before a single byte is trusted. Reordered, missing, duplicated, extra or tampered segments, and wrong passwords, all fail immediately; you never see garbled or partial output.',
            d4: 'Unpack: the plaintext is decompressed with the recorded method and the container is opened — text appears in the output box; a file is rebuilt byte-for-byte under its original name, ready to download.',
            procTrust: 'Why this chain deserves trust: nothing is ever sent anywhere (the site is a static page; the entire encryption and decryption flow runs in your browser, and nothing is sent to any server); every message carries fresh random salt and IV; every layer — settings, compression choice, file name, content — is bound into per-segment authentication tags, so any modification in transit makes decryption fail loudly instead of returning wrong data; and the exact byte-level format is a published, frozen specification covered by automated regression tests, with the full source open under the MIT license.',
            s5: '5. What each option means',
            optSwitch: 'Standard / Maximum / Custom: Standard (default when the page opens) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0; Maximum = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0. Whenever any option differs from both, the preset switches to Custom automatically and remembers your last custom combination.',
            optAlgo: 'Encryption Algorithm: chooses the authenticated cipher. AES-256-GCM (default) is an industry-standard authenticated cipher; ChaCha20-Poly1305 is another authenticated cipher, usually faster on mobile. Both are authenticated encryption (AEAD): if the ciphertext is tampered with or the password is wrong, decryption fails instead of silently returning wrong data.',
            optKdf: 'Key Derivation: PBKDF2 (default, CPU only) vs Argon2id. Meaning: how the password is turned into the key. PBKDF2 repeats a hash per iteration (costs time, almost no memory); Argon2id must also fill a fixed amount of RAM per guess (64 / 128 / 256 / 512 / 1024 / 2048 MB, default 64 MB), making GPU/offline cracking far more expensive. Cost: PBKDF2 is light and runs on any device; Argon2id uses that memory each time and is slower, and 1024/2048 MB can be reclaimed by the OS on phones. Trade-off: PBKDF2 with a higher iteration count is enough for everyday use; choose Argon2id for strong GPU resistance if your device has the memory — 64 MB is the balanced default, 128/256 MB are stronger but slower, 1024/2048 MB suit desktop-class machines. Note: this choice (and its cost level) does not change the output size at all — it only affects how long encryption/decryption takes. Also, with Argon2id 1024/2048 MB or PBKDF2 50M selected, the Output box does not generate a live ciphertext preview (so a low-memory device is not strained ahead of time); it shows only an estimated size and time with the warning for that tier, and clicking Encrypt still produces the ciphertext as usual.',
            optIter: 'Iteration Count / Argon2id Memory (MB, t=3): with PBKDF2 it shows Iteration Count — how many rounds the password is stretched into the key; more rounds = harder brute-force but slower (100k ≈ 0.01s, 1M ≈ 0.1s, 50M ≈ 5s). With Argon2id it shows Memory — how much RAM each guess must fill (64 / 128 / 256 / 512 / 1024 / 2048 MB); more memory = stronger GPU resistance but slower and needs more RAM on the decrypt device. Default 1M / 64 MB are the balanced choices.',
            optBase: 'Output Base: how many bits each emoji carries. The body alphabet always takes the cheapest glyphs (fewest UTF-8 bytes) of the chosen version. Base1024 is the volume optimum for every version — v12.0+ fills all 1,024 slots with 59 three-byte + 965 four-byte single-codepoint emoji (average 3.94 bytes, about 3.15x output). Smaller bases carry fewer bits per glyph, so the ciphertext is larger; larger bases like 2048 must include 6–35 byte compound emoji (average 5.48–8.09 bytes, 3.99x–5.88x), so the ciphertext is larger too. That is why choosing an Emoji version auto-selects Base1024.',
            optVer: 'Emoji Version: which emoji library is used as the alphabet. Output Base and Emoji Version are auto-locked to the optimal combination: choosing a version selects its optimal base (1024), and choosing a base selects its optimal version (the oldest when several tie — Base64–512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). This keeps every selection at minimum size; a suboptimal pair like Base2048 with an older version only makes the ciphertext larger without adding security. Decryption is unaffected — the header records both values, so any combination still decrypts.',
            s6: '6. Why every ciphertext differs',
            ivB: 'Each encryption generates a random IV and salt, so the same content and password still produce different ciphertext.',
            s7: '7. Text and files',
            txtB: 'Text (.txt, .md, code, etc.) is handled as text and restored as text.',
            binB: 'Images, archives and other binary files are encrypted byte-for-byte and restored as downloadable files by extension.',
            s8: '8. Why ciphertext is larger',
            sizeB: 'Each emoji usually takes 3–4 bytes or more while carrying only a few bits, so the ciphertext is roughly 3–4× larger than the original. The knob that narrows this gap is the output base: the more bits one emoji carries (the larger the base), the fewer emojis are needed to encode the data. But a bigger base is not automatically better — the body alphabet picks the cheapest glyphs by byte cost, so with a small base each glyph carries few bits and you save no glyph count, while a large base (like 2048) forces in long compound emoji and the byte cost per glyph climbs again. Base1024 sits at the most economical balance point.',
            gzSizeB: 'The compressed download (.gz) is the size-friendly option: the emoji text itself carries about 1.8–2.2 bytes of UTF-8 overhead per payload byte, and gzip recovers most of that. In practice a .gz ciphertext file stays within about 2× of the original file — already-compressed data (photos, videos) lands closest to the 2× ceiling, compressible data comes out well below it. A .gz file can be uploaded for decryption directly, no unpacking needed.',
            s9: '9. Security tips',
            tips: 'Always use a strong password for sensitive content; never send confidential data in a no-password ciphertext; this tool runs locally, but use it on a trusted device. A forgotten password cannot be recovered — the data becomes permanently unreadable. Also keep the emoji ciphertext exactly as-is: passing it through apps that normalize or alter emoji (stripping modifiers, changing sequences, or converting to text) can corrupt it and make decryption fail. Invisible format characters added by editors (such as zero-width spaces) are cleaned automatically when pasted into the decrypt box, decrypt fine, and the prediction shows how many were removed; encryption never modifies your input — invisible format characters are encrypted as-is, with only a notice in the Output box.',
            s10: '10. Security model: what it protects, and what it does not',
            secA: 'Everything runs locally: encryption and decryption happen in your browser (WebCrypto + Web Worker); your plaintext and password never leave your device or reach the server, which only hosts the static page.',
            secB: 'What it protects: confidentiality and integrity. Without the correct password, anyone who sees the ciphertext cannot read the content; any tampering is detected (AEAD), so decryption fails instead of returning wrong data.',
            secC: 'What it does NOT protect: a compromised device (keylogger, malicious extension, screen capture), weak or leaked passwords, other apps reading your clipboard, shoulder-surfing, treating a no-password ciphertext as confidential, emoji altered in transit, or a forgotten password (unrecoverable).',
            s11: '11. Disclaimer',
            s12: '12. Privacy Policy',
            dsc1: '1. Use restrictions: the encryption tool on this site is provided for study, exchange and lawful technical debugging only; any illegal use is strictly prohibited. All legal liability and consequences arising from misuse rest with the user, except where the law mandatorily requires otherwise.',
            dsc2: '2. Data safety: all encryption and decryption runs locally in your browser, and this site stores no user data; do not process highly sensitive or classified information here. This site takes no responsibility for data leaks caused by your device, browser environment or your own actions (such as sending ciphertext and password over the same insecure channel), except where the law mandatorily requires otherwise.',
            privNote: 'This site uses no cookies, runs no traffic analytics and collects no personal information; the text, files and passwords you enter are processed only in your local browser and never sent to any server; the browser saves only your language and theme preferences and a small timing-calibration cache (measured throughput and KDF timings — no input, files or passwords) locally; the hosting platform may keep access logs under its own rules.',
            backAria: 'Back to DarkEmoji',
            aboutLink: 'About'
        },
        'zh-Hans': {
            mainTitle: 'DarkEmoji',
            sub: '把文字与文件变成 Emoji · 工作原理与安全说明',
            intro: 'DarkEmoji 在你的浏览器本地把文本或文件转换成一长串 Emoji，解密时再还原。内容不会上传到任何服务器。',
            s1: '一、两种模式',
            enc: '加密（🔒）：输入文字或上传文件 → 得到 Emoji 密文。',
            dec: '解密（🔓）：把 Emoji 密文粘回来 → 还原原始文字或文件。',
            s2: '二、密码：最重要的一点',
            warnT: '不设密码 ≠ 保密。',
            warnB: '不设密码时，密钥由公开参数派生（公开常量 + 每条密文独有的随机盐），任何拿到这串 Emoji 的人都能解回原文。它只适合“把内容伪装成 Emoji”；处理敏感内容请务必设置密码。',
            pwdB: '设置密码后，工具会用 PBKDF2 或 Argon2id 从“你的密码 + 每条密文独有的盐值”推导密钥，再用带认证的加密算法加密内容。密码不会被保存，也无法从密文反推。',
            s3: '三、如何把强度拉高',
            strIntro: '强度第一要素是密码本身。',
            str1: '密码又长又复杂、大小写字母与数字符号都用上、而且不在别处重复使用——这比下面任何设置都更有效。',
            str2: '密码之后还有两个强度旋钮，同一时刻只显示其中一个：选 PBKDF2 时调「迭代次数」（最高 50M），选 Argon2id 时调「内存（MB）」（最高 2048）。',
            str3: '数值越大，暴力破解越慢——而你自己等待的时间也越长。强度是拿时间换来的，没有免费的强度。',
            str4: '只有这两个旋钮会改变破解代价。算法（AES-256-GCM 与 ChaCha20-Poly1305 都是 256 位比特的 AEAD，同一级别）、输出进制与 Emoji 版本只影响体积与兼容性，不影响强度。',
            strNote: '有一点值得知道：强度参数存在密文头部里，所以对方解密时要付完全相同的代价——同样的等待时间，2048 档还要约 2 GB 内存；手机或旧电脑可能直接解不开。分享给别人的内容建议取中档；2048 留给自己长期保管、且设备扛得住的内容，正式使用前先用小文件验证一次。',
            s4: '四、加解密算法：完整流程',
            procIntro: '本节逐步讲清工具对你的数据实际做了什么——从按下加密到得到可复制的 Emoji 串，再到解密时的逆过程。所有步骤都在你的浏览器内完成。',
            encFlowT: '加密——你的内容经历了什么：',
            e1: '打包：文字或文件先被封进一个小容器，里面记录文本/二进制标记、文件名（以便日后原样还原）和原始字节。加密不会改动你的输入：即使含有不可见格式字符（如零宽空格、方向控制符），也按原样加密，只在输出框给出提示。',
            e2: '压缩：数据过一次 deflate 压缩。照片、视频、压缩包等常见「已经压过」的格式（jpg/png/mp4/zip 等）按文件扩展名识别，直接跳过压缩。其余数据，工具会先拿开头一段试压：若没有实际压小，就自动退回不压缩——可压的数据变小，不可压的数据绝不会比不压缩还长。实际采用的方式记录在加密载荷内部、无法被篡改；你选的文件名只是加密侧的参考提示。',
            e3: '一次性随机数：从浏览器内置的密码学随机源抽出 16 字节盐值。它每条消息都不同——这正是同样的内容和密码两次加密得到不同 Emoji 串的原因。',
            e4: '密钥派生：盐值与你选择的五项设置（算法、KDF 类型、成本档位、输出进制、Emoji 版本）拼在一起，连同密码送入 PBKDF2 或 Argon2id，得出 32 字节密钥材料，再由 HKDF-SHA256 展开成最终的加密密钥。未设密码时改用固定的公开常量——这就是「不设密码 ≠ 保密」的由来。',
            e5: '认证加密：载荷用一个全新的随机 12 字节 IV，经 AES-256-GCM 或 ChaCha20-Poly1305 加密。大载荷按 1 MB 分段、一段接一段流式处理——每一段都有独立的认证标签，且它在消息中的位置同时被烙进该段的 nonce 和标签，因此重排、删除、复制、截断任何分段都会让解密失败。密文被改动过、或 IV / 密钥对不上，都会在释放任何内容之前校验失败。',
            e6: '头部：组装 30 字节的公开头部——开头原样放入随机盐，随后是格式版本、密码标记、全部选项和加密正文的精确字节长度（这些字段做了轻度打散，避免相同选项的密文开头长得一样，仅外观考虑、并非秘密）。又因为这些档位字节同时被并入了密钥派生的盐，篡改头部任何字段都会派生出不同的密钥、解密随即失败——头部同样无法被悄悄改写。',
            e7: 'Emoji 编码：最后把头部和正文写成 Emoji——头部固定 24 个字形，正文按所选 Emoji 版本与进制，用该版本里字节成本最低的字形表编码。字符串出现在输出框中，可直接复制或下载。',
            e8: '自检：加密的同时，工具把产出的 Emoji 流边写边解码回来，与刚刚加密的内容逐字节比对——前 8 MB 连续全检；超过的部分改为按窗口抽样检查，让超大文件保持速度。而每个分段都带独立认证标签，抽样没覆盖到的内容一旦有问题，解密时也会立刻报错，绝不会把「悄悄错了」的密文交给你。',
            decFlowT: '解密——逆向走一遍：',
            d1: '先读头部：开头 24 个 Emoji 解码出头部，提供所需的全部信息——格式版本、算法、成本档位、进制、Emoji 版本、盐值和正文长度——页面上的选项菜单会自动切换成与之一致的设置，你无需手动调整。若密文要求密码而你没输入，在任何耗时处理开始前就会提示你；反过来，没设密码的密文即使你输入了密码也能正常解密——密码会被直接忽略，并有弹窗告知。',
            d2: '重算同一把密钥：盐值和头部设置再次连同你的密码走一遍相同的 KDF 链，精确重建出加密时的密钥。密码错误会得到一把完全不同的、无关的密钥。',
            d3: '解码与校验：先把不属于本条密文字形表的杂字符滤掉（富文本编辑器常会塞入零宽空格、方向控制符或外来文字），其余 Emoji 再解码成字节；头部记录的正文长度精确界定每一段 1 MB 分段的起止，每一段都独立验签（各自的标签 + 位置信息），通过后才被采信。分段被重排、缺失、重复、多出一段或被篡改、密码错误，都会立刻整体失败——你永远不会看到乱码或半成品输出。',
            d4: '还原：按头部记录的方式解压，打开容器——文本直接出现在输出框；文件则按原名逐字节重建，供你下载。',
            procTrust: '这条流程链为什么值得信赖：数据从不发往任何地方（本站是纯静态页面，整个加解密流程在浏览器内完成，不会向任何服务器发送你的数据）；每条消息都携带全新的随机盐和 IV；从选项、压缩方式、文件名到正文，每一层都被逐段绑进分段认证标签，任何传输中的改动都会让解密直接报错，而不是返回错误数据；字节级格式是公开冻结的规范，由自动化回归测试守护，全部源代码以 MIT 协议开源可查。',
            s5: '五、各个选项是什么意思',
            optSwitch: '标准 / 极限 / 自定义：标准（打开网页默认）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0；极限 = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0。只要任一选项与两者都不同，就会自动切到自定义，并记住你上次的自定义组合。',
            optAlgo: '加密算法：选择认证加密算法。AES-256-GCM（默认）是业界标准的认证加密；ChaCha20-Poly1305 是另一种认证加密，移动设备上通常更快。两者都是带认证的加密（AEAD）：密文被篡改或密码不对时，解密会直接失败，而不会悄悄返回错误内容。',
            optKdf: '密钥派生：PBKDF2（默认，纯 CPU）与 Argon2id。意义：决定“把密码变成密钥”这一步怎么算。PBKDF2 按迭代次数重复哈希（花时间、几乎不吃内存）；Argon2id 每次尝试还必须填满固定内存（64 / 128 / 256 / 512 / 1024 / 2048 MB，默认 64 MB），让 GPU/离线爆破成本大增。代价：PBKDF2 轻量、任何设备都能跑；Argon2id 每次占用对应内存且更慢，1024/2048 MB 在手机上可能被系统回收。取舍：日常用“PBKDF2 + 更高迭代”已足够；想要强力抗 GPU 且设备内存充足才选 Argon2id——64 MB 是均衡默认，128/256 MB 更强但更慢，1024/2048 MB 建议只在桌面端用。注意：这一选择（及其成本档位）完全不影响输出体积，只影响加/解密的耗时。另外，选中 1024/2048 MB 或 PBKDF2 50M 这三档时，为了避免预览阶段就占满内存，输出框不会实时生成密文预览，只显示估算的体积与耗时并附上对应提示；点击加密后照常生成密文。',
            optIter: '迭代次数 / Argon2id 内存（MB，t=3）：选 PBKDF2 时是「迭代次数」——把密码拉伸成密钥的重复计算轮数，轮数越多越抗暴力破解、越慢（100k 约 0.01 秒、1M 约 0.1 秒、50M 约 5 秒）；选 Argon2id 时是「内存」——每次尝试必须填满的 RAM（64 / 128 / 256 / 512 / 1024 / 2048 MB），内存越大越抗 GPU、越慢、解密设备也越吃内存。默认 1M / 64 MB 是均衡选择。',
            optBase: '输出进制：每个 Emoji 代表多少位比特的数据量。正文字母表永远只取当前版本里占字节最少的字形，因此所有版本下 Base1024 都是体积最优解——v12.0 起正好用 59 个 3 字节 + 965 个 4 字节单码点 Emoji 填满 1,024 位（平均 3.94 字节，约 3.15 倍）。更小的基数每个字形携带的位比特更少，密文更大；更大的基数（如 2048）必须搭进 6~35 字节的复合 Emoji（平均 5.48~8.09 字节，3.99~5.88 倍），密文反而更大。所以选择 Emoji 版本时会自动切到 Base1024。',
            optVer: 'Emoji 版本：选用哪一版 Emoji 词表作为字母表。Output Base 与 Emoji Version 会自动锁定到最优组合：选版本时自动用它的最优基数（Base1024）；选基数时自动切到它的最优版本（并列时取最老——Base64~512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。这样每次选择都落在最小体积上；像 Base2048 + 更早版本这类次优组合只会让密文更大、不会增加安全性。解密不受影响：版本与基数都记录在密文头里，任何组合都能解。',
            s6: '六、每条密文为什么都不一样',
            ivB: '每次加密都会生成随机的 IV（初始向量）与盐值，所以即使内容和密码相同，密文也不同。',
            s7: '七、文本与文件',
            txtB: '文本（.txt、.md、代码等）按文本处理，解密后还原为文字。',
            binB: '图片、压缩包等二进制文件按字节原样加密，解密后按原扩展名还原为可下载的文件。',
            s8: '八、密文为什么更大',
            sizeB: '每个 Emoji 通常占 3–4 个字节甚至更多，却只携带几个位比特，所以密文体积大约会是原文的 3–4 倍。想缩小这个差距，就轮到“输出进制（Base）”登场：每个 Emoji 装的位比特越多（Base 越大），装完原文所需的 Emoji 个数就越少。但 Base 并非越大越好——正文字母表专挑字节成本最低的字形，Base 太小，每个字形装的位比特少，个数省不下来；Base 太大（如 2048），又不得不引入更长的复合 Emoji，摊到每个字形的字节成本反而升高。两头都吃亏，Base1024 恰在最省的那一点上。',
            gzSizeB: '压缩下载（.gz）是省体积的选项：Emoji 文本本身每 1 个正字节平均带约 1.8–2.2 字节的 UTF-8 开销，gzip 能把其中大部分收回来。实测下 .gz 密文文件相对原文件的体积在约 2 倍以内——本就不可压的数据（照片、视频）最贴近 2 倍上限，可压数据明显低于此值。.gz 文件可直接上传解密，无需先解包。',
            s9: '九、安全建议',
            tips: '敏感内容务必设置强密码；不要用“不设密码”的密文传递机密；本工具在本地运行，仍建议在可信设备上使用。另外：忘记密码将无法找回，密文会永久无法解密；密文是一串 Emoji，请原样复制/传输，别让它经过会改动 Emoji（如去掉肤色、改写序列或转成文字）的软件，否则可能无法解密。编辑器自动加入的不可见格式字符（如零宽空格）会在粘贴进解密框时被自动清理，不影响解密，并在预测信息中告知清理数量；加密时不会改动你的输入——即使含有不可见格式字符也会原样加密，只在输出框给出提示。',
            s10: '十、安全边界：能保护什么、不能保护什么',
            secA: '全部在本地执行：加解密都在你的浏览器里完成（WebCrypto + Web Worker），明文与密码不会离开你的设备、也不会传到服务器——服务器只托管静态页面。',
            secB: '能保护：机密性与完整性。没有正确密码的人即使拿到密文也读不出内容；密文一旦被篡改就会被检测到（AEAD），解密会直接失败，而不会悄悄给出错误内容。',
            secC: '不能保护：设备被入侵（键盘记录器、恶意扩展、截屏）、弱密码或密码泄露、被其它应用读取剪贴板、旁人在场偷看、把“不设密码”的密文当保密、密文 Emoji 在传输中被改写、以及忘记密码（无法找回）。',
            s11: '十一、免责声明',
            s12: '十二、隐私政策',
            dsc1: '1. 用途限制：本网站加解密工具仅供学习交流与合法合规的技术调试使用，严禁用于任何非法用途。因违规使用产生的一切法律责任及后果，均由使用者自行承担；法律另有强制性规定的除外。',
            dsc2: '2. 数据安全：本工具所有加解密运算均在本地浏览器完成，本站不保存任何用户数据，请勿在此处理高敏感或涉密信息；因设备、浏览器环境或你自身操作（如把密文与密码放在同一不安全渠道发送）导致的数据泄露，本站不承担任何责任；法律另有强制性规定的除外。',
            privNote: '本站不使用 Cookie，不做流量统计，不收集任何个人信息；你输入的文本、文件与密码始终只在本机浏览器内处理，不会发送到任何服务器；浏览器仅在本机保存语言与主题偏好，以及一小份用于耗时估算的性能校准数据（实测速度与 KDF 耗时，不含任何输入内容、文件或密码）；托管平台可能按其自身规则记录访问日志。',
            backAria: '返回 DarkEmoji',
            aboutLink: '关于'
        },
        'zh-Hant': {
            mainTitle: 'DarkEmoji',
            sub: '把文字與檔案變成 Emoji · 工作原理與安全說明',
            intro: 'DarkEmoji 在你的瀏覽器本地把文字或檔案轉換成一長串 Emoji，解密時再還原。內容不會上傳到任何伺服器。',
            s1: '一、兩種模式',
            enc: '加密（🔒）：輸入文字或上傳檔案 → 得到 Emoji 密文。',
            dec: '解密（🔓）：把 Emoji 密文貼回來 → 還原原始文字或檔案。',
            s2: '二、密碼：最重要的一點',
            warnT: '不設密碼 ≠ 保密。',
            warnB: '不設密碼時，金鑰由公開參數推導（公開常數 + 每條密文獨有的隨機鹽），任何拿到這串 Emoji 的人都能解回原文。它只適合「把內容偽裝成 Emoji」；處理敏感內容請務必設定密碼。',
            pwdB: '設定密碼後，工具會用 PBKDF2 或 Argon2id 從「你的密碼 + 每條密文獨有的鹽值」推導金鑰，再用帶認證的加密演算法加密內容。密碼不會被儲存，也無法從密文反推。',
            s3: '三、如何提高強度',
            strIntro: '強度的第一要素是密碼本身。',
            str1: '密碼要又長又複雜——大小寫字母、數字與符號都用上，而且不在別處重複使用——這比下面任何設定都更有效。',
            str2: '密碼之後還有兩個強度旋鈕，同一時間只顯示其中一個：選 PBKDF2 時調「迭代次數」（最高 50M），選 Argon2id 時調「記憶體（MB）」（最高 2048）。',
            str3: '數值越大，暴力破解越慢——而你自己等待的時間也越長。強度是拿時間換來的，沒有免費的強度。',
            str4: '只有這兩個旋鈕會改變破解代價。演算法（AES-256-GCM 與 ChaCha20-Poly1305 都是 256 位比特的 AEAD，同等級）、輸出進位與 Emoji 版本只影響體積與相容性，不影響強度。',
            strNote: '有一點值得知道：強度參數存在密文頭部裡，所以對方解密時要付完全相同的代價——同樣的等待時間，2048 檔還需要約 2 GB 記憶體；手機或舊電腦可能直接解不開。分享給別人的內容建議取中檔；2048 留給自己長期保管、且裝置扛得住的內容，正式使用前先用小檔案驗證一次。',
            s4: '四、加解密演算法：完整流程',
            procIntro: '本節逐步講清工具對你的資料實際做了什麼——從按下加密到得到可複製的 Emoji 串，再到解密時的逆過程。所有步驟都在你的瀏覽器內完成。',
            encFlowT: '加密——你的內容經歷了什麼：',
            e1: '打包：文字或檔案先被封進一個小容器，裡面記錄文字／二進位標記、檔名（以便日後原樣還原）和原始位元組。加密不會改動你的輸入：即使含有不可見格式字元（如零寬空格、方向控制符），也按原樣加密，只在輸出框給出提示。',
            e2: '壓縮：資料過一次 deflate 壓縮。照片、影片、壓縮包等常見「已經壓過」的格式（jpg/png/mp4/zip 等）按檔案副檔名識別，直接跳過壓縮。其餘資料，工具會先拿開頭一段試壓：若沒有實際壓小，就自動退回不壓縮——可壓的資料變小，不可壓的絕對不會比不壓縮還長。實際採用的方式記錄在加密載荷內部、無法被竄改；你選的檔名只是加密側的參考提示。',
            e3: '一次性隨機數：從瀏覽器內建的密碼學隨機源抽出 16 位元組鹽值。它每條訊息都不同——這正是同樣的內容和密碼兩次加密得到不同 Emoji 串的原因。',
            e4: '金鑰派生：鹽值與你選擇的五項設定（演算法、KDF 類型、成本檔位、輸出進位、Emoji 版本）拼在一起，連同密碼送入 PBKDF2 或 Argon2id，得出 32 位元組金鑰材料，再由 HKDF-SHA256 展開成最終的加密金鑰。未設密碼時改用固定的公開常數——這就是「不設密碼 ≠ 保密」的由來。',
            e5: '認證加密：載荷用一個全新的隨機 12 位元組 IV，經 AES-256-GCM 或 ChaCha20-Poly1305 加密。大載荷按 1 MB 分段、一段接一段流式處理——每一段都有獨立的認證標籤，且它在訊息中的位置同時被烙印在該段的 nonce 和標籤中，因此重排、刪除、複製、截斷任何分段都會讓解密失敗。密文被改動過、或 IV／金鑰對不上，都會在釋放任何內容之前驗證失敗。',
            e6: '頭部：組裝 30 位元組的公開頭部——開頭原樣放入隨機鹽，隨後是格式版本、密碼標記、全部選項和加密正文的精確位元組長度（這些欄位做了輕度打散，避免相同選項的密文開頭長得一樣，僅外觀考慮、並非秘密）。又因為這些檔位位元組同時被併入金鑰派生的鹽，竄改頭部任何欄位都會派生出不同的金鑰、解密隨即失敗——頭部同樣無法被悄悄改寫。',
            e7: 'Emoji 編碼：最後把頭部和正文寫成 Emoji——頭部固定 24 個字形，正文按所選 Emoji 版本與進位，用該版本裡位元組成本最低的字形表編碼。字串出現在輸出框中，可直接複製或下載。',
            e8: '自我檢查：加密的同時，工具把產出的 Emoji 流邊寫邊解碼回來，與剛剛加密的內容逐位元組比對——前 8 MB 連續全檢；超過的部分改為按視窗抽樣檢查，讓超大檔案維持速度。而每個分段都帶獨立認證標籤，抽樣未覆蓋的內容一旦有問題，解密時也會立刻報錯，絕不會把「悄悄錯了」的密文交給你。',
            decFlowT: '解密——逆向走一遍：',
            d1: '先讀頭部：開頭 24 個 Emoji 解碼出頭部，提供所需的全部資訊——格式版本、演算法、成本檔位、進位、Emoji 版本、鹽值和正文長度——頁面上的選單會自動切換成與之一致的設定，你無需手動調整。若密文要求密碼而你沒輸入，在任何耗時處理開始前就會提示你；反之，沒設密碼的密文即使你輸入了密碼也能正常解密——密碼會被直接忽略，並有彈窗告知。',
            d2: '重算同一把金鑰：鹽值和頭部設定再次連同你的密碼走一遍相同的 KDF 鏈，精確重建出加密時的金鑰。密碼錯誤會得到一把完全不同的、無關的金鑰。',
            d3: '解碼與驗證：先把不屬於本條密文字形表的雜字元濾掉（富文本編輯器常會塞入零寬空格、方向控制符或外來文字），其餘 Emoji 再解碼成位元組；頭部記錄的正文長度精確界定每一段 1 MB 分段的起止，每一段都獨立驗簽（各自的標籤＋位置資訊），通過後才被採信。分段被重排、缺失、重複、多出一段或被竄改、密碼錯誤，都會立刻整體失敗——你永遠不會看到亂碼或半成品輸出。',
            d4: '還原：按頭部記錄的方式解壓，打開容器——文字直接出現在輸出框；檔案則按原名逐位元組重建，供你下載。',
            procTrust: '這條流程鏈為什麼值得信賴：資料從不發往任何地方（本站是純靜態頁面，整個加解密流程在瀏覽器內完成，不會向任何伺服器傳送你的資料）；每條訊息都攜帶全新的隨機鹽和 IV；從選項、壓縮方式、檔名到正文，每一層都被逐段綁進分段認證標籤，任何傳輸中的改動都會讓解密明確失敗而不是返回錯誤資料；位元組級格式是公開凍結的規範，由自動化回歸測試守護，全部原始碼以 MIT 協議開源可查。',
            s5: '五、各個選項是什麼意思',
            optSwitch: '標準 / 極限 / 自訂：標準（開啟網頁預設）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0；極限 = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0。只要任一選項與兩者都不同，就會自動切到自訂，並記住你上次的自訂組合。',
            optAlgo: '加密演算法：選擇認證加密演算法。AES-256-GCM（預設）是業界標準的認證加密；ChaCha20-Poly1305 是另一種認證加密，行動裝置上通常更快。兩者都是帶認證的加密（AEAD）：密文被竄改或密碼不對時，解密會直接失敗，而不會悄悄回傳錯誤內容。',
            optKdf: '金鑰派生：PBKDF2（預設，純 CPU）與 Argon2id。意義：決定「把密碼變成金鑰」這一步怎麼算。PBKDF2 按迭代次數反覆進行雜湊（花時間、幾乎不吃記憶體）；Argon2id 每次嘗試還必須填滿固定記憶體（64 / 128 / 256 / 512 / 1024 / 2048 MB，預設 64 MB），讓 GPU/離線爆破成本大增。代價：PBKDF2 輕量、任何裝置都能跑；Argon2id 每次佔用對應記憶體且更慢，1024/2048 MB 在手機上可能被系統回收。取捨：日常用「PBKDF2 + 更高迭代」已足夠；想要強力抗 GPU 且裝置記憶體充足才選 Argon2id——64 MB 是均衡預設，128/256 MB 更強但更慢，1024/2048 MB 建議只在桌面端用。注意：此選擇（及其成本檔位）完全不影響輸出體積，只影響加/解密耗時。另外，選中 1024/2048 MB 或 PBKDF2 50M 這三檔時，為了避免預覽階段就佔滿記憶體，輸出框不會即時產生密文預覽，只顯示估算的體積與耗時並附上對應提示；按下加密後照常產生密文。',
            optIter: '迭代次數 / Argon2id 記憶體（MB，t=3）：選 PBKDF2 時是「迭代次數」——把密碼拉伸成金鑰的重複計算輪數，輪數越多越抗暴力破解、越慢（100k 約 0.01 秒、1M 約 0.1 秒、50M 約 5 秒）；選 Argon2id 時是「記憶體」——每次嘗試必須填滿的 RAM（64 / 128 / 256 / 512 / 1024 / 2048 MB），記憶體越大越抗 GPU、越慢、解密裝置也越吃記憶體。預設 1M / 64 MB 是均衡選擇。',
            optBase: '輸出進位：每個 Emoji 代表多少位比特的數據量。正文字母表永遠只取目前版本裡佔位元組最少的字形，因此所有版本下 Base1024 都是體積最優解——v12.0 起正好用 59 個 3 位元組 + 965 個 4 位元組單碼點 Emoji 填滿 1,024 位（平均 3.94 位元組，約 3.15 倍）。更小的基數每個字形攜帶的位比特更少，密文更大；更大的基數（如 2048）必須納入 6~35 位元組的複合 Emoji（平均 5.48~8.09 位元組，3.99~5.88 倍），密文反而更大。所以選擇 Emoji 版本時會自動切到 Base1024。',
            optVer: 'Emoji 版本：選用哪一版 Emoji 詞表作為字母表。Output Base 與 Emoji Version 會自動鎖定到最優組合：選版本時自動用它的最優基數（Base1024）；選基數時自動切到它的最優版本（並列時取最舊——Base64~512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。這樣每次選擇都落在最小體積上；像 Base2048 + 更早版本這類次優組合只會讓密文更大、不會增加安全性。解密不受影響：版本與基數都記錄在密文頭裡，任何組合都能解。',
            s6: '六、每條密文為什麼都不一樣',
            ivB: '每次加密都會產生隨機的 IV（初始向量）與鹽值，所以即使內容和密碼相同，密文也不同。',
            s7: '七、文字與檔案',
            txtB: '文字（.txt、.md、程式碼等）按文字處理，解密後還原為文字。',
            binB: '圖片、壓縮檔等二進位檔案按位元組原樣加密，解密後按原副檔名還原為可下載的檔案。',
            s8: '八、密文為什麼更大',
            sizeB: '每個 Emoji 通常佔 3–4 個位元組甚至更多，卻只攜帶幾個位比特，所以密文體積大約會是原文的 3–4 倍。想縮小這個差距，就輪到「輸出進位（Base）」登場：每個 Emoji 裝的位比特越多（Base 越大），裝完原文所需的 Emoji 個數就越少。但 Base 並非越大越好——正文字母表專挑位元組成本最低的字形，Base 太小，每個字形裝的位比特少，個數省不下來；Base 太大（如 2048），又不得不引入更長的複合 Emoji，攤到每個字形的位元組成本反而升高。兩頭都吃虧，Base1024 恰在最省的那一點上。',
            gzSizeB: '壓縮下載（.gz）是省體積的選項：Emoji 文字本身每 1 個正位元組平均帶約 1.8–2.2 位元組的 UTF-8 開銷，gzip 能把其中大部分收回來。實測下 .gz 密文檔案相對原檔案的體積在約 2 倍以內——本就不可壓的資料（照片、影片）最貼近 2 倍上限，可壓資料明顯低於此值。.gz 檔案可直接上傳解密，無需先解包。',
            s9: '九、安全建議',
            tips: '敏感內容務必設定強密碼；不要用「不設密碼」的密文傳遞機密；本工具在本機執行，仍建議在可信裝置上使用。另外：忘記密碼將無法找回，密文會永久無法解密；密文是一串 Emoji，請原樣複製/傳輸，別讓它經過會改動 Emoji（如去掉膚色、改寫序列或轉成文字）的軟體，否則可能無法解密。編輯器自動加入的不可見格式字元（如零寬空格）會在貼上到解密框時被自動清理，不影響解密，並在預測資訊中告知清理數量；加密時不會改動你的輸入——即使含有不可見格式字元也會原樣加密，只在輸出框給出提示。',
            s10: '十、安全邊界：能保護什麼、不能保護什麼',
            secA: '全部在本機執行：加解密都在你的瀏覽器裡完成（WebCrypto + Web Worker），明文與密碼不會離開你的裝置、也不會傳到伺服器——伺服器只託管靜態頁面。',
            secB: '能保護：機密性與完整性。沒有正確密碼的人即使拿到密文也讀不出內容；密文一旦被竄改就會被偵測到（AEAD），解密會直接失敗，而不會悄悄給出錯誤內容。',
            secC: '不能保護：裝置被入侵（鍵盤記錄器、惡意擴充功能、截圖）、弱密碼或密碼外洩、被其它應用程式讀取剪貼簿、旁人在場偷看、把「不設密碼」的密文當保密、密文 Emoji 在傳輸中被改寫、以及忘記密碼（無法找回）。',
            s11: '十一、免責聲明',
            s12: '十二、隱私政策',
            dsc1: '1. 用途限制：本網站加解密工具僅供學習交流與合法合規的技術除錯使用，嚴禁任何非法用途。因違規使用產生的一切法律責任及後果，均由使用者自行承擔；法律另有強制性規定的除外。',
            dsc2: '2. 資料安全：本工具所有加解密運算均在本機瀏覽器完成，本站不保存任何使用者資料，請勿在此處理高敏感或涉密資訊；因裝置、瀏覽器環境或你自身操作（例如把密文與密碼放在同一不安全管道傳送）導致的資料外洩，本站不承擔任何責任；法律另有強制性規定的除外。',
            privNote: '本站不使用 Cookie，不做流量統計，不收集任何個人資訊；你輸入的文字、檔案與密碼始終只在本機瀏覽器內處理，不會傳送到任何伺服器；瀏覽器僅在本機保存語言與主題偏好，以及一小份用於耗時估算的效能校準資料（實測速度與 KDF 耗時，不含任何輸入內容、檔案或密碼）；託管平台可能依其自身規則記錄存取日誌。',
            backAria: '返回 DarkEmoji',
            aboutLink: '關於'
        },
        ja: {
            mainTitle: 'DarkEmoji',
            sub: 'テキストとファイルを Emoji に · 仕組みとセキュリティ',
            intro: 'DarkEmoji はブラウザ内でテキストやファイルを長い Emoji 文字列に変換し、復号時に元に戻します。内容がサーバーへ送信されることはありません。',
            s1: '1. 2 つのモード',
            enc: '暗号化（🔒）：テキスト入力またはファイルを選択 → Emoji の暗号文を生成。',
            dec: '復号（🔓）：Emoji の暗号文を貼り付け → 元のテキストやファイルを復元。',
            s2: '2. パスワード：最重要ポイント',
            warnT: 'パスワードなし ≠ 機密。',
            warnB: 'パスワードを設定しない場合、鍵は公開パラメータ（公開定数 + メッセージ固有のランダムなソルト）から導出されるため、その Emoji 文字列を持つ誰でも復号できます。パスワードなしは内容を Emoji に偽装する用途のみ。機密情報には必ずパスワードを設定してください。',
            pwdB: 'パスワードを設定すると、パスワードとメッセージ固有のソルトから PBKDF2 または Argon2id で鍵を導出し、認証付き暗号で内容を暗号化します。パスワードは保存されず、暗号文から逆算できません。',
            s3: '3. 強度を上げる方法',
            strIntro: '強度の第一要素はパスワードそのものです。',
            str1: '大文字・小文字・数字・記号を混ぜた長く複雑なパスワードを、他の場所で使い回さないことが、下のどの設定よりも効きます。',
            str2: 'パスワードのほかに強度のつまみが 2 つあり、同時には片方しか表示されません：PBKDF2 なら反復回数（最大 50M）、Argon2id ならメモリ MB（最大 2048）を上げます。',
            str3: '値が大きいほど総当たり攻撃は遅くなりますが、自分が待つ時間も長くなります。強度は時間で買うもので、無料の強度はありません。',
            str4: '攻撃コストを変えるのはこの 2 つのつまみだけです。暗号アルゴリズム（AES-256-GCM と ChaCha20-Poly1305 はどちらも 256 ビットの AEAD で同クラス）、出力基数と Emoji バージョンはサイズと互換性に影響するだけで、強度は変わりません。',
            strNote: '知っておきたい点：強度の設定は暗号文のヘッダーに保存されるため、受け取る側もまったく同じコストを払います——待ち時間は同じで、2048 ならメモリを約 2 GB 使います。スマートフォンや古い PC では開けないこともあります。他の人に渡すものは中程度の設定にし、2048 は自分で長く保管するもののうち、自分の端末で扱えるものに使ってください。本番の前に小さなファイルで確認するのがおすすめです。',
            s4: '4. 暗号化・復号アルゴリズム：完全なプロセス',
            procIntro: 'この節では、ツールがあなたのデータに対して実際に行うことを手順ごとに解説します——暗号化ボタンを押してコピー可能な Emoji 文字列が得られるまで、そして復号時の逆過程まで。すべてのステップはブラウザ内で実行されます。',
            encFlowT: '暗号化——あなたの内容に起こること：',
            e1: '梱包：テキストやファイルはまず小さなコンテナに格納されます。テキスト/バイナリの種別フラグ、ファイル名（後でそのまま復元するために保持）、生のバイト列が記録されます。暗号化は入力を一切変更しません。不可視の書式文字（ゼロ幅スペースや方向制御文字など）が含まれていてもそのまま暗号化し、出力ボックスに通知を一行表示するだけです。',
            e2: '圧縮：データを deflate で 1 回圧縮します。写真・動画・アーカイブなど「すでに圧縮済み」の一般的な形式（jpg/png/mp4/zip など）は拡張子で認識し圧縮をスキップします。それ以外のデータは冒頭の一部でまず圧縮を試み、実際に小さくならなければ自動的に無圧縮へ切り替わります——圧縮できるデータは小さくなり、圧縮できないデータは無圧縮より長くなることはありません。実際に使われた方式は暗号化ペイロードの内部に記録され改ざんできません。選択したファイル名は暗号化側の参考ヒントにすぎません。',
            e3: '使い捨ての乱数：ブラウザ内蔵の暗号学的乱数源から 16 バイトのソルトを生成します。メッセージごとに異なるため、同じ内容・同じパスワードでも Emoji 文字列は毎回変わります。',
            e4: '鍵導出：ソルトと 5 つの設定（アルゴリズム・KDF 種類・コスト水準・出力基数・Emoji バージョン）を結合し、パスワードとともに PBKDF2 または Argon2id にかけて 32 バイトの鍵材料を得て、さらに HKDF-SHA256 で最終的な暗号鍵に展開します。パスワード未設定の場合は固定の公開定数が使われます——「パスワードなし ≠ 機密」の理由はここにあります。',
            e5: '認証付き暗号：ペイロードは新しいランダム 12 バイトの IV で AES-256-GCM または ChaCha20-Poly1305 により暗号化されます。大きなペイロードは 1 MB のセグメントに分けられ、順番にストリーム処理されます——各セグメントは独自の認証タグを持ち、メッセージ内の位置が nonce とタグの両方に焼き込まれているため、セグメントの並べ替え・削除・複製・切り詰めはすべて復号失敗になります。暗号文の改変や IV・鍵の不一致も、内容が 1 バイトでも露出する前に検出されます。',
            e6: 'ヘッダー：30 バイトの公開ヘッダーを組み立てます——先頭にランダムソルトをそのまま置き、続けてフォーマットバージョン、パスワード有無のフラグ、全設定、暗号化本文の正確なバイト長を記録します（これらのフィールドは軽い撹拌を加えており、同じ設定の暗号文が同じ見た目にならないようにしています。外見上の配慮だけで、秘密ではありません）。これらの設定バイトは鍵導出ソルトにも織り込まれているため、ヘッダーのどのフィールドを改ざんしても異なる鍵が導かれ復号は失敗します——ヘッダーも密かに書き換えることはできません。',
            e7: 'Emoji エンコード：最後にヘッダーと本文を Emoji へ書き出します。ヘッダーは常に 24 字形、本文は選択した Emoji バージョンと基数で、そのバージョンの中で最もバイトコストの安い字形アルファベットを使ってエンコードされます。文字列は出力ボックスに表示され、そのままコピー・ダウンロードできます。',
            e8: '自己チェック：暗号化の最中、ツールは出力されている Emoji 文字列を逐次もう一度復号し、今暗号化した内容とバイト単位で照合します。最初の 8 MB は連続して全検査し、以降はウィンドウを間引いた抜き取り検査で超大データの速度を保ちます。さらに各セグメントは独立した認証タグを持つため、抜き取り検査の範囲外の内容に問題があれば復号時に必ず大きなエラーとして表面化し、静かに誤った暗号文が渡されることは構造上ありえません。',
            decFlowT: '復号——同じ道を逆順に：',
            d1: 'まずヘッダーを読み取る：先頭の 24 Emoji からヘッダーを復号し、必要な情報（フォーマットバージョン、アルゴリズム、コスト水準、基数、Emoji バージョン、ソルト、本文長）をすべて得ます。ページのオプションメニューはこの設定に自動で切り替わるため、手動で合わせる必要はありません。パスワードが必要なのに未入力の場合は、重い処理を始める前に通知されます。逆に、パスワード未設定の暗号文はパスワードを入力しても正常に復号できます——入力したパスワードは単に無視され、その旨がポップアップで表示されます。',
            d2: '同じ鍵の再計算：ソルトとヘッダー設定にあなたのパスワードを加え、同じ KDF 連鎖をもう一度通して、暗号化時と完全に同一の鍵を再構成します。パスワードを間違えれば、まったく無関係な別の鍵になります。',
            d3: '復号と検証：まずこの暗号文自身の字形表に含まれない文字（リッチテキストエディターが挿入するゼロ幅スペース・方向制御文字・外来文字など）を取り除き、残りの Emoji をバイト列にデコードします。ヘッダーに記録された本文長から各 1 MB セグメントの開始・終了位置が正確に決まり、各セグメントは独自のタグと位置情報で個別に認証され、検証を通過して初めて信頼されます。セグメントの並べ替え・欠落・重複・追加・改変や誤ったパスワードはすべて即座に全体の失敗となり、文字化けや途中までの出力が目に触れることはありません。',
            d4: '展開：ヘッダーに記録された方式で解凍しコンテナを開きます——テキストはそのまま出力ボックスに表示、ファイルは元のファイル名のままバイト単位で再構築され、ダウンロードできます。',
            procTrust: 'この処理チェーンが信頼に足る理由：データはどこにも送信されません（本サイトは完全な静的ページで、暗号化・復号の全処理はブラウザ内で完結し、どのサーバーにもあなたのデータを送信しません）。各メッセージに新しいランダムソルトと IV が携えられ、設定・圧縮方式・ファイル名・本文のすべての層がセグメント単位の認証タグに束ねられているため、転送中のいかなる改変も「誤ったデータを返す」のではなく明確な失敗として検出されます。バイト単位の仕様は公開・凍結された規格で自動リグレッションテストが守り、全ソースコードは MIT ライセンスで公開されています。',
            s5: '5. 各オプションの意味',
            optSwitch: '標準 / 最大 / カスタム：標準（ページを開いたときの既定）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0、最大 = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0。どちらとも異なる設定にすると自動でカスタムに切り替わり、直前のカスタム設定を記憶します。',
            optAlgo: '暗号化アルゴリズム：認証付き暗号を選択します。AES-256-GCM（既定）は業界標準の認証付き暗号です。ChaCha20-Poly1305 はもう一つの認証付き暗号で、モバイルでは通常より高速です。どちらも認証付き暗号（AEAD）のため、暗号文が改ざんされたりパスワードが違うと、誤った内容を返さず復号に失敗します。',
            optKdf: '鍵導出：PBKDF2（既定・CPU のみ）と Argon2id。意味：「パスワードを鍵にする」処理をどう計算するか。PBKDF2 は反復回数だけハッシュを繰り返す（時間がかかり、メモリはほぼ不要）。Argon2id は試行ごとに固定量のメモリ（64 / 128 / 256 / 512 / 1024 / 2048 MB、既定 64 MB）を埋める必要があり、GPU/オフライン攻撃のコストが大幅に上がります。コスト：PBKDF2 は軽量でどんな端末でも動きます。Argon2id は毎回その分のメモリを使い、より遅く、1024/2048 MB はスマホでは OS に回収されることがあります。トレードオフ：日常利用は「PBKDF2 + 高い反復回数」で十分。強い GPU 耐性が欲しく、端末のメモリが足りる場合に Argon2id を選びます。64 MB が均衡の既定、128/256 MB はより強いが遅い、1024/2048 MB はデスクトップ向け。注意：この選択（およびコスト水準）は出力サイズに一切影響せず、暗号化・復号の所要時間にのみ影響します。また、Argon2id 1024/2048 MB または PBKDF2 50M を選ぶと、プレビュー段階でメモリを使い切らないよう、出力ボックスではリアルタイムの暗号文プレビューを生成せず、推定サイズと所要時間にその設定の注意書きを添えて表示します。暗号化を押せば通常どおり暗号文が生成されます。',
            optIter: 'イテレーション回数 / Argon2id メモリ (MB, t=3)：PBKDF2 のときは「Iteration Count（反復回数）」で、パスワードを鍵へ引き伸ばす回数。多いほど総当たりに強いが遅い（100k 約 0.01 秒・1M 約 0.1 秒・50M 約 5 秒）。Argon2id のときは「Memory（メモリ）」で、各試行が埋める RAM（64 / 128 / 256 / 512 / 1024 / 2048 MB）。大きいほど GPU 耐性が強いが遅く、復号側のメモリも必要。既定の 1M / 64 MB が均衡です。',
            optBase: '出力基数：1 つの Emoji が運ぶビット数。本文のアルファベットは常に選択したバージョンで UTF-8 バイト数が最も少ない字形から取るため、どのバージョンでも Base1024 がサイズの最適解です——v12.0 以降は 3 バイト 59 個 + 4 バイト 965 個の単一コードポイント Emoji で 1,024 枠をちょうど埋めます（平均 3.94 バイト、約 3.15 倍）。より小さい基数は 1 字形が運ぶビットが少なく暗号文は大きくなり、より大きい基数（2048 など）は 6〜35 バイトの複合 Emoji を混ぜるため（平均 5.48〜8.09 バイト、3.99〜5.88 倍）暗号文はむしろ大きくなります。だから Emoji バージョンを選ぶと Base1024 に自動で切り替わります。',
            optVer: 'Emoji バージョン：アルファベットとして使う Emoji 辞書の版。Output Base と Emoji Version は最適な組み合わせに自動でロックされます。バージョンを選ぶと最適な基数（Base1024）に、基数を選ぶと最適なバージョンに切り替わります（同率なら最も古いもの：Base64〜512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。これで常に最小サイズになります。Base2048 + 古いバージョンのような次善の組み合わせは暗号文が大きくなるだけで安全性は上がりません。復号には影響しません。バージョンと基数はヘッダーに記録され、どんな組み合わせでも復号できます。',
            s6: '6. 暗号文が毎回異なる理由',
            ivB: '暗号化ごとにランダムな IV とソルトを生成するため、内容とパスワードが同じでも暗号文は変わります。',
            s7: '7. テキストとファイル',
            txtB: 'テキスト（.txt、.md、コード等）はテキストとして処理し、テキストとして復元します。',
            binB: '画像や圧縮ファイルなどのバイナリはバイト単位で暗号化し、拡張子に応じてダウンロード可能なファイルとして復元します。',
            s8: '8. 暗号文が大きくなる理由',
            sizeB: 'Emoji は通常 3〜4 バイト以上を占めるのに数ビットしか運ばないため、暗号文は元の 3〜4 倍ほどになります。この差を縮める鍵が「出力基数（Base）」です：1 つの Emoji が運ぶビットが多いほど（Base が大きいほど）、原文を詰め切るのに要る Emoji の個数は減ります。ただし Base は大きければ良いわけではありません。本文アルファベットはバイト数の少ない字形から選ぶため、Base が小さすぎると 1 字形のビット数が少なく個数が減らず、Base が大きすぎると（2048 など）より長い複合 Emoji を混ぜざるを得ず、1 字形あたりのバイトコストが逆に上がります。両方に損があり、Base1024 がちょうど一番得な点です。',
            gzSizeB: '圧縮ダウンロード（.gz）は体積にやさしいオプションです。Emoji テキスト自体は本体データ 1 バイトにつき約 1.8〜2.2 バイトの UTF-8 オーバーヘッドを含み、gzip はその大部分を回収します。実測では .gz 暗号文ファイルは元ファイルの約 2 倍以内におさまり、すでに圧縮済みなデータ（写真・動画など）は 2 倍上限にもっとも近く、圧縮できるデータはこれより明らかに小さくなります。.gz ファイルはそのままアップロードで復号でき、展開は不要です。',
            s9: '9. セキュリティのヒント',
            tips: '機密情報には必ず強力なパスワードを。パスワードなしの暗号文で機密を送らない。本ツールはローカルで動作しますが、信頼できる端末で使用してください。また、パスワードを忘れると復元できず、データは永久に復号できなくなります。暗号文は Emoji の並びなので、そのままコピー・送信してください。Emoji を変更する（肌色を外す・並びを変える・テキスト化する）アプリを経由すると壊れ、復号できなくなることがあります。エディターが自動的に加える不可視の書式文字（ゼロ幅スペースなど）は、復号ボックスに貼り付けるときに自動で取り除かれ、復号に影響しません（予測情報に除去した文字数が表示されます）。暗号化は入力を一切変更せず、不可視の書式文字が含まれていてもそのまま暗号化し、出力ボックスに通知を表示するだけです。',
            s10: '10. セキュリティモデル：守れるもの、守れないもの',
            secA: 'すべてローカルで実行されます。暗号化・復号はブラウザ内（WebCrypto + Web Worker）で行われ、平文とパスワードは端末から出ず、サーバーには送られません（サーバーは静的ページを配信するだけ）。',
            secB: '守れるもの：機密性と完全性。正しいパスワードがない限り、暗号文を見ただけでは内容を読めません。改ざんは検出され（AEAD）、誤ったデータを返さず復号が失敗します。',
            secC: '守れないもの：端末の侵害（キーロガー・悪意ある拡張機能・画面キャプチャ）、弱い・漏れたパスワード、他のアプリによるクリップボードの読み取り、のぞき見、「パスワードなし」の暗号文を機密扱いにすること、転送中の Emoji の書き換え、パスワード忘れ（復元不可）。',
            s11: '11. 免責事項',
            s12: '12. プライバシーポリシー',
            dsc1: '1. 利用目的の制限：本サイトの暗号化ツールは、学習・交流および合法的な技術検証の目的に限って提供されます。違法な利用は固く禁止します。違反利用で生じた一切の法的責任と結果は利用者自身が負います（法律に強行規定がある場合は除く）。',
            dsc2: '2. データの安全：本ツールの暗号化・復号はすべてブラウザ内（ローカル）で行われ、本サイトはユーザーデータを一切保存しません。機密情報や機微な情報の処理には使わないでください。端末、ブラウザ環境、または利用者自身の操作（暗号文とパスワードを同じ安全でない経路で送るなど）による情報漏洩について、本サイトは責任を負いません（法律に強行規定がある場合は除く）。',
            privNote: '本サイトは Cookie を使わず、アクセス解析も行わず、個人情報を収集しません。入力したテキスト、ファイル、パスワードは常にブラウザ内だけで処理され、サーバーには一切送信されません。ブラウザにローカル保存されるのは言語とテーマの設定、および所要時間の推定に使う小さな計測キャッシュ（実測スループットと KDF の所要時間だけで、入力内容・ファイル・パスワードは含みません）だけです。ホスティングサービスは独自の規則に基づきアクセスログを記録することがあります。',
            backAria: 'DarkEmoji に戻る',
            aboutLink: 'About'
        },
        ko: {
            mainTitle: 'DarkEmoji',
            sub: '텍스트와 파일을 Emoji로 · 작동 원리와 보안',
            intro: 'DarkEmoji는 브라우저에서 텍스트나 파일을 긴 Emoji 문자열로 변환하고, 복호화 시 원래대로 되돌립니다. 내용은 어떤 서버로도 업로드되지 않습니다.',
            s1: '1. 두 가지 모드',
            enc: '암호화(🔒): 텍스트 입력 또는 파일 업로드 → Emoji 암호문 생성.',
            dec: '복호화(🔓): Emoji 암호문을 붙여넣기 → 원본 텍스트나 파일 복원.',
            s2: '2. 비밀번호: 가장 중요한 점',
            warnT: '비밀번호 없음 ≠ 기밀.',
            warnB: '비밀번호를 설정하지 않으면 키가 공개 파라미터(공개 상수 + 메시지별 무작위 솔트)로부터 유도되므로, 그 Emoji 문자열을 가진 누구나 복호화할 수 있습니다. 비밀번호 없음은 내용을 Emoji로 위장하는 용도에만 적합합니다. 민감한 내용에는 반드시 비밀번호를 설정하세요.',
            pwdB: '비밀번호를 설정하면 비밀번호와 메시지별 솔트로 PBKDF2 또는 Argon2id를 통해 키를 유도하고, 인증 암호로 내용을 암호화합니다. 비밀번호는 저장되지 않으며 암호문에서 역산할 수 없습니다.',
            s3: '3. 강도를 높이는 방법',
            strIntro: '강도의 첫 번째 요소는 바로 비밀번호 자체입니다.',
            str1: '대문자·소문자·숫자·기호를 섞은 길고 복잡한 비밀번호를 다른 곳에 재사용하지 않는 것이 아래 어떤 설정보다 효과가 큽니다.',
            str2: '비밀번호 외에 강도를 조절하는 두 개의 손잡이가 있고, 한 번에 하나만 표시됩니다: PBKDF2는 반복 횟수(최대 50M), Argon2id는 메모리 MB(최대 2048)를 올립니다.',
            str3: '값이 클수록 무차별 대입 공격은 느려지지만, 사용자가 기다리는 시간도 함께 길어집니다. 강도는 시간으로 사는 것이며 공짜 강도는 없습니다.',
            str4: '공격 비용을 바꾸는 것은 이 두 손잡이뿐입니다. 암호 알고리즘(AES-256-GCM과 ChaCha20-Poly1305 모두 256비트의 AEAD로 같은 등급), 출력 진법과 Emoji 버전은 크기와 호환성에만 영향을 주고 강도는 바꾸지 않습니다.',
            strNote: '알아둘 점: 강도 설정은 암호문 헤더에 저장되므로, 받는 쪽도 똑같은 대가를 치릅니다——대기 시간은 같고, 2048이면 메모리 약 2 GB가 필요합니다. 스마트폰이나 오래된 PC에서는 열리지 않을 수도 있습니다. 남에게 건넬 내용은 중간 단계로 하고, 2048은 오래 보관할 내용이면서 내 기기가 감당할 수 있는 경우에 사용하고, 실제 사용 전에 작은 파일로 먼저 확인하세요.',
            s4: '4. 암호화·복호화 알고리즘: 전체 과정',
            procIntro: '이 섹션은 도구가 사용자 데이터에 실제로 수행하는 작업을 단계별로 설명합니다 — 암호화를 눌러 복사 가능한 Emoji 문자열을 얻기까지, 그리고 복호화할 때의 역과정까지. 모든 단계는 브라우저 안에서 실행됩니다.',
            encFlowT: '암호화——사용자 내용에 일어나는 일:',
            e1: '포장: 텍스트나 파일은 먼저 작은 컨테이너에 담깁니다. 텍스트/바이너리 표시, 파일 이름(나중에 그대로 복원하기 위해 보관), 원시 바이트가 기록됩니다. 암호화는 입력을 절대 바꾸지 않습니다. 보이지 않는 서식 문자(제로 폭 공백, 방향 제어 문자 등)가 들어 있어도 그대로 암호화하며, 출력 상자에 안내 한 줄만 표시합니다.',
            e2: '압축: 데이터를 deflate로 한 번 압축합니다. 사진·동영상·압축파일 등 이미 압축된 일반 형식(jpg/png/mp4/zip 등)은 확장자로 인식해 압축을 건너뜁니다. 그 밖의 데이터는 처음 일부를 먼저 압축해 보고 실제로 작아지지 않으면 자동으로 무압축으로 되돌아갑니다——압축 가능한 데이터는 줄어들고, 압축 불가능한 데이터가 무압축보다 길어지는 일은 없습니다. 실제로 사용된 방식은 암호화 페이로드 안에 기록되어 변조할 수 없고, 선택한 파일 이름은 암호화 쪽의 참고 힌트일 뿐입니다.',
            e3: '일회용 난수: 브라우저 내장 암호학적 난수 생성원에서 16바이트 솔트를 뽑습니다. 메시지마다 다르기 때문에 같은 내용과 비밀번호로도 매번 다른 Emoji 문자열이 나옵니다.',
            e4: '키 유도: 솔트와 선택한 5개 설정(알고리즘, KDF 종류, 비용 수준, 출력 진법, Emoji 버전)을 합친 뒤 비밀번호와 함께 PBKDF2 또는 Argon2id에 넣어 32바이트 키 재료를 얻고, HKDF-SHA256으로 최종 암호화 키를 유도합니다. 비밀번호를 설정하지 않으면 고정된 공개 상수를 대신 사용합니다——‘비밀번호 없음 ≠ 기밀’인 이유가 바로 이것입니다.',
            e5: '인증 암호화: 페이로드는 새로 생성한 무작위 12바이트 IV를 사용해 AES-256-GCM 또는 ChaCha20-Poly1305로 암호화됩니다. 큰 페이로드는 1MB 세그먼트로 나눠 순서대로 스트리밍 처리되며——각 세그먼트는 고유한 인증 태그를 갖고, 메시지 내 위치가 nonce와 태그 양쪽에 새겨져 있어 세그먼트의 재배열·삭제·복제·절단이 모두 복호화 실패가 됩니다. 암호문 변조나 IV·키 불일치도 내용이 단 한 바이트라도 노출되기 전에 검출됩니다.',
            e6: '헤더: 30바이트 공개 헤더를 조립합니다——맨 앞에 랜덤 솔트를 그대로 놓고, 뒤이어 형식 버전, 비밀번호 표시, 모든 선택 항목, 암호화된 본문의 정확한 바이트 길이를 기록합니다(이 필드들은 가볍게 뒤섞어 같은 설정의 암호문이 똑같이 보이지 않게 한 것으로, 외관상의 고려일 뿐 비밀이 아닙니다). 이 설정 바이트들은 키 유도 솔트에도 함께 접혀 있어 헤더의 어떤 필드를 변조해도 다른 키가 유도되어 복호화가 실패합니다——헤더 역시 몰래 바꿀 수 없습니다.',
            e7: 'Emoji 인코딩: 마지막에 헤더와 본문을 Emoji로 씁니다——헤더는 항상 24글리프, 본문은 선택한 Emoji 버전과 진법에 따라 해당 버전에서 바이트 비용이 가장 낮은 글리프 알파벳으로 인코딩됩니다. 문자열이 출력 상자에 표시되어 바로 복사하거나 다운로드할 수 있습니다.',
            e8: '자기 점검: 암호화하는 동안 도구는 생성되는 Emoji 문자열을 즉시 다시 디코딩해 방금 암호화한 내용과 바이트 단위로 비교합니다. 첫 8MB는 연속으로 전체 검사하고, 그 이후에는 윈도우를 간격마다 추출해 표본 검사하므로 초대형 파일도 속도를 유지합니다. 게다가 모든 세그먼트는 자체 인증 태그를 갖므로 표본 검사가 덮지 않은 부분에 문제가 있으면 복호화 시 반드시 즉시 오류로 드러나며, 조용히 잘못된 암호문이 넘겨지는 일은 구조적으로 불가능합니다.',
            decFlowT: '복호화——같은 경로를 거꾸로:',
            d1: '헤더 먼저: 앞의 24개 Emoji에서 헤더를 디코딩해 필요한 모든 정보——형식 버전, 알고리즘, 비용 수준, 진법, Emoji 버전, 솔트, 본문 길이——를 얻고, 페이지의 옵션 메뉴가 이 설정에 맞춰 자동으로 전환되므로 직접 조정할 필요가 없습니다. 비밀번호가 필요한 암호문에 비밀번호를 입력하지 않았다면 무거운 작업을 시작하기 전에 알려줍니다. 반대로 비밀번호가 없는 암호문은 비밀번호를 입력해도 정상적으로 복호화됩니다——비밀번호는 단순히 무시되며 팝업으로 알려줍니다.',
            d2: '같은 키 재계산: 솔트와 헤더 설정에 사용자 비밀번호를 더해 동일한 KDF 사슬을 다시 지나, 암호화 때와 완전히 동일한 키를 정확히 재구성합니다. 비밀번호를 잘못 입력하면 전혀 무관한 다른 키가 됩니다.',
            d3: '디코딩과 검증: 먼저 이 암호문 자체의 글자 표에 속하지 않는 문자(리치 텍스트 편집기가 넣는 제로 폭 공백·방향 제어 문자·외래 문자 등)를 걸러 내고, 나머지 Emoji를 바이트로 디코딩합니다. 헤더에 기록된 본문 길이에서 각 1MB 세그먼트의 시작과 끝이 정확히 정해지며, 각 세그먼트는 고유 태그와 위치 정보로 개별 인증되어 검증을 통과해야 비로소 신뢰됩니다. 세그먼트 재배열·누락·중복·초과 분량·변조나 잘못된 비밀번호는 모두 즉시 전체 실패가 되며, 깨진 출력이나 일부만 복원된 출력이 눈에 보이는 일은 없습니다.',
            d4: '복원: 헤더에 기록된 방식으로 해제하고 컨테이너를 엽니다——텍스트는 그대로 출력 상자에 표시되고, 파일은 원래 이름으로 바이트 단위로 재구성되어 다운로드할 수 있습니다.',
            procTrust: '이 과정 체인이 신뢰할 만한 이유: 데이터는 어디로도 전송되지 않습니다(이 사이트는 완전한 정적 페이지이며 암호화·복호화 전 과정이 브라우저 안에서 완료되고, 어떤 서버로도 사용자의 데이터를 전송하지 않습니다). 모든 메시지에 새로운 랜덤 솔트와 IV가 담기고, 설정·압축 방식·파일 이름·본문 모든 계층이 세그먼트별 인증 태그에 묶여 있어 전송 중 어떤 변경도 잘못된 데이터를 반환하는 대신 명확한 실패로 감지됩니다. 바이트 단위 형식은 공개·동결된 규격이며 자동 회귀 테스트가 지키고, 모든 소스 코드는 MIT 라이선스로 공개되어 있습니다.',
            s5: '5. 각 옵션의 의미',
            optSwitch: '표준 / 최대 / 사용자 정의: 표준(페이지를 열 때 기본값) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0, 최대 = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0. 어느 쪽과도 다른 옵션을 고르면 자동으로 사용자 정의로 바뀌며 마지막 사용자 정의 조합을 기억합니다.',
            optAlgo: '암호화 알고리즘: 인증 암호를 선택합니다. AES-256-GCM(기본)은 업계 표준 인증 암호이고, ChaCha20-Poly1305는 또 다른 인증 암호로 모바일에서 보통 더 빠릅니다. 둘 다 인증 암호(AEAD)이므로 암호문이 변조되었거나 비밀번호가 틀리면 잘못된 데이터를 반환하지 않고 복호화가 실패합니다.',
            optKdf: '키 유도: PBKDF2(기본, CPU 전용)와 Argon2id. 의미: 비밀번호를 키로 바꾸는 단계를 어떻게 계산할지 정합니다. PBKDF2는 반복 횟수만큼 해시를 반복하고(시간이 들고 메모리는 거의 안 씀), Argon2id는 시도마다 정해진 메모리(64 / 128 / 256 / 512 / 1024 / 2048 MB, 기본 64 MB)를 채워야 해 GPU/오프라인 대입 비용이 크게 오릅니다. 비용: PBKDF2는 가볍고 어느 기기에서나 동작하며, Argon2id는 매번 그 메모리를 쓰고 더 느리고 1024/2048 MB는 스마트폰에서 OS가 회수할 수 있습니다. 절충: 일상 사용은 PBKDF2 + 더 높은 반복 횟수로 충분합니다. 강한 GPU 저항이 필요하고 기기 메모리가 충분할 때 Argon2id를 고릅니다. 64 MB가 균형 잡힌 기본값, 128/256 MB는 더 강하지만 느리고, 1024/2048 MB는 데스크톱용입니다. 참고: 이 선택(및 비용 수준)은 출력 크기에 전혀 영향을 주지 않으며, 암호화·복호화 소요 시간에만 영향을 줍니다. 또한 Argon2id 1024/2048 MB 또는 PBKDF2 50M을 선택하면 미리보기 단계에서 메모리를 모두 쓰지 않도록 출력 상자에 실시간 암호문 미리보기를 만들지 않고, 예상 크기와 소요 시간에 해당 단계의 안내 문구를 붙여 표시합니다. 암호화를 누르면 평소처럼 암호문이 생성됩니다.',
            optIter: '반복 횟수 / Argon2id 메모리 (MB, t=3): PBKDF2일 때는 Iteration Count(반복 횟수)로, 비밀번호를 키로 늘리는 횟수. 많을수록 무차별 대입에 강하지만 느립니다(100k 약 0.01초, 1M 약 0.1초, 50M 약 5초). Argon2id일 때는 Memory(메모리)로, 시도마다 채워야 하는 RAM(64 / 128 / 256 / 512 / 1024 / 2048 MB). 클수록 GPU 저항이 강하지만 느리고 복호화 기기의 메모리도 더 필요합니다. 기본값 1M / 64 MB가 균형입니다.',
            optBase: '출력 진법: Emoji 하나가 담는 비트 수. 본문 알파벳은 항상 선택한 버전에서 UTF-8 바이트 수가 가장 적은 글리프부터 쓰므로, 모든 버전에서 Base1024가 크기의 최적해입니다. v12.0부터 3바이트 59개 + 4바이트 965개 단일 코드포인트 Emoji로 1,024자리를 정확히 채웁니다(평균 3.94바이트, 약 3.15배). 더 작은 베이스는 글리프당 비트가 적어 암호문이 커지고, 더 큰 베이스(2048 등)는 6~35바이트 복합 Emoji를 끌어들여(평균 5.48~8.09바이트, 3.99~5.88배) 암호문이 오히려 커집니다. 그래서 Emoji 버전을 고르면 Base1024로 자동 선택됩니다.',
            optVer: 'Emoji 버전: 알파벳으로 사용할 Emoji 사전 버전. Output Base와 Emoji Version은 최적 조합으로 자동 잠깁니다. 버전을 고르면 최적 베이스(Base1024)로, 베이스를 고르면 최적 버전으로 전환됩니다(동률이면 가장 오래된 것: Base64~512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). 이렇게 하면 항상 최소 크기가 됩니다. Base2048 + 오래된 버전 같은 차선 조합은 암호문만 커지고 보안은 늘지 않습니다. 복호화에는 영향이 없습니다. 버전과 베이스는 헤더에 기록되어 어떤 조합이든 복호화됩니다.',
            s6: '6. 암호문이 매번 다른 이유',
            ivB: '암호화할 때마다 무작위 IV와 솔트를 생성하므로 내용과 비밀번호가 같아도 암호문은 달라집니다.',
            s7: '7. 텍스트와 파일',
            txtB: '텍스트(.txt, .md, 코드 등)는 텍스트로 처리되어 텍스트로 복원됩니다.',
            binB: '이미지·압축 파일 등 바이너리는 바이트 단위로 암호화되어 확장자에 따라 다운로드 가능한 파일로 복원됩니다.',
            s8: '8. 암호문이 더 큰 이유',
            sizeB: 'Emoji는 보통 3~4바이트 이상을 차지하지만 몇 비트만 담으므로 암호문은 원문의 약 3~4배가 됩니다. 이 차이를 줄이는 열쇠가 바로 ‘출력 진법(Base)’입니다. Emoji 하나가 담는 비트가 많을수록(진법이 클수록) 원문을 담는 데 필요한 Emoji 개수가 줄어듭니다. 다만 진법이 크다고 좋은 것은 아닙니다. 본문 알파벳은 바이트 비용이 가장 적은 글리프부터 쓰므로, 진법이 너무 작으면 글리프당 비트가 적어 개수가 줄지 않고, 진법이 너무 크면(2048 등) 더 긴 복합 Emoji를 끌어들여 글리프 하나의 바이트 비용이 오히려 올라갑니다. 양쪽손해를 다 막는 지점이 바로 Base1024입니다.',
            gzSizeB: '압축 다운로드(.gz)는 크기에 유리한 선택입니다. Emoji 텍스트 자체가 본 데이터 1바이트당 약 1.8~2.2바이트의 UTF-8 오버헤드를 담고, gzip이 그 대부분을 회수합니다. 실측으로 .gz 암호문 파일은 원 파일의 약 2배 이내입니다. 이미 압축된 데이터(사진·동영상)는 2배 상한에 가장 가깝고, 압축 가능한 데이터는 이보다 확연히 작습니다. .gz 파일은 그대로 업로드해 복호할 수 있고 풀어쓰기가 필요없습니다.',
            s9: '9. 보안 팁',
            tips: '민감한 내용에는 강한 비밀번호를 사용하세요. 비밀번호 없는 암호문으로 기밀을 보내지 마세요. 이 도구는 로컬에서 실행되지만 신뢰할 수 있는 기기에서 사용하세요. 또한 비밀번호를 잊으면 복구할 수 없어 데이터를 영구히 복호화할 수 없습니다. 암호문은 Emoji 문자열이므로 그대로 복사·전송하세요. Emoji를 바꾸는(피부색 제거·시퀀스 변경·텍스트 변환 등) 앱을 거치면 손상되어 복호화에 실패할 수 있습니다. 편집기가 자동으로 넣는 보이지 않는 서식 문자(제로 폭 공백 등)는 복호화 상자에 붙여넣을 때 자동으로 정리되어 복호화에 영향을 주지 않으며, 예측 정보에 정리된 개수가 표시됩니다. 암호화는 입력을 바꾸지 않으며, 보이지 않는 서식 문자가 있어도 그대로 암호화하고 출력 상자에 안내만 표시합니다.',
            s10: '10. 보안 모델: 지키는 것과 지키지 못하는 것',
            secA: '모두 로컬에서 실행됩니다. 암호화·복호화는 브라우저(WebCrypto + Web Worker) 안에서 이뤄지며, 평문과 비밀번호는 기기를 떠나지 않고 서버로 전송되지 않습니다(서버는 정적 페이지만 배포).',
            secB: '지키는 것: 기밀성과 무결성. 올바른 비밀번호가 없으면 암호문을 봐도 내용을 읽을 수 없습니다. 변조는 감지되며(AEAD), 잘못된 데이터를 반환하지 않고 복호화가 실패합니다.',
            secC: '지키지 못하는 것: 기기 침해(키로거·악성 확장·화면 캡처), 약하거나 유출된 비밀번호, 다른 앱이 클립보드를 읽는 것, 어깨너머 훔쳐보기, 비밀번호 없는 암호문을 기밀로 취급하는 것, 전송 중 Emoji가 바뀌는 것, 비밀번호 분실(복구 불가).',
            s11: '11. 면책 조항',
            s12: '12. 개인정보 처리방침',
            dsc1: '1. 용도 제한: 본 사이트의 암호화 도구는 학습·교류 및 합법적인 기술 디버깅 용도로만 제공되며, 불법적인 사용은 엄격히 금지합니다. 위반 사용으로 발생한 모든 법적 책임과 결과는 사용자 본인이 부담합니다(법률에 강행규정이 있는 경우 제외).',
            dsc2: '2. 데이터 안전: 본 도구의 모든 암호화·복호화 연산은 브라우저에서 로컬로 수행되며, 본 사이트는 사용자 데이터를 저장하지 않습니다. 민감하거나 기밀인 정보는 여기서 처리하지 마세요. 기기, 브라우저 환경 또는 사용자 본인의 조작(암호문과 비밀번호를 같은 안전하지 않은 경로로 보내는 등)으로 인한 데이터 유출에 대해 본 사이트는 책임을 지지 않습니다(법률에 강행규정이 있는 경우 제외).',
            privNote: '본 사이트는 쿠키를 사용하지 않고 트래픽 통계를 하지 않으며 개인정보를 수집하지 않습니다. 입력한 텍스트, 파일, 비밀번호는 항상 브라우저 안에서만 처리되며 어떤 서버로도 전송되지 않습니다. 브라우저에는 언어와 테마 설정, 그리고 소요 시간 추정에 쓰는 작은 성능 측정 캐시(실측 처리량과 KDF 소요 시간만 담으며 입력 내용·파일·비밀번호는 포함하지 않음)만 로컬에 저장됩니다. 호스팅 플랫폼은 자체 규칙에 따라 접근 로그를 기록할 수 있습니다.',
            backAria: 'DarkEmoji로 돌아가기',
            aboutLink: '소개'
        },
        ru: {
            mainTitle: 'DarkEmoji',
            sub: 'Текст и файлы в Emoji · как это работает и безопасность',
            intro: 'DarkEmoji прямо в браузере превращает текст или файл в длинную строку Emoji и восстанавливает его при расшифровке. Содержимое не загружается ни на какой сервер.',
            s1: '1. Два режима',
            enc: 'Шифрование (🔒): введите текст или загрузите файл → получите Emoji-шифртекст.',
            dec: 'Расшифровка (🔓): вставьте Emoji-шифртекст → восстановите исходный текст или файл.',
            s2: '2. Пароль: самое важное',
            warnT: 'Без пароля ≠ конфиденциально.',
            warnB: 'Без пароля ключ выводится из общедоступных параметров (публичная константа + уникальная для сообщения случайная соль), поэтому любой, у кого есть эта строка Emoji, сможет её расшифровать. Режим без пароля лишь маскирует содержимое под Emoji. Для конфиденциальных данных всегда задавайте пароль.',
            pwdB: 'С паролем ключ выводится из пароля и уникальной для сообщения соли через PBKDF2 или Argon2id, а содержимое шифруется аутентифицированным шифром. Пароль не сохраняется и не выводится из шифртекста.',
            s3: '3. Как повысить стойкость',
            strIntro: 'Первый и самый важный фактор — сам пароль.',
            str1: 'Длинный и сложный пароль с прописными и строчными буквами, цифрами и знаками, который вы не используете где-то ещё, даёт больше, чем любая настройка ниже.',
            str2: 'Помимо пароля есть два рычага стойкости, и одновременно виден только один: у PBKDF2 это число итераций (до 50M), у Argon2id это память в МБ (до 2048).',
            str3: 'Чем больше значение, тем медленнее перебор — и тем дольше ждёте вы сами. Стойкость покупается временем; бесплатной стойкости нет.',
            str4: 'Только эти два рычага меняют стоимость атаки. Алгоритм шифрования (AES-256-GCM и ChaCha20-Poly1305 — оба 256-бит AEAD, один класс), основание вывода и версия Emoji влияют только на размер и совместимость, а не на стойкость.',
            strNote: 'Важно знать: параметры стойкости хранятся в заголовке шифротекста, поэтому тот, кто расшифровывает, платит ту же цену — то же время ожидания, а на 2048 ещё и около 2 ГБ памяти. На телефоне или старом компьютере файл может просто не открыться. Для того, что вы передаёте другим, выбирайте средний уровень; 2048 оставляйте для того, что храните сами, на устройстве, которое это выдержит, и сначала проверьте на небольшом файле.',
            s4: '4. Алгоритмы шифрования и расшифровки: полный процесс',
            procIntro: 'В этом разделе шаг за шагом описано, что именно инструмент делает с вашими данными — от нажатия «Зашифровать» до строки Emoji, готовой к копированию, и обратно при расшифровке. Все шаги выполняются в вашем браузере.',
            encFlowT: 'Шифрование — что происходит с вашим содержимым:',
            e1: 'Упаковка: текст или файл помещается в небольшой контейнер, содержащий признак «текст/двоичные данные», имя файла (сохраняется, чтобы позже восстановить его как есть) и исходные байты. Шифрование никогда не изменяет ваш ввод: даже если в нём есть невидимые форматирующие символы (пробелы нулевой ширины, управляющие символы направления), он шифруется как есть — в поле вывода лишь появляется уведомление.',
            e2: 'Сжатие: данные один раз прогоняются через deflate. Обычно уже сжатые форматы (фото, видео, архивы — jpg/png/mp4/zip и т.п.) распознаются по расширению файла и сжатие полностью пропускается. Для остальных данных инструмент сначала пробует сжать начальный фрагмент и, если реального выигрыша нет, автоматически откатывается к без сжатия — сжимаемое уменьшается, а несжимаемое никогда не выходит длиннее несжатого. Фактически выбранный метод записан внутри шифруемой нагрузки и не может быть подделан; выбранное имя файла — лишь подсказка на стороне шифрования.',
            e3: 'Свежая случайность: из криптографического генератора случайных чисел вашего браузера берётся 16-байтовая соль. Она уникальна для каждого сообщения — поэтому одинаковые содержимое и пароль никогда не дают одинаковую строку Emoji дважды.',
            e4: 'Деривация ключа: соль объединяется с пятью выбранными параметрами (шифр, тип KDF, уровень затрат, основание вывода, версия Emoji) и вместе с вашим паролем подаётся в PBKDF2 или Argon2id, давая 32 байта ключевого материала, которые HKDF-SHA256 затем разворачивает в итоговый ключ шифрования. Если пароль не задан, используется фиксированная публичная константа — именно поэтому шифртекст без пароля не является конфиденциальным.',
            e5: 'Аутентифицированное шифрование: нагрузка шифруется AES-256-GCM или ChaCha20-Poly1305 с использованием свежего случайного 12-байтового IV. Большие нагрузки обрабатываются сегментами по 1 МБ, идущими потоком один за другим — каждый сегмент получает собственный аутентификационный тег, а его позиция в сообщении вшита и в nonce, и в тег, поэтому перестановка, удаление, дублирование или обрезание сегментов приводят к отказу расшифровки. Любая правка шифртекста, IV или ключа обнаруживается прежде, чем будет раскрыт хоть один байт.',
            e6: 'Заголовок: собирается 30-байтовый публичный заголовок — в начале соль записана как есть, далее версия формата, признак наличия пароля, все выбранные параметры и точная длина шифрованного тела в байтах (эти поля слегка перемешаны потоком маскировки, чтобы одинаковые настройки не давали одинаково выглядящее начало — это только внешний вид, не секрет). Поскольку эти байты параметров также входят в соль KDF, подделка любого поля заголовка выводит другой ключ и расшифровка не проходит: заголовок тоже нельзя незаметно подправить.',
            e7: 'Кодирование в Emoji: в конце заголовок и тело записываются как Emoji — заголовок всегда 24 глифа, тело кодируется самыми «дешёвыми» по байтам глифами выбранной версии Emoji в выбранном основании. Строка появляется в поле вывода — её можно скопировать или скачать.',
            e8: 'Самопроверка: прямо во время шифрования инструмент декодирует уже выданные Emoji обратно и сверяет байт в байт с тем, что только что зашифровал. Первые 8 МБ проверяются непрерывно полностью; дальше проверка идёт выборочными окнами, чтобы гигантские файлы оставались быстрыми. При этом каждый сегмент несёт собственный аутентификационный тег: если вне выборки что-то не так, расшифровка немедленно и громко об этом сообщит — молча неверный шифртекст вам не выдаётся.',
            decFlowT: 'Расшифровка — тот же путь в обратную сторону:',
            d1: 'Сначала заголовок: первые 24 Emoji декодируются в заголовок, дающий всё необходимое — версия формата, алгоритмы, уровни затрат, основание, версия Emoji, соль и длина тела; меню параметров на странице автоматически переключается на эти значения, так что настраивать ничего не нужно. Если сообщение требует пароль, а вы его не ввели, вам сообщат об этом до начала любой ресурсоёмкой работы; и наоборот, шифртекст без пароля успешно расшифровывается даже при введённом пароле — пароль просто игнорируется, о чём сообщает всплывающее окно.',
            d2: 'Тот же ключ: соль и параметры заголовка снова вместе с вашим паролем проходят ту же цепочку KDF, точно воссоздавая ключ шифрования. Неверный пароль выводит совсем другой, несвязанный ключ.',
            d3: 'Декодирование и проверка: сначала отбрасываются символы, не входящие в алфавит данного шифртекста (редакторы форматированного текста часто вставляют пробелы нулевой ширины, управляющие символы направления или посторонний текст), затем остальные Emoji декодируются в байты; записанная в заголовке длина тела точно задаёт границы каждого 1-мегабайтного сегмента, и каждый сегмент проверяется отдельно — собственным тегом с вшитой позицией — прежде, чем хоть один байт заслужит доверие. Перестановка, пропажа, дублирование, лишний или подделанный сегмент и неверный пароль приводят к немедленному полному отказу; вы никогда не увидите мусорный или частичный вывод.',
            d4: 'Распаковка: открытый текст разжимается записанным методом, контейнер вскрывается — текст появляется в поле вывода; файл побайтово восстанавливается под исходным именем, готовый к скачиванию.',
            procTrust: 'Почему этой цепочке можно доверять: данные никуда не отправляются (сайт — статическая страница, весь процесс шифрования и расшифровки идёт в браузере, и ваши данные не отправляются ни на какой сервер); каждое сообщение несёт свежую случайную соль и IV; каждый слой — параметры, метод сжатия, имя файла, содержимое — связан с посегментными тегами аутентификации, поэтому любое изменение при передаче приводит к громкому отказу расшифровки вместо возврата неверных данных; побайтовая спецификация формата опубликована и заморожена, защищена автоматическими регрессионными тестами, а весь исходный код открыт по лицензии MIT.',
            s5: '5. Что означает каждый параметр',
            optSwitch: 'Стандарт / Максимум / Свой: Стандарт (по умолчанию при открытии) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0; Максимум = AES-256-GCM + Argon2id 2048 MB + Base1024 + Emoji v12.0. Любой вариант, отличный от обоих, автоматически переключает на «Свой» и запоминает последнюю свою комбинацию.',
            optAlgo: 'Алгоритм шифрования: выбор аутентифицированного шифра. AES-256-GCM (по умолчанию) — стандартный аутентифицированный шифр; ChaCha20-Poly1305 — другой аутентифицированный шифр, обычно быстрее на мобильных. Оба являются аутентифицированным шифрованием (AEAD): при изменении шифртекста или неверном пароле расшифровка завершится ошибкой, а не вернёт неверные данные.',
            optKdf: 'Деривация ключа: PBKDF2 (по умолчанию, только CPU) и Argon2id. Смысл: как пароль превращается в ключ. PBKDF2 повторяет хеш столько раз, сколько задано итераций (тратит время, почти без памяти); Argon2id при каждой попытке обязан заполнить фиксированный объём памяти (64 / 128 / 256 / 512 / 1024 / 2048 MB, по умолчанию 64 MB), что сильно удорожает GPU/офлайн-подбор. Цена: PBKDF2 лёгкий и работает на любом устройстве; Argon2id каждый раз занимает эту память и работает медленнее, а при 1024/2048 MB память на телефоне может быть выгружена системой. Компромисс: для повседневных задач достаточно PBKDF2 с большим числом итераций; Argon2id выбирайте ради сильной защиты от GPU, если памяти устройства хватает — 64 MB это сбалансированное значение по умолчанию, 128/256 MB сильнее, но медленнее, 1024/2048 MB подходят настольным машинам. Примечание: этот выбор (и уровень затрат) вообще не влияет на размер результата — только на время шифрования/расшифровки. Кроме того, при выборе Argon2id 1024/2048 MB или PBKDF2 50M в поле вывода не строится предпросмотр шифртекста в реальном времени (чтобы не занять всю память ещё до запуска): вместо него показываются оценка размера и времени и предупреждение для этого уровня; нажатие «Зашифровать» по-прежнему выполняет шифрование.',
            optIter: 'Число итераций / Память Argon2id (MB, t=3): при PBKDF2 это Iteration Count — сколько раз пароль растягивается в ключ; больше раундов = сложнее перебор, но медленнее (100k ≈ 0,01 с, 1M ≈ 0,1 с, 50M ≈ 5 с). При Argon2id это Memory — сколько RAM должна заполнить каждая попытка (64 / 128 / 256 / 512 / 1024 / 2048 MB); больше памяти = сильнее защита от GPU, но медленнее и больше памяти на устройстве расшифровки. По умолчанию 1M / 64 MB — сбалансированные значения.',
            optBase: 'Основание вывода: сколько бит несёт каждый Emoji. Алфавит тела всегда берёт самые дешёвые глифы выбранной версии (минимум байт UTF-8), поэтому Base1024 — оптимальный по объёму для любой версии: начиная с v12.0 все 1 024 позиции заполняются 59 трёхбайтовыми + 965 четырёхбайтовыми однокодовыми Emoji (в среднем 3,94 байта, около 3,15×). Меньшие базы несут меньше бит на глиф — шифртекст больше; большие базы (2048 и т.п.) включают составные Emoji по 6–35 байт (в среднем 5,48–8,09 байта, 3,99×–5,88×) — шифртекст тоже больше. Поэтому при выборе версии база автоматически ставится в 1024.',
            optVer: 'Версия Emoji: версия словаря Emoji, используемого как алфавит. Output Base и Emoji Version автоматически фиксируются на оптимальной комбинации: при выборе версии ставится её оптимальная база (Base1024), при выборе базы — её оптимальная версия (при равенстве — самая старая: Base64–512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). Так любой выбор даёт минимальный размер. Субоптимальные пары вроде Base2048 со старой версией только увеличивают шифртекст, не повышая безопасность. На расшифровку это не влияет: версия и база записаны в заголовке, поэтому любая комбинация расшифровывается.',
            s6: '6. Почему шифртексты разные',
            ivB: 'При каждом шифровании создаются случайные IV и соль, поэтому одинаковые содержимое и пароль дают разный шифртекст.',
            s7: '7. Текст и файлы',
            txtB: 'Текст (.txt, .md, код и т. п.) обрабатывается как текст и восстанавливается как текст.',
            binB: 'Изображения, архивы и другие двоичные файлы шифруются побайтово и восстанавливаются как файлы для скачивания по расширению.',
            s8: '8. Почему шифртекст больше',
            sizeB: 'Каждый Emoji обычно занимает 3–4 байта и более, неся лишь несколько бит, поэтому шифртекст примерно в 3–4 раза больше исходного. Рычаг, который сокращает этот разрыв, — «основание вывода (Base)»: чем больше бит в одном Emoji (чем больше Base), тем меньше Emoji нужно, чтобы уместить исходные данные. Но больше — не значит лучше: алфавит тела берёт самые дешёвые по байтам глифы, при малом Base каждый глиф несёт мало бит и их число не сокращается, а при большом Base (2048 и т.п.) приходится втягивать длинные составные Emoji — байтовая цена одного глифа растёт. Base1024 — точка самого экономного баланса.',
            gzSizeB: 'Сжатая загрузка (.gz) — вариант по объёму: сам текст Emoji несёт около 1,8–2,2 байта накладных расходов UTF-8 на каждый байт нагрузки, а gzip возвращает большую часть этого. По измерениям файл .gz остаётся в пределах примерно 2× от исходного файла — уже сжатые данные (фото, видео) ближе всех к потолку 2×, сжимаемые данные выходят заметно меньше. Файл .gz можно загружать для расшифровки напрямую, распаковывать его не нужно.',
            s9: '9. Советы по безопасности',
            tips: 'Для конфиденциальных данных используйте надёжный пароль; не передавайте секреты в шифртексте без пароля; инструмент работает локально, но используйте его на доверенном устройстве. Забытый пароль восстановить нельзя — данные станут нечитаемыми навсегда. Сохраняйте шифртекст Emoji без изменений: пропуск через приложения, которые нормализуют или меняют Emoji (убирают модификаторы, меняют последовательности, превращают в текст), может его повредить и сломать расшифровку. Невидимые форматирующие символы, которые добавляют редакторы (например, пробелы нулевой ширины), автоматически очищаются при вставке в поле расшифровки и не мешают расшифровке — в прогнозе показывается, сколько символов удалено; шифрование не изменяет ваш ввод — такие символы шифруются как есть, а в поле вывода появляется лишь уведомление.',
            s10: '10. Модель безопасности: что защищается, а что нет',
            secA: 'Всё выполняется локально: шифрование и расшифровка идут в вашем браузере (WebCrypto + Web Worker); открытый текст и пароль не покидают устройство и не отправляются на сервер, который лишь раздаёт статическую страницу.',
            secB: 'Что защищается: конфиденциальность и целостность. Без правильного пароля увидевший шифртекст не прочитает содержимое; любое изменение обнаруживается (AEAD), и расшифровка завершается ошибкой, а не возвращает неверные данные.',
            secC: 'Что НЕ защищается: взломанное устройство (кейлоггер, вредоносное расширение, захват экрана), слабые или утёкшие пароли, чтение буфера обмена другими приложениями, подглядывание, использование шифртекста без пароля как конфиденциального, изменение Emoji при передаче и забытый пароль (не восстановить).',
            s11: '11. Отказ от ответственности',
            s12: '12. Политика конфиденциальности',
            dsc1: '1. Ограничения использования: инструмент шифрования на этом сайте предоставляется только для обучения, обмена опытом и законной технической отладки; любое незаконное использование строго запрещено. Вся юридическая ответственность и последствия за нарушение правил использования лежат на самом пользователе (за исключением случаев, когда закон содержит императивные нормы).',
            dsc2: '2. Безопасность данных: всё шифрование и расшифровка выполняются локально в браузере, сайт не хранит пользовательские данные; не обрабатывайте здесь особо чувствительную или секретную информацию. Сайт не несёт ответственности за утечки данных, вызванные вашим устройством, окружением браузера или вашими собственными действиями (например, отправкой шифротекста и пароля одним незащищённым каналом); это не распространяется на случаи, когда закон содержит императивные нормы.',
            privNote: 'Сайт не использует cookie, не ведёт статистику трафика и не собирает персональные данные; введённые текст, файлы и пароли обрабатываются только в вашем браузере и не отправляются ни на какой сервер; браузер локально сохраняет только настройки языка и темы, а также небольшой кэш замеров производительности для оценки времени (измеренная скорость и время KDF — без введённых данных, файлов и паролей); платформа хостинга может вести журналы доступа по своим правилам.',
            backAria: 'Назад в DarkEmoji',
            aboutLink: 'О программе'
        }
    };

    const FALLBACK = 'en';
    const TITLES = {
        en: 'About · DarkEmoji',
        'zh-Hans': '关于 DarkEmoji',
        'zh-Hant': '關於 DarkEmoji',
        ja: 'DarkEmoji について',
        ko: 'DarkEmoji 소개',
        ru: 'О программе · DarkEmoji'
    };

    // Same rule as the main page: follow the system language until the
    // user manually picks one (a manual pick is stored and always wins).
    function detectSystemLanguage() {
        const prefs = navigator.languages || [navigator.language || navigator.userLanguage || ''];
        for (const raw of prefs) {
            if (!raw) continue;
            const lower = String(raw).toLowerCase();
            if (lower.startsWith('zh')) {
                if (/(tw|hk|mo|hant)/.test(lower)) return 'zh-Hant';
                return 'zh-Hans';
            }
            const base = lower.split('-')[0];
            if (base === 'ja') return 'ja';
            if (base === 'ko') return 'ko';
            if (base === 'ru') return 'ru';
            if (base === 'en') return 'en';
        }
        return FALLBACK;
    }

    let current = localStorage.getItem('language') || detectSystemLanguage();
    if (!T[current]) current = FALLBACK;

    function apply(lang) {
        if (!T[lang]) lang = FALLBACK;
        current = lang;
        document.documentElement.lang = lang;
        const dict = T[lang];
        document.querySelectorAll('[data-k]').forEach(el => {
            const k = el.getAttribute('data-k');
            if (dict[k] !== undefined) el.textContent = dict[k];
        });
        const titleEl = document.getElementById('aboutTitle');
        if (titleEl && dict.mainTitle) titleEl.setAttribute('title', dict.mainTitle);
        document.querySelectorAll('[data-aria-k]').forEach(el => {
            const k = el.getAttribute('data-aria-k');
            if (dict[k] !== undefined) el.setAttribute('aria-label', dict[k]);
        });
        document.title = TITLES[lang] || TITLES.en;
        const link = document.getElementById('languageLink');
        const active = document.querySelector('.language-option[data-lang="' + lang + '"]');
        // Button shows the language endonym; the dropdown keeps English labels.
        if (link && active) link.textContent = active.dataset.native || active.textContent;
        document.querySelectorAll('.language-option').forEach(o => {
            o.classList.toggle('active', o.dataset.lang === lang);
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        apply(current);
        // Translated: release the i18n-boot gate set in the page <head>.
        document.documentElement.classList.remove('i18n-boot');
        const title = document.getElementById('aboutTitle');
        const goHome = () => { location.href = 'index.html'; };
        title.addEventListener('click', goHome);
        title.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); }
        });

        const link = document.getElementById('languageLink');
        const dropdown = document.getElementById('languageDropdown');
        link.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            dropdown.classList.toggle('show');
        });
        document.querySelectorAll('.language-option').forEach(opt => {
            opt.addEventListener('click', () => {
                localStorage.setItem('language', opt.dataset.lang);
                apply(opt.dataset.lang);
                dropdown.classList.remove('show');
            });
        });
        document.addEventListener('click', (e) => {
            if (dropdown && !dropdown.contains(e.target) && !link.contains(e.target)) {
                dropdown.classList.remove('show');
            }
        });
    });
})();
