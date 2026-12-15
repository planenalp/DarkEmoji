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
            pwdB: 'With a password, a key is derived from your password plus a per-message salt using PBKDF2, and the content is encrypted with authenticated encryption. The password is never stored and cannot be recovered from the ciphertext.',
            s3: '3. Encryption algorithms',
            aes: 'AES-256-GCM (default): an industry-standard authenticated cipher.',
            cha: 'ChaCha20-Poly1305: another authenticated cipher, usually faster on mobile.',
            aead: 'Both are authenticated encryption (AEAD): if the ciphertext is tampered with or the password is wrong, decryption fails instead of silently returning wrong data.',
            s4: '4. What each option means',
            optSwitch: 'Standard / Maximum / Custom: Standard (default when the page opens) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0; Maximum = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0. Whenever any option differs from both, the preset switches to Custom automatically and remembers your last custom combination.',
            optAlgo: 'Encryption Algorithm: chooses the authenticated cipher (AES-256-GCM or ChaCha20-Poly1305).',
            optKdf: 'Key Derivation: PBKDF2 (default, CPU only) vs Argon2id. Meaning: how the password is turned into the key. PBKDF2 repeats a hash per iteration (costs time, almost no memory); Argon2id must also fill a fixed amount of RAM per guess (32 / 64 / 128 / 256 / 512 / 1024 MB, default 64 MB), making GPU/offline cracking far more expensive. Cost: PBKDF2 is light and runs on any device; Argon2id uses that memory each time and is slower, and 512/1024 MB can be reclaimed by the OS on phones. Trade-off: PBKDF2 with a higher iteration count is enough for everyday use; choose Argon2id for strong GPU resistance if your device has the memory — 64 MB is the balanced default, 128/256 MB are stronger but slower, 512/1024 MB suit desktop-class machines. Note: this choice (and its cost level) does not change the output size at all — it only affects how long encryption/decryption takes.',
            optIter: 'Iteration Count / Argon2id Memory (MB): with PBKDF2 it shows Iteration Count — how many rounds the password is stretched into the key; more rounds = harder brute-force but slower (100k ≈ 0.01s, 1M ≈ 0.1s, 50M ≈ 5s). With Argon2id it shows Memory — how much RAM each guess must fill (32 / 64 / 128 / 256 / 512 / 1024 MB); more memory = stronger GPU resistance but slower and needs more RAM on the decrypt device. Default 1M / 64 MB are the balanced choices.',
            optBase: 'Output Base: how many bits each emoji carries. The body alphabet always takes the cheapest glyphs (fewest UTF-8 bytes) of the chosen version. Base1024 is the volume optimum for every version — v12.0+ fill all 1,024 slots with 59 three-byte + 965 four-byte single-codepoint emoji (average 3.94 bytes, about 3.15x output). Smaller bases carry fewer bits per glyph, so the ciphertext is larger; larger bases like 2048 must include 6–35 byte compound emoji (average 5.48–8.09 bytes, 3.99x–5.88x), so the ciphertext is larger too. That is why choosing an Emoji version auto-selects Base1024.',
            optVer: 'Emoji Version: which emoji library is used as the alphabet. Output Base and Emoji Version are auto-locked to the optimal combination: choosing a version selects its optimal base (1024), and choosing a base selects its optimal version (the oldest when several tie — Base64–512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). This keeps every selection at minimum size; a suboptimal pair like Base2048 with an older version only makes the ciphertext larger without adding security. Decryption is unaffected — the header records both values, so any combination still decrypts.',
            s5: '5. Why every ciphertext differs',
            ivB: 'Each encryption generates a random IV and salt, so the same content and password still produce different ciphertext.',
            s6: '6. Text and files',
            txtB: 'Text (.txt, .md, code, etc.) is handled as text and restored as text.',
            binB: 'Images, archives and other binary files are encrypted byte-for-byte and restored as downloadable files by extension.',
            s7: '7. Why ciphertext is larger',
            sizeB: 'Each emoji usually takes 3–4 bytes or more while carrying only a few bits, so the ciphertext is roughly 3–4× larger than the original. But bigger is not always better: the alphabet picks the cheapest glyphs, so Base1024 is the sweet spot — smaller bases carry fewer bits per glyph (larger), and larger bases like 2048 pull in longer compound emoji (larger too). Base1024 is the overall optimum.',
            s8: '8. Security tips',
            tips: 'Always use a strong password for sensitive content; never send confidential data in a no-password ciphertext; this tool runs locally, but use it on a trusted device. A forgotten password cannot be recovered — the data becomes permanently unreadable. Also keep the emoji ciphertext exactly as-is: passing it through apps that normalize or alter emoji (stripping modifiers, changing sequences, or converting to text) can corrupt it and make decryption fail.',
            s9: '9. Security model: what it protects, and what it does not',
            secA: 'Everything runs locally: encryption and decryption happen in your browser (WebCrypto + Web Worker); your plaintext and password never leave your device or reach the server, which only hosts the static page.',
            secB: 'What it protects: confidentiality and integrity. Without the correct password, anyone who sees the ciphertext cannot read the content; any tampering is detected (AEAD), so decryption fails instead of returning wrong data.',
            secC: 'What it does NOT protect: a compromised device (keylogger, malicious extension, screen capture), weak or leaked passwords, other apps reading your clipboard, shoulder-surfing, treating a no-password ciphertext as confidential, emoji altered in transit, or a forgotten password (unrecoverable).',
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
            pwdB: '设置密码后，工具会用 PBKDF2 从“你的密码 + 每条密文独有的盐值”推导密钥，再用带认证的加密算法加密内容。密码不会被保存，也无法从密文反推。',
            s3: '三、加密算法',
            aes: 'AES-256-GCM（默认）：业界标准的认证加密。',
            cha: 'ChaCha20-Poly1305：另一种认证加密，移动设备上通常更快。',
            aead: '两者都是带认证的加密（AEAD）：密文被篡改或密码不对时，解密会直接失败，而不会悄悄返回错误内容。',
            s4: '四、各个选项是什么意思',
            optSwitch: '标准 / 极限 / 自定义：标准（打开网页默认）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0；极限 = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0。只要任一选项与两者都不同，就会自动切到自定义，并记住你上次的自定义组合。',
            optAlgo: '加密算法：选择认证加密算法——AES-256-GCM 或 ChaCha20-Poly1305。',
            optKdf: '密钥派生：PBKDF2（默认，纯 CPU）与 Argon2id。意义：决定“把密码变成密钥”这一步怎么算。PBKDF2 按迭代次数重复哈希（花时间、几乎不吃内存）；Argon2id 每次猜解还必须填满固定内存（32 / 64 / 128 / 256 / 512 / 1024 MB，默认 64 MB），让 GPU/离线爆破成本大增。代价：PBKDF2 轻量、任何设备都能跑；Argon2id 每次占用对应内存且更慢，512/1024 MB 在手机上可能被系统回收。取舍：日常用“PBKDF2 + 更高迭代”已足够；想要强力抗 GPU 且设备内存充足才选 Argon2id——64 MB 是均衡默认，128/256 MB 更强但更慢，512/1024 MB 建议只在桌面端用。注意：这一选择（及其成本档位）完全不影响输出体积，只影响加/解密的耗时。',
            optIter: '迭代次数 / Argon2id 内存（MB）：选 PBKDF2 时是「迭代次数」——把密码拉伸成密钥的重复计算轮数，轮数越多越抗暴力破解、越慢（100k 约 0.01 秒、1M 约 0.1 秒、50M 约 5 秒）；选 Argon2id 时是「内存」——每次猜解必须填满的 RAM（32 / 64 / 128 / 256 / 512 / 1024 MB），内存越大越抗 GPU、越慢、解密设备也越吃内存。默认 1M / 64 MB 是均衡选择。',
            optBase: '输出进制：每个 Emoji 代表多少 bit。正文字母表永远只取当前版本里占字节最少的字形，因此所有版本下 **Base1024 都是体积最优解**——v12.0 起正好用 59 个 3 字节 + 965 个 4 字节单码点 Emoji 填满 1,024 位（平均 3.94 字节，约 3.15 倍）。更小的基数每个字形携带的 bit 更少，密文更大；更大的基数（如 2048）必须搭进 6~35 字节的复合 Emoji（平均 5.48~8.09 字节，3.99~5.88 倍），密文反而更大。所以选择 Emoji 版本时会自动切到 Base1024。',
            optVer: 'Emoji 版本：选用哪一版 Emoji 词表作为字母表。Output Base 与 Emoji Version 会自动锁定到最优组合：选版本时自动用它的最优基数（Base1024）；选基数时自动切到它的最优版本（并列时取最老——Base64~512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。这样每次选择都落在最小体积上；像 Base2048 + 更早版本这类次优组合只会让密文更大、不会增加安全性。解密不受影响：版本与基数都记录在密文头里，任何组合都能解。',
            s5: '五、每条密文为什么都不一样',
            ivB: '每次加密都会生成随机的 IV（初始向量）与盐值，所以即使内容和密码相同，密文也不同。',
            s6: '六、文本与文件',
            txtB: '文本（.txt、.md、代码等）按文本处理，解密后还原为文字。',
            binB: '图片、压缩包等二进制文件按字节原样加密，解密后按原扩展名还原为可下载的文件。',
            s7: '七、密文为什么更大',
            sizeB: '每个 Emoji 通常占 3–4 个字节甚至更多，却只携带几个 bit，所以密文体积大约会是原文的 3–4 倍。但并非越大越好：正文字母表按字节成本取字形，Base1024 才是体积甜点——更小的基数每个字形 bit 更少（更大），更大的基数（如 2048）又会引入更长的复合 Emoji（也更大），综合最优解是 Base1024。',
            s8: '八、安全建议',
            tips: '敏感内容务必设置强密码；不要用“不设密码”的密文传递机密；本工具在本地运行，仍建议在可信设备上使用。另外：忘记密码将无法找回，密文会永久无法解密；密文是一串 Emoji，请原样复制/传输，别让它经过会改动 Emoji（如去掉肤色、改写序列或转成文字）的软件，否则可能无法解密。',
            s9: '九、安全边界：能保护什么、不能保护什么',
            secA: '全部在本地执行：加解密都在你的浏览器里完成（WebCrypto + Web Worker），明文与密码不会离开你的设备、也不会传到服务器——服务器只托管静态页面。',
            secB: '能保护：机密性与完整性。没有正确密码的人即使拿到密文也读不出内容；密文一旦被篡改就会被检测到（AEAD），解密会直接失败，而不会悄悄给出错误内容。',
            secC: '不能保护：设备被入侵（键盘记录器、恶意扩展、截屏）、弱密码或密码泄露、被其它应用读取剪贴板、旁人在场偷看、把“不设密码”的密文当保密、密文 Emoji 在传输中被改写、以及忘记密码（无法找回）。',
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
            pwdB: '設定密碼後，工具會用 PBKDF2 從「你的密碼 + 每條密文獨有的鹽值」推導金鑰，再用帶認證的加密演算法加密內容。密碼不會被儲存，也無法從密文反推。',
            s3: '三、加密演算法',
            aes: 'AES-256-GCM（預設）：業界標準的認證加密。',
            cha: 'ChaCha20-Poly1305：另一種認證加密，行動裝置上通常更快。',
            aead: '兩者都是帶認證的加密（AEAD）：密文被竄改或密碼不對時，解密會直接失敗，而不會悄悄回傳錯誤內容。',
            s4: '四、各個選項是什麼意思',
            optSwitch: '標準 / 極限 / 自訂：標準（開啟網頁預設）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0；極限 = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0。只要任一選項與兩者都不同，就會自動切到自訂，並記住你上次的自訂組合。',
            optAlgo: '加密演算法：選擇認證加密演算法——AES-256-GCM 或 ChaCha20-Poly1305。',
            optKdf: '金鑰派生：PBKDF2（預設，純 CPU）與 Argon2id。意義：決定「把密碼變成金鑰」這一步怎麼算。PBKDF2 按迭代次數重複雜湊（花時間、幾乎不吃記憶體）；Argon2id 每次猜解還必須填滿固定記憶體（32 / 64 / 128 / 256 / 512 / 1024 MB，預設 64 MB），讓 GPU/離線爆破成本大增。代價：PBKDF2 輕量、任何裝置都能跑；Argon2id 每次佔用對應記憶體且更慢，512/1024 MB 在手機上可能被系統回收。取捨：日常用「PBKDF2 + 更高迭代」已足夠；想要強力抗 GPU 且裝置記憶體充足才選 Argon2id——64 MB 是均衡預設，128/256 MB 更強但更慢，512/1024 MB 建議只在桌面端用。注意：此選擇（及其成本檔位）完全不影響輸出體積，只影響加/解密耗時。',
            optIter: '迭代次數 / Argon2id 記憶體（MB）：選 PBKDF2 時是「迭代次數」——把密碼拉伸成金鑰的重複計算輪數，輪數越多越抗暴力破解、越慢（100k 約 0.01 秒、1M 約 0.1 秒、50M 約 5 秒）；選 Argon2id 時是「記憶體」——每次猜解必須填滿的 RAM（32 / 64 / 128 / 256 / 512 / 1024 MB），記憶體越大越抗 GPU、越慢、解密裝置也越吃記憶體。預設 1M / 64 MB 是均衡選擇。',
            optBase: '輸出進位：每個 Emoji 代表多少 bit。正文字母表永遠只取目前版本裡佔位元組最少的字形，因此所有版本下 **Base1024 都是體積最優解**——v12.0 起正好用 59 個 3 位元組 + 965 個 4 位元組單碼點 Emoji 填滿 1,024 位（平均 3.94 位元組，約 3.15 倍）。更小的基數每個字形攜帶的 bit 更少，密文更大；更大的基數（如 2048）必須納入 6~35 位元組的複合 Emoji（平均 5.48~8.09 位元組，3.99~5.88 倍），密文反而更大。所以選擇 Emoji 版本時會自動切到 Base1024。',
            optVer: 'Emoji 版本：選用哪一版 Emoji 詞表作為字母表。Output Base 與 Emoji Version 會自動鎖定到最優組合：選版本時自動用它的最優基數（Base1024）；選基數時自動切到它的最優版本（並列時取最舊——Base64~512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。這樣每次選擇都落在最小體積上；像 Base2048 + 更早版本這類次優組合只會讓密文更大、不會增加安全性。解密不受影響：版本與基數都記錄在密文頭裡，任何組合都能解。',
            s5: '五、每條密文為什麼都不一樣',
            ivB: '每次加密都會產生隨機的 IV（初始向量）與鹽值，所以即使內容和密碼相同，密文也不同。',
            s6: '六、文字與檔案',
            txtB: '文字（.txt、.md、程式碼等）按文字處理，解密後還原為文字。',
            binB: '圖片、壓縮檔等二進位檔案按位元組原樣加密，解密後按原副檔名還原為可下載的檔案。',
            s7: '七、密文為什麼更大',
            sizeB: '每個 Emoji 通常佔 3–4 個位元組甚至更多，卻只攜帶幾個 bit，所以密文體積大約會是原文的 3–4 倍。但並非越大越好：正文字母表按位元組成本取字形，Base1024 才是體積甜點——更小的基數每個字形 bit 更少（更大），更大的基數（如 2048）又會引入更長的複合 Emoji（也更大），綜合最優解是 Base1024。',
            s8: '八、安全建議',
            tips: '敏感內容務必設定強密碼；不要用「不設密碼」的密文傳遞機密；本工具在本機執行，仍建議在可信裝置上使用。另外：忘記密碼將無法找回，密文會永久無法解密；密文是一串 Emoji，請原樣複製/傳輸，別讓它經過會改動 Emoji（如去掉膚色、改寫序列或轉成文字）的軟體，否則可能無法解密。',
            s9: '九、安全邊界：能保護什麼、不能保護什麼',
            secA: '全部在本機執行：加解密都在你的瀏覽器裡完成（WebCrypto + Web Worker），明文與密碼不會離開你的裝置、也不會傳到伺服器——伺服器只託管靜態頁面。',
            secB: '能保護：機密性與完整性。沒有正確密碼的人即使拿到密文也讀不出內容；密文一旦被竄改就會被偵測到（AEAD），解密會直接失敗，而不會悄悄給出錯誤內容。',
            secC: '不能保護：裝置被入侵（鍵盤記錄器、惡意擴充功能、截圖）、弱密碼或密碼外洩、被其它應用程式讀取剪貼簿、旁人在場偷看、把「不設密碼」的密文當保密、密文 Emoji 在傳輸中被改寫、以及忘記密碼（無法找回）。',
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
            pwdB: 'パスワードを設定すると、パスワードとメッセージ固有のソルトから PBKDF2 で鍵を導出し、認証付き暗号で内容を暗号化します。パスワードは保存されず、暗号文から逆算できません。',
            s3: '3. 暗号アルゴリズム',
            aes: 'AES-256-GCM（既定）：業界標準の認証付き暗号。',
            cha: 'ChaCha20-Poly1305：もう一つの認証付き暗号。モバイルでは通常より高速。',
            aead: 'どちらも認証付き暗号（AEAD）：暗号文が改ざんされたりパスワードが違うと、誤った内容を返さず復号に失敗します。',
            s4: '4. 各オプションの意味',
            optSwitch: '標準 / 最大 / カスタム：標準（ページを開いたときの既定）= AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0、最大 = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0。どちらとも異なる設定にすると自動でカスタムに切り替わり、直前のカスタム設定を記憶します。',
            optAlgo: '暗号化アルゴリズム：認証付き暗号（AES-256-GCM / ChaCha20-Poly1305）を選択。',
            optKdf: '鍵導出：PBKDF2（既定・CPU のみ）と Argon2id。意味：「パスワードを鍵にする」処理をどう計算するか。PBKDF2 は反復回数だけハッシュを繰り返す（時間がかかり、メモリはほぼ不要）。Argon2id は試行ごとに固定量のメモリ（32 / 64 / 128 / 256 / 512 / 1024 MB、既定 64 MB）を埋める必要があり、GPU/オフライン攻撃のコストが大幅に上がります。コスト：PBKDF2 は軽量でどんな端末でも動きます。Argon2id は毎回その分のメモリを使い、より遅く、512/1024 MB はスマホでは OS に回収されることがあります。トレードオフ：日常利用は「PBKDF2 + 高い反復回数」で十分。強い GPU 耐性が欲しく、端末のメモリが足りる場合に Argon2id を選びます。64 MB が均衡の既定、128/256 MB はより強いが遅い、512/1024 MB はデスクトップ向け。注意：この選択（およびコスト水準）は出力サイズに一切影響せず、暗号化・復号の所要時間にのみ影響します。',
            optIter: 'イテレーション回数 / Argon2id メモリ (MB)：PBKDF2 のときは「Iteration Count（反復回数）」で、パスワードを鍵へ引き伸ばす回数。多いほど総当たりに強いが遅い（100k 約 0.01 秒・1M 約 0.1 秒・50M 約 5 秒）。Argon2id のときは「Memory（メモリ）」で、各試行が埋める RAM（32 / 64 / 128 / 256 / 512 / 1024 MB）。大きいほど GPU 耐性が強いが遅く、復号側のメモリも必要。既定の 1M / 64 MB が均衡です。',
            optBase: '出力基数：1 つの Emoji が運ぶ bit 数。本文のアルファベットは常に選択したバージョンで UTF-8 バイト数が最も少ない字形から取るため、どのバージョンでも **Base1024 が体積の最適解**です——v12.0 以降は 3 バイト 59 個 + 4 バイト 965 個の単一コードポイント Emoji で 1,024 枠をちょうど埋めます（平均 3.94 バイト、約 3.15 倍）。より小さい基数は 1 字形が運ぶ bit が少なく暗号文は大きくなり、より大きい基数（2048 など）は 6〜35 バイトの複合 Emoji を混ぜるため（平均 5.48〜8.09 バイト、3.99〜5.88 倍）暗号文はむしろ大きくなります。だから Emoji バージョンを選ぶと Base1024 に自動で切り替わります。',
            optVer: '絵文字バージョン：アルファベットとして使う Emoji 辞書の版。Output Base と Emoji Version は最適な組み合わせに自動でロックされます。バージョンを選ぶと最適な基数（Base1024）に、基数を選ぶと最適なバージョンに切り替わります（同率なら最も古いもの：Base64〜512 → v4.0、Base1024 → v12.0、Base2048 → v18.0）。これで常に最小サイズになります。Base2048 + 古いバージョンのような次善の組み合わせは暗号文が大きくなるだけで安全性は上がりません。復号には影響しません。バージョンと基数はヘッダーに記録され、どんな組み合わせでも復号できます。',
            s5: '5. 暗号文が毎回異なる理由',
            ivB: '暗号化ごとにランダムな IV とソルトを生成するため、内容とパスワードが同じでも暗号文は変わります。',
            s6: '6. テキストとファイル',
            txtB: 'テキスト（.txt、.md、コード等）はテキストとして処理し、テキストとして復元します。',
            binB: '画像や圧縮ファイルなどのバイナリはバイト単位で暗号化し、拡張子に応じてダウンロード可能なファイルとして復元します。',
            s7: '7. 暗号文が大きくなる理由',
            sizeB: 'Emoji は通常 3〜4 バイト以上を占めるのに数 bit しか運ばないため、暗号文は元の 3〜4 倍ほどになります。ただし大きければ良いわけではありません。アルファベットはバイト数の少ない字形から取るため、Base1024 が体積のスイートスポットです——より小さい基数は 1 字形の bit が少なく（大きい）、より大きい基数（2048 など）は長い複合 Emoji を混ぜるため（これも大きい）。総合最適は Base1024 です。',
            s8: '8. セキュリティのヒント',
            tips: '機密情報には必ず強力なパスワードを。パスワードなしの暗号文で機密を送らない。本ツールはローカルで動作しますが、信頼できる端末で使用してください。また、パスワードを忘れると復元できず、データは永久に復号できなくなります。暗号文は Emoji の並びなので、そのままコピー・送信してください。絵文字を変更する（肌色を外す・並びを変える・テキスト化する）アプリを経由すると壊れ、復号できなくなることがあります。',
            s9: '9. セキュリティモデル：守れるもの、守れないもの',
            secA: 'すべてローカルで実行されます。暗号化・復号はブラウザ内（WebCrypto + Web Worker）で行われ、平文とパスワードは端末から出ず、サーバーには送られません（サーバーは静的ページを配信するだけ）。',
            secB: '守れるもの：機密性と完全性。正しいパスワードがない限り、暗号文を見ただけでは内容を読めません。改ざんは検出され（AEAD）、誤ったデータを返さず復号が失敗します。',
            secC: '守れないもの：端末の侵害（キーロガー・悪意ある拡張機能・画面キャプチャ）、弱い・漏れたパスワード、他のアプリによるクリップボードの読み取り、のぞき見、「パスワードなし」の暗号文を機密扱いにすること、転送中の絵文字の書き換え、パスワード忘れ（復元不可）。',
            backAria: 'DarkEmoji に戻る',
            aboutLink: '概要'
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
            pwdB: '비밀번호를 설정하면 비밀번호와 메시지별 솔트로 PBKDF2를 통해 키를 유도하고, 인증 암호로 내용을 암호화합니다. 비밀번호는 저장되지 않으며 암호문에서 역산할 수 없습니다.',
            s3: '3. 암호화 알고리즘',
            aes: 'AES-256-GCM(기본): 업계 표준 인증 암호.',
            cha: 'ChaCha20-Poly1305: 또 다른 인증 암호로, 모바일에서 보통 더 빠릅니다.',
            aead: '둘 다 인증 암호(AEAD)입니다. 암호문이 변조되었거나 비밀번호가 틀리면 잘못된 데이터를 반환하지 않고 복호화가 실패합니다.',
            s4: '4. 각 옵션의 의미',
            optSwitch: '표준 / 최대 / 사용자 정의: 표준(페이지를 열 때 기본값) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0, 최대 = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0. 어느 쪽과도 다른 옵션을 고르면 자동으로 사용자 정의로 바뀌며 마지막 사용자 정의 조합을 기억합니다.',
            optAlgo: '암호화 알고리즘: 인증 암호(AES-256-GCM / ChaCha20-Poly1305) 선택.',
            optKdf: '키 유도: PBKDF2(기본, CPU 전용)와 Argon2id. 의미: 비밀번호를 키로 바꾸는 단계를 어떻게 계산할지 정합니다. PBKDF2는 반복 횟수만큼 해시를 반복하고(시간이 들고 메모리는 거의 안 씀), Argon2id는 시도마다 정해진 메모리(32 / 64 / 128 / 256 / 512 / 1024 MB, 기본 64 MB)를 채워야 해 GPU/오프라인 대입 비용이 크게 오릅니다. 비용: PBKDF2는 가볍고 어느 기기에서나 동작하며, Argon2id는 매번 그 메모리를 쓰고 더 느리고 512/1024 MB는 스마트폰에서 OS가 회수할 수 있습니다. 절충: 일상 사용은 PBKDF2 + 더 높은 반복 횟수로 충분합니다. 강한 GPU 저항이 필요하고 기기 메모리가 충분할 때 Argon2id를 고릅니다. 64 MB가 균형 잡힌 기본값, 128/256 MB는 더 강하지만 느리고, 512/1024 MB는 데스크톱용입니다. 참고: 이 선택(및 비용 수준)은 출력 크기에 전혀 영향을 주지 않으며, 암호화·복호화 소요 시간에만 영향을 줍니다.',
            optIter: '반복 횟수 / Argon2id 메모리 (MB): PBKDF2일 때는 Iteration Count(반복 횟수)로, 비밀번호를 키로 늘리는 횟수. 많을수록 무차별 대입에 강하지만 느립니다(100k 약 0.01초, 1M 약 0.1초, 50M 약 5초). Argon2id일 때는 Memory(메모리)로, 시도마다 채워야 하는 RAM(32 / 64 / 128 / 256 / 512 / 1024 MB). 클수록 GPU 저항이 강하지만 느리고 복호화 기기의 메모리도 더 필요합니다. 기본값 1M / 64 MB가 균형입니다.',
            optBase: '출력 진법: Emoji 하나가 담는 bit 수. 본문 알파벳은 항상 선택한 버전에서 UTF-8 바이트 수가 가장 적은 글리프부터 쓰므로, 모든 버전에서 **Base1024가 부피의 최적해**입니다. v12.0부터 3바이트 59개 + 4바이트 965개 단일 코드포인트 Emoji로 1,024자리를 정확히 채웁니다(평균 3.94바이트, 약 3.15배). 더 작은 베이스는 글리프당 비트가 적어 암호문이 커지고, 더 큰 베이스(2048 등)는 6~35바이트 복합 Emoji를 끌어들여(평균 5.48~8.09바이트, 3.99~5.88배) 암호문이 오히려 커집니다. 그래서 Emoji 버전을 고르면 Base1024로 자동 선택됩니다.',
            optVer: '이모지 버전: 알파벳으로 사용할 Emoji 사전 버전. Output Base와 Emoji Version은 최적 조합으로 자동 잠깁니다. 버전을 고르면 최적 베이스(Base1024)로, 베이스를 고르면 최적 버전으로 전환됩니다(동률이면 가장 오래된 것: Base64~512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). 이렇게 하면 항상 최소 크기가 됩니다. Base2048 + 오래된 버전 같은 차선 조합은 암호문만 커지고 보안은 늘지 않습니다. 복호화에는 영향이 없습니다. 버전과 베이스는 헤더에 기록되어 어떤 조합이든 복호화됩니다.',
            s5: '5. 암호문이 매번 다른 이유',
            ivB: '암호화할 때마다 무작위 IV와 솔트를 생성하므로 내용과 비밀번호가 같아도 암호문은 달라집니다.',
            s6: '6. 텍스트와 파일',
            txtB: '텍스트(.txt, .md, 코드 등)는 텍스트로 처리되어 텍스트로 복원됩니다.',
            binB: '이미지·압축 파일 등 바이너리는 바이트 단위로 암호화되어 확장자에 따라 다운로드 가능한 파일로 복원됩니다.',
            s7: '7. 암호문이 더 큰 이유',
            sizeB: 'Emoji는 보통 3~4바이트 이상을 차지하지만 몇 bit만 담으므로 암호문은 원문의 약 3~4배가 됩니다. 하지만 클수록 좋은 것은 아닙니다. 알파벳은 바이트 비용이 가장 적은 글리프부터 쓰므로 Base1024가 부피의 스위트 스폿입니다. 더 작은 베이스는 글리프당 비트가 적어 크고, 더 큰 베이스(2048 등)는 더 긴 복합 Emoji를 끌어들여 역시 큽니다. 종합 최적해는 Base1024입니다.',
            s8: '8. 보안 팁',
            tips: '민감한 내용에는 강한 비밀번호를 사용하세요. 비밀번호 없는 암호문으로 기밀을 보내지 마세요. 이 도구는 로컬에서 실행되지만 신뢰할 수 있는 기기에서 사용하세요. 또한 비밀번호를 잊으면 복구할 수 없어 데이터를 영구히 복호화할 수 없습니다. 암호문은 Emoji 문자열이므로 그대로 복사·전송하세요. 이모지를 바꾸는(피부색 제거·시퀀스 변경·텍스트 변환 등) 앱을 거치면 손상되어 복호화에 실패할 수 있습니다.',
            s9: '9. 보안 모델: 지키는 것과 지키지 못하는 것',
            secA: '모두 로컬에서 실행됩니다. 암호화·복호화는 브라우저(WebCrypto + Web Worker) 안에서 이뤄지며, 평문과 비밀번호는 기기를 떠나지 않고 서버로 전송되지 않습니다(서버는 정적 페이지만 배포).',
            secB: '지키는 것: 기밀성과 무결성. 올바른 비밀번호가 없으면 암호문을 봐도 내용을 읽을 수 없습니다. 변조는 감지되며(AEAD), 잘못된 데이터를 반환하지 않고 복호화가 실패합니다.',
            secC: '지키지 못하는 것: 기기 침해(키로거·악성 확장·화면 캡처), 약하거나 유출된 비밀번호, 다른 앱이 클립보드를 읽는 것, 어깨너머 훔쳐보기, 비밀번호 없는 암호문을 기밀로 취급하는 것, 전송 중 이모지가 바뀌는 것, 비밀번호 분실(복구 불가).',
            backAria: 'DarkEmoji로 돌아가기',
            aboutLink: '정보'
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
            pwdB: 'С паролем ключ выводится из пароля и уникальной для сообщения соли через PBKDF2, а содержимое шифруется аутентифицированным шифром. Пароль не сохраняется и не выводится из шифртекста.',
            s3: '3. Алгоритмы шифрования',
            aes: 'AES-256-GCM (по умолчанию): стандартный аутентифицированный шифр.',
            cha: 'ChaCha20-Poly1305: другой аутентифицированный шифр, обычно быстрее на мобильных.',
            aead: 'Оба являются аутентифицированным шифрованием (AEAD): при изменении шифртекста или неверном пароле расшифровка завершится ошибкой, а не вернёт неверные данные.',
            s4: '4. Что означает каждый параметр',
            optSwitch: 'Стандарт / Максимум / Свой: Стандарт (по умолчанию при открытии) = AES-256-GCM + PBKDF2 1M + Base1024 + Emoji v12.0; Максимум = AES-256-GCM + Argon2id 1024 MB + Base1024 + Emoji v12.0. Любой вариант, отличный от обоих, автоматически переключает на «Свой» и запоминает последнюю свою комбинацию.',
            optAlgo: 'Алгоритм шифрования: выбор аутентифицированного шифра (AES-256-GCM или ChaCha20-Poly1305).',
            optKdf: 'Деривация ключа: PBKDF2 (по умолчанию, только CPU) и Argon2id. Смысл: как пароль превращается в ключ. PBKDF2 повторяет хеш столько раз, сколько задано итераций (тратит время, почти без памяти); Argon2id при каждой попытке обязан заполнить фиксированный объём памяти (32 / 64 / 128 / 256 / 512 / 1024 MB, по умолчанию 64 MB), что сильно удорожает GPU/офлайн-подбор. Цена: PBKDF2 лёгкий и работает на любом устройстве; Argon2id каждый раз занимает эту память и работает медленнее, а 512/1024 MB на телефоне может быть выгружено системой. Компромисс: для повседневных задач достаточно PBKDF2 с большим числом итераций; Argon2id выбирайте ради сильной защиты от GPU, если памяти устройства хватает — 64 MB это сбалансированное значение по умолчанию, 128/256 MB сильнее, но медленнее, 512/1024 MB подходят настольным машинам. Примечание: этот выбор (и уровень затрат) вообще не влияет на размер результата — только на время шифрования/расшифровки.',
            optIter: 'Число итераций / Память Argon2id (MB): при PBKDF2 это Iteration Count — сколько раз пароль растягивается в ключ; больше раундов = сложнее перебор, но медленнее (100k ≈ 0,01 с, 1M ≈ 0,1 с, 50M ≈ 5 с). При Argon2id это Memory — сколько RAM должна заполнить каждая попытка (32 / 64 / 128 / 256 / 512 / 1024 MB); больше памяти = сильнее защита от GPU, но медленнее и больше памяти на устройстве расшифровки. По умолчанию 1M / 64 MB — сбалансированные значения.',
            optBase: 'Основание вывода: сколько бит несёт каждый Emoji. Алфавит тела всегда берёт самые дешёвые глифы выбранной версии (минимум байт UTF-8), поэтому **Base1024 — оптимальный по объёму для любой версии**: начиная с v12.0 все 1 024 позиции заполняются 59 трёхбайтовыми + 965 четырёхбайтовыми однокодовыми Emoji (в среднем 3,94 байта, около 3,15×). Меньшие базы несут меньше бит на глиф — шифртекст больше; большие базы (2048 и т.п.) включают составные Emoji по 6–35 байт (в среднем 5,48–8,09 байта, 3,99×–5,88×) — шифртекст тоже больше. Поэтому при выборе версии база автоматически ставится в 1024.',
            optVer: 'Версия эмодзи: версия словаря Emoji, используемого как алфавит. Output Base и Emoji Version автоматически фиксируются на оптимальной комбинации: при выборе версии ставится её оптимальная база (Base1024), при выборе базы — её оптимальная версия (при равенстве — самая старая: Base64–512 → v4.0, Base1024 → v12.0, Base2048 → v18.0). Так любой выбор даёт минимальный размер. Субоптимальные пары вроде Base2048 со старой версией только увеличивают шифртекст, не повышая безопасность. На расшифровку это не влияет: версия и база записаны в заголовке, поэтому любая комбинация расшифровывается.',
            s5: '5. Почему шифртексты разные',
            ivB: 'При каждом шифровании создаются случайные IV и соль, поэтому одинаковые содержимое и пароль дают разный шифртекст.',
            s6: '6. Текст и файлы',
            txtB: 'Текст (.txt, .md, код и т. п.) обрабатывается как текст и восстанавливается как текст.',
            binB: 'Изображения, архивы и другие двоичные файлы шифруются побайтово и восстанавливаются как файлы для скачивания по расширению.',
            s7: '7. Почему шифртекст больше',
            sizeB: 'Каждый Emoji обычно занимает 3–4 байта и более, неся лишь несколько бит, поэтому шифртекст примерно в 3–4 раза больше исходного. Но «больше» не значит «лучше»: алфавит берёт самые дешёвые глифы, поэтому Base1024 — оптимальная точка — меньшие базы несут меньше бит на глиф (крупнее), а большие базы (2048 и т.п.) втягивают длинные составные Emoji (тоже крупнее). Комплексный оптимум — Base1024.',
            s8: '8. Советы по безопасности',
            tips: 'Для конфиденциальных данных используйте надёжный пароль; не передавайте секреты в шифртексте без пароля; инструмент работает локально, но используйте его на доверенном устройстве. Забытый пароль восстановить нельзя — данные станут нечитаемыми навсегда. Сохраняйте шифртекст Emoji без изменений: пропуск через приложения, которые нормализуют или меняют Emoji (убирают модификаторы, меняют последовательности, превращают в текст), может его повредить и сломать расшифровку.',
            s9: '9. Модель безопасности: что защищается, а что нет',
            secA: 'Всё выполняется локально: шифрование и расшифровка идут в вашем браузере (WebCrypto + Web Worker); открытый текст и пароль не покидают устройство и не отправляются на сервер, который лишь раздаёт статическую страницу.',
            secB: 'Что защищается: конфиденциальность и целостность. Без правильного пароля увидевший шифртекст не прочитает содержимое; любое изменение обнаруживается (AEAD), и расшифровка завершается ошибкой, а не возвращает неверные данные.',
            secC: 'Что НЕ защищается: взломанное устройство (кейлоггер, вредоносное расширение, захват экрана), слабые или утёкшие пароли, чтение буфера обмена другими приложениями, подглядывание, использование шифртекста без пароля как конфиденциального, изменение Emoji при передаче и забытый пароль (не восстановить).',
            backAria: 'Назад в DarkEmoji',
            aboutLink: 'О проекте'
        }
    };

    const FALLBACK = 'en';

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
        document.title = (lang === 'zh-Hans' || lang === 'zh-Hant') ? '关于 DarkEmoji' : 'About · DarkEmoji';
        const link = document.getElementById('languageLink');
        const active = document.querySelector('.language-option[data-lang="' + lang + '"]');
        if (link && active) link.textContent = active.textContent;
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
