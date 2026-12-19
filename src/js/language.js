// Language DOM Elements
const languageLink = document.getElementById('languageLink');
const languageDropdown = document.getElementById('languageDropdown');
const languageOptions = languageDropdown?.querySelectorAll('.language-option'); // Add null check for safety

// Language State
// First visit (nothing stored yet): auto-detect from the device's system
// language list; anything unsupported falls back to English. A manual switch
// is persisted by setLanguage() and always wins on later visits.
function detectSystemLanguage() {
    const prefs = navigator.languages || [navigator.language || navigator.userLanguage || ''];
    for (const raw of prefs) {
        if (!raw) continue;
        const lower = String(raw).toLowerCase();
        if (lower.startsWith('zh')) {
            // Traditional Chinese for TW/HK/MO regions or explicit Hant script tags
            if (/(tw|hk|mo|hant)/.test(lower)) return 'zh-Hant';
            return 'zh-Hans';
        }
        const base = lower.split('-')[0];
        if (base === 'ja') return 'ja';
        if (base === 'ko') return 'ko';
        if (base === 'ru') return 'ru';
        if (base === 'en') return 'en';
    }
    return 'en'; // Unsupported system language: default to English
}

let currentLanguage = localStorage.getItem('language') || detectSystemLanguage();

// Translations
const translations = {
    en: {
        mainTitle: 'DarkEmoji',
        standardBtnText: 'Standard',
        maxBtnText: 'Maximum',
        customBtnText: 'Custom',
        inputPlaceholderEncrypt: 'Input text or any file',
        inputPlaceholderDecrypt: 'Input Emoji',
        expandBtnText: 'Expand',
        collapseBtnText: 'Collapse',
        pasteBtnText: 'Paste',
        copyBtnText: 'Copy',
        pastedBtnText: 'Pasted',
        copiedBtnText: 'Copied',
        clearBtnText: 'Clear',
        clearedBtnText: 'Cleared',
        emptyBtnText: 'Empty',
        selectOrDropText: 'Select or Drop',
        passwordPlaceholder: 'Password (optional)',
        showBtnText: 'Show',
        hideBtnText: 'Hide',
        generateBtnText: 'Generate',
        generatedBtnText: 'Generated',
        outputPlaceholderEncrypt: 'Output Emoji',
        outputPlaceholderDecrypt: 'Output text or original file',
        downloadText: 'Download',
        aboutLinkText: 'About',
        githubLinkText: 'GitHub',
        alertNoInput: 'No text or files were entered.',
        alertNoContentToDownload: 'No content to download.',
        alertNeedEncrypt: 'The content has not been encrypted yet — click Encrypt first.',
        alertNeedDecrypt: 'The content has not been decrypted yet — click Decrypt first.',
        alertCopyTextFailed: 'Failed to copy text.',
        alertBinaryUseDownload: 'This is a binary file: it was decrypted to raw bytes. Use Download to save it.',
        toastPasswordIgnored: 'This ciphertext has no password set, so the password you entered was ignored.',
        toastHugeFile: 'This file is very large — processing may take a long time or fail on browser memory limits. Processing continues…',
        alertPasteTextFailed: 'Failed to paste text.',
        alertEncryptError: 'Encryption failed',
        alertEncryptSelfCheckFailed:
                        'Self-check failed: the generated ciphertext could not be restored to the original data, so nothing was output. Please try different options, or report this issue.',
        alertDecryptError: 'Decryption failed',
        alertDecryptWrongPassword:
            'Wrong password, or the ciphertext is corrupted. Please make sure the password matches the one used for encryption.',
        alertPasswordRequired: 'This ciphertext was encrypted with a password. Please enter the password and decrypt again.',
        alertDecryptMissingPassword:
            'This ciphertext appears to be encrypted with a password. Please enter the password used for encryption.',
        alertDecryptInvalidCipher:
            'Unrecognized ciphertext. Please make sure you pasted the complete encrypted result, not the preview.',
        alertUnexpectedError: 'Unexpected error',
        alertCopyFailed: 'Failed to copy.',
        alertCopyTooLarge:
            'This ciphertext is too long to copy safely ({0} characters). Please use Download to save it as a file, then drag that file into the decrypt area.',
        alertDownloadFailed: 'Download failed.',
        alertFileTypeNotTxt:
            'In decryption mode only .txt and .gz files are supported. Please drop a .txt or .gz file and try again.',
        toastDecodeFileFailed: 'Failed to decode the file content. Please check the file format or contents.',
        toastParamsExtractError: 'An error occurred while extracting encryption parameters.',
        optionAlgorithmLabel: 'Encryption Algorithm',
        optionKdfLabel: 'Key Derivation',
        optionArgon2MemLabel: 'Argon2id Memory (MB, t=3)',
        optionIterationsLabel: 'Iteration Count',
        optionBaseLabel: 'Output Base',
        optionEmojiVersionLabel: 'Emoji Version',
        previewLabel: 'Preview [{0}/{1}]',
        restoredLabel: 'Restored [{0}]',
        ariaEncryptMode: 'Encrypt',
        ariaDecryptMode: 'Decrypt',
        progressResume: 'Resume',
        progressPause: 'Pause',
        progressStop: 'Stop',
        progressFinalizing: 'Finalizing file…',
        predTitle: 'Estimated output',
        predLineRaw: 'Direct Download (.txt): size ≈{0} MB, time ≈{1}',
        predLineGz: 'Compressed Download (.gz): size ≈{0} MB, time ≈{1}',
        decPredTitle: 'Estimated restore',
        decPredLine: 'Restored size ≤{0} MB (uncompressed) / ≈{1} MB (compressed), time ≈{2}',
        decPredNeedsPassword: 'This ciphertext requires the correct password',
        decPredCleaned: 'Cleaned {0} foreign character(s) from the input automatically (invisible formatting etc.)',
        encPredDirty: 'Input contains {0} invisible format character(s) — they will be encrypted as-is (not cleaned)',
        predArgonMemWarn: 'This tier needs about {0} GB of memory; devices with low memory may fail or crash',
        predPbkdf2SlowWarn: 'The iteration count is extremely high; encryption and decryption take a long time',
        downloadOptRaw: 'Direct',
        downloadOptGzip: 'Compressed',
        downloadOptGzipHint: 'Compressing adds about {0}',
        alertGzipUnsupported: 'This browser does not support compressed downloads.',
        alertGzipTooLarge: 'This .gz decompresses to an unusually large size and was refused (possible gzip bomb).',
        alertCopyPasswordFailed: 'Failed to copy password.',
        alertPastePasswordFailed: 'Failed to paste password.',
        alertReadFileError: 'Error reading file: {0}',
    },
    'zh-Hans': {
        mainTitle: 'DarkEmoji',
        standardBtnText: '标准',
        maxBtnText: '极限',
        customBtnText: '自定义',
        inputPlaceholderEncrypt: '输入文本或任意文件',
        inputPlaceholderDecrypt: '输入 Emoji',
        expandBtnText: '展开',
        collapseBtnText: '折叠',
        pasteBtnText: '粘贴',
        copyBtnText: '复制',
        pastedBtnText: '已粘贴',
        copiedBtnText: '已复制',
        clearBtnText: '清除',
        clearedBtnText: '已清除',
        emptyBtnText: '空',
        selectOrDropText: '选择或拖放',
        passwordPlaceholder: '密码（可选）',
        showBtnText: '显示',
        hideBtnText: '隐藏',
        generateBtnText: '生成',
        generatedBtnText: '已生成',
        outputPlaceholderEncrypt: '输出 Emoji',
        outputPlaceholderDecrypt: '输出文本或原始文件',
        downloadText: '下载',
        aboutLinkText: '关于',
        githubLinkText: 'GitHub',
        alertNoInput: '未输入任何文本或文件。',
        alertNoContentToDownload: '没有可下载的内容。',
        alertNeedEncrypt: '当前内容尚未加密，请先点击「加密」。',
        alertNeedDecrypt: '当前内容尚未解密，请先点击「解密」。',
        alertCopyTextFailed: '复制文本失败。',
        alertBinaryUseDownload: '这是二进制文件，已还原为原始字节，请用「下载」保存。',
        toastPasswordIgnored: '这条密文没有设置密码，你输入的密码已被忽略。',
        toastHugeFile: '这个文件非常大，处理可能耗时很久，甚至可能因浏览器内存限制而失败。仍在继续处理…',
        alertPasteTextFailed: '粘贴文本失败。',
        alertEncryptError: '加密失败',
        alertEncryptSelfCheckFailed:
                        '自检失败：生成的密文无法还原为原始数据，已中止加密（未输出任何结果）。请换用其他参数重试，或反馈此问题。',
        alertDecryptError: '解密失败',
        alertDecryptWrongPassword: '密码错误或密文已损坏。请确认密码与加密时使用的密码一致。',
        alertPasswordRequired: '该密文使用了密码加密，请先输入密码再解密。',
        alertDecryptMissingPassword: '此密文似乎是用密码加密的，请在密码框填写加密时使用的密码。',
        alertDecryptInvalidCipher: '无法识别该密文。请确认粘贴的是完整的加密结果（而不是预览内容）。',
        alertUnexpectedError: '发生意外错误',
        alertCopyFailed: '复制失败。',
        alertCopyTooLarge:
            '密文过长（{0} 个字符），直接复制可能导致页面卡顿。请改用「下载」保存为文件，再把文件拖入解密窗口。',
        alertDownloadFailed: '下载失败。',
        alertFileTypeNotTxt: '解密模式仅支持 .txt 和 .gz 文件，请重新拖入 .txt 或 .gz 文件。',
        toastDecodeFileFailed: '解码文件内容失败，请检查文件格式或内容。',
        toastParamsExtractError: '提取加密参数时发生错误。',
        optionAlgorithmLabel: '加密算法',
        optionKdfLabel: '密钥派生',
        optionArgon2MemLabel: 'Argon2id 内存（MB，t=3）',
        optionIterationsLabel: '迭代次数',
        optionBaseLabel: '输出进制',
        optionEmojiVersionLabel: 'Emoji 版本',
        previewLabel: '预览 [{0}/{1}]',
        restoredLabel: '已还原 [{0}]',
        ariaEncryptMode: '加密',
        ariaDecryptMode: '解密',
        progressResume: '继续',
        progressPause: '暂停',
        progressStop: '停止',
        progressFinalizing: '正在完成文件保存…',
        predTitle: '预计输出',
        predLineRaw: '直接下载（.txt）：尺寸约 {0} MB，耗时约 {1}',
        predLineGz: '压缩下载（.gz）：尺寸约 {0} MB，耗时约 {1}',
        decPredTitle: '预计还原',
        decPredLine: '还原尺寸 ≤{0} MB（未压缩）/ 约 {1} MB（已压缩），耗时约 {2}',
        decPredNeedsPassword: '此密文需要正确密码',
        decPredCleaned: '检测到输入混入 {0} 个外来字符（不可见格式符等），已自动清理',
        encPredDirty: '输入含 {0} 个不可见格式字符——将原样加密（不做清理）',
        predArgonMemWarn: '此档位需约 {0} GB 内存，低内存设备可能失败或崩溃',
        predPbkdf2SlowWarn: '迭代次数极高，加解密耗时较长',
        downloadOptRaw: '直接',
        downloadOptGzip: '压缩',
        downloadOptGzipHint: '压缩约需额外 {0}',
        alertGzipUnsupported: '当前浏览器不支持压缩下载。',
        alertGzipTooLarge: '该 .gz 解压后体积异常巨大，已拒绝处理（可能是 gzip 炸弹）。',
        alertCopyPasswordFailed: '复制密码失败。',
        alertPastePasswordFailed: '粘贴密码失败。',
        alertReadFileError: '读取文件错误：{0}',
    },
    'zh-Hant': {
        mainTitle: 'DarkEmoji',
        standardBtnText: '標準',
        maxBtnText: '極限',
        customBtnText: '自訂',
        inputPlaceholderEncrypt: '輸入文字或任意檔案',
        inputPlaceholderDecrypt: '輸入 Emoji',
        expandBtnText: '展開',
        collapseBtnText: '摺疊',
        pasteBtnText: '貼上',
        copyBtnText: '複製',
        pastedBtnText: '已貼上',
        copiedBtnText: '已複製',
        clearBtnText: '清除',
        clearedBtnText: '已清除',
        emptyBtnText: '空',
        selectOrDropText: '選取或拖放',
        passwordPlaceholder: '密碼（可選）',
        showBtnText: '顯示',
        hideBtnText: '隱藏',
        generateBtnText: '產生',
        generatedBtnText: '已產生',
        outputPlaceholderEncrypt: '輸出 Emoji',
        outputPlaceholderDecrypt: '輸出文字或原始檔案',
        downloadText: '下載',
        aboutLinkText: '關於',
        githubLinkText: 'GitHub',
        alertNoInput: '未輸入任何文字或檔案。',
        alertNoContentToDownload: '沒有可下載的內容。',
        alertNeedEncrypt: '目前內容尚未加密，請先點擊「加密」。',
        alertNeedDecrypt: '目前內容尚未解密，請先點擊「解密」。',
        alertCopyTextFailed: '複製文字失敗。',
        alertBinaryUseDownload: '這是二進位檔案，已還原為原始位元組，請用「下載」儲存。',
        toastPasswordIgnored: '這則密文沒有設定密碼，你輸入的密碼已被忽略。',
        toastHugeFile: '這個檔案非常大，處理可能耗時很久，甚至可能因瀏覽器記憶體限制而失敗。仍在繼續處理…',
        alertPasteTextFailed: '貼上文字失敗。',
        alertEncryptError: '加密失敗',
        alertEncryptSelfCheckFailed:
                        '自檢失敗：生成的密文無法還原為原始資料，已中止加密（未輸出任何結果）。請改用其他參數重試，或回報此問題。',
        alertDecryptError: '解密失敗',
        alertDecryptWrongPassword: '密碼錯誤或密文已損壞。請確認密碼與加密時使用的密碼一致。',
        alertPasswordRequired: '該密文使用了密碼加密，請先輸入密碼再解密。',
        alertDecryptMissingPassword: '此密文似乎是用密碼加密的，請在密碼框填寫加密時使用的密碼。',
        alertDecryptInvalidCipher: '無法識別該密文。請確認貼上的是完整的加密結果（而不是預覽內容）。',
        alertUnexpectedError: '發生意外錯誤',
        alertCopyFailed: '複製失敗。',
        alertCopyTooLarge:
            '密文過長（{0} 個字元），直接複製可能導致頁面卡頓。請改用「下載」儲存為檔案，再把檔案拖入解密視窗。',
        alertDownloadFailed: '下載失敗。',
        alertFileTypeNotTxt: '解密模式僅支援 .txt 和 .gz 檔案，請重新拖入 .txt 或 .gz 檔案。',
        toastDecodeFileFailed: '解碼檔案內容失敗，請檢查檔案格式或內容。',
        toastParamsExtractError: '擷取加密參數時發生錯誤。',
        optionAlgorithmLabel: '加密演算法',
        optionKdfLabel: '金鑰派生',
        optionArgon2MemLabel: 'Argon2id 記憶體（MB，t=3）',
        optionIterationsLabel: '迭代次數',
        optionBaseLabel: '輸出進位',
        optionEmojiVersionLabel: 'Emoji 版本',
        previewLabel: '預覽 [{0}/{1}]',
        restoredLabel: '已還原 [{0}]',
        ariaEncryptMode: '加密',
        ariaDecryptMode: '解密',
        progressResume: '繼續',
        progressPause: '暫停',
        progressStop: '停止',
        progressFinalizing: '正在完成檔案儲存…',
        predTitle: '預計輸出',
        predLineRaw: '直接下載（.txt）：尺寸約 {0} MB，耗時約 {1}',
        predLineGz: '壓縮下載（.gz）：尺寸約 {0} MB，耗時約 {1}',
        decPredTitle: '預計還原',
        decPredLine: '還原尺寸 ≤{0} MB（未壓縮）/ 約 {1} MB（已壓縮），耗時約 {2}',
        decPredNeedsPassword: '此密文需要正確密碼',
        decPredCleaned: '偵測到輸入混入 {0} 個外來字元（不可見格式符等），已自動清理',
        encPredDirty: '輸入含 {0} 個不可見格式字元——將原樣加密（不做清理）',
        predArgonMemWarn: '此檔位需約 {0} GB 記憶體，低記憶體裝置可能失敗或崩潰',
        predPbkdf2SlowWarn: '迭代次數極高，加解密耗時較長',
        downloadOptRaw: '直接',
        downloadOptGzip: '壓縮',
        downloadOptGzipHint: '壓縮約需額外 {0}',
        alertGzipUnsupported: '目前瀏覽器不支援壓縮下載。',
        alertGzipTooLarge: '該 .gz 解壓後體積異常巨大，已拒絕處理（可能是 gzip 炸彈）。',
        alertCopyPasswordFailed: '複製密碼失敗。',
        alertPastePasswordFailed: '貼上密碼失敗。',
        alertReadFileError: '讀取檔案錯誤：{0}',
    },
    ja: {
        mainTitle: 'DarkEmoji',
        standardBtnText: '標準',
        maxBtnText: '最大',
        customBtnText: 'カスタム',
        inputPlaceholderEncrypt: 'テキストまたは任意のファイルを入力',
        inputPlaceholderDecrypt: '入力 Emoji',
        expandBtnText: '展開',
        collapseBtnText: '折りたたむ',
        pasteBtnText: '貼り付け',
        copyBtnText: 'コピー',
        pastedBtnText: '貼り付けました',
        copiedBtnText: 'コピーしました',
        clearBtnText: 'クリア',
        clearedBtnText: 'クリアしました',
        emptyBtnText: '空',
        selectOrDropText: '選択またはドロップ',
        passwordPlaceholder: 'パスワード（任意）',
        showBtnText: '表示',
        hideBtnText: '非表示',
        generateBtnText: '生成',
        generatedBtnText: '生成されました',
        outputPlaceholderEncrypt: '出力 Emoji',
        outputPlaceholderDecrypt: 'テキストまたは元のファイルを出力',
        downloadText: 'ダウンロード',
        aboutLinkText: 'About',
        githubLinkText: 'GitHub',
        alertNoInput: 'テキストまたはファイルが入力されていません。',
        alertNoContentToDownload: 'ダウンロードする内容がありません。',
        alertNeedEncrypt: 'このコンテンツはまだ暗号化されていません。先に「暗号化」をクリックしてください。',
        alertNeedDecrypt: 'このコンテンツはまだ復号されていません。先に「復号」をクリックしてください。',
        alertCopyTextFailed: 'テキストのコピーに失敗しました。',
        alertBinaryUseDownload: 'バイナリファイルです（復号結果は生のバイト列）。「ダウンロード」で保存してください。',
        toastPasswordIgnored: 'この暗号文はパスワード未設定のため、入力したパスワードは無視されました。',
        toastHugeFile: 'このファイルは非常に大きく、処理に長時間かかるか、ブラウザのメモリ制限で失敗する可能性があります。処理は継続中です…',
        alertPasteTextFailed: 'テキストの貼り付けに失敗しました。',
        alertEncryptError: '暗号化に失敗しました',
        alertEncryptSelfCheckFailed:
                        '自己チェックに失敗しました：生成した暗号文を元データに戻せないため、暗号化を中止しました（出力なし）。別の設定で再試行するか、この問題を報告してください。',
        alertDecryptError: '復号に失敗しました',
        alertDecryptWrongPassword:
            'パスワードが違うか、暗号文が破損しています。暗号化時と同じパスワードか確認してください。',
        alertPasswordRequired: 'この暗号文はパスワードで暗号化されています。パスワードを入力してから復号してください。',
        alertDecryptMissingPassword:
            'この暗号文はパスワードで暗号化されているようです。暗号化時のパスワードを入力してください。',
        alertDecryptInvalidCipher:
            '暗号文を認識できません。プレビューではなく完全な暗号化結果を貼り付けてください。',
        alertUnexpectedError: '予期しないエラーが発生しました',
        alertCopyFailed: 'コピーに失敗しました。',
        alertCopyTooLarge:
            '暗号文が長すぎるため（{0} 文字）、コピーするとページが固まるおそれがあります。「ダウンロード」でファイルとして保存し、そのファイルを復号エリアにドラッグしてください。',
        alertDownloadFailed: 'ダウンロードに失敗しました。',
        alertFileTypeNotTxt:
            '復号モードでは .txt と .gz ファイルのみ対応しています。.txt または .gz ファイルをドロップし直してください。',
        toastDecodeFileFailed: 'ファイル内容のデコードに失敗しました。ファイル形式や内容を確認してください。',
        toastParamsExtractError: '暗号化パラメータの抽出中にエラーが発生しました。',
        optionAlgorithmLabel: '暗号化アルゴリズム',
        optionKdfLabel: '鍵導出',
        optionArgon2MemLabel: 'Argon2id メモリ (MB, t=3)',
        optionIterationsLabel: 'イテレーション回数',
        optionBaseLabel: '出力基数',
        optionEmojiVersionLabel: 'Emoji バージョン',
        previewLabel: 'プレビュー [{0}/{1}]',
        restoredLabel: '復元済み [{0}]',
        ariaEncryptMode: '暗号化',
        ariaDecryptMode: '復号',
        progressResume: '再開',
        progressPause: '一時停止',
        progressStop: '停止',
        progressFinalizing: 'ファイルを保存しています…',
        predTitle: '出力予測',
        predLineRaw: '直接ダウンロード（.txt）：サイズ 約 {0} MB、時間 約 {1}',
        predLineGz: '圧縮ダウンロード（.gz）：サイズ 約 {0} MB、時間 約 {1}',
        decPredTitle: '復号予測',
        decPredLine: '復号サイズ ≤{0} MB（非圧縮）/ 約 {1} MB（圧縮済）、時間 約 {2}',
        decPredNeedsPassword: 'この暗号文には正しいパスワードが必要です',
        decPredCleaned: '入力に混入した {0} 個の外来文字（不可視の書式文字など）を自動で取り除きました',
        encPredDirty: '入力に {0} 個の不可視書式文字が含まれています——そのまま暗号化されます（取り除きません）',
        predArgonMemWarn: 'この設定には約 {0} GB のメモリが必要です。メモリが少ない端末では失敗またはクラッシュする可能性があります',
        predPbkdf2SlowWarn: 'イテレーション回数が非常に多いため、暗号化・復号に時間がかかります',
        downloadOptRaw: '直接',
        downloadOptGzip: '圧縮',
        downloadOptGzipHint: '圧縮に約 {0} かかります',
        alertGzipUnsupported: 'このブラウザは圧縮ダウンロードに対応していません。',
        alertGzipTooLarge: 'この .gz は解凍後のサイズが異常に大きく、処理を拒否しました（gzip 爆弾の可能性）。',
        alertCopyPasswordFailed: 'パスワードのコピーに失敗しました。',
        alertPastePasswordFailed: 'パスワードの貼り付けに失敗しました。',
        alertReadFileError: 'ファイル読み込みエラー：{0}',
    },
    ko: {
        mainTitle: 'DarkEmoji',
        standardBtnText: '표준',
        maxBtnText: '최대',
        customBtnText: '사용자 정의',
        inputPlaceholderEncrypt: '텍스트 또는 모든 파일을 입력',
        inputPlaceholderDecrypt: 'Emoji를 입력',
        expandBtnText: '펼치기',
        collapseBtnText: '접기',
        pasteBtnText: '붙여넣기',
        copyBtnText: '복사',
        pastedBtnText: '붙여넣기 완료',
        copiedBtnText: '복사됨',
        clearBtnText: '지우기',
        clearedBtnText: '지워졌습니다',
        emptyBtnText: '비어 있음',
        selectOrDropText: '선택 또는 드롭',
        passwordPlaceholder: '비밀번호 (선택 사항)',
        showBtnText: '표시',
        hideBtnText: '숨기기',
        generateBtnText: '생성',
        generatedBtnText: '생성됨',
        outputPlaceholderEncrypt: 'Emoji 출력',
        outputPlaceholderDecrypt: '텍스트 또는 원본 파일 출력',
        downloadText: '다운로드',
        aboutLinkText: '소개',
        githubLinkText: 'GitHub',
        alertNoInput: '텍스트나 파일이 입력되지 않았습니다.',
        alertNoContentToDownload: '다운로드할 내용이 없습니다.',
        alertNeedEncrypt: '아직 암호화되지 않은 내용입니다. 먼저 ‘암호화’를 누르세요.',
        alertNeedDecrypt: '아직 복호화되지 않은 내용입니다. 먼저 ‘복호화’를 누르세요.',
        alertCopyTextFailed: '텍스트 복사에 실패했습니다.',
        alertBinaryUseDownload: '바이너리 파일입니다(복호화 결과는 원본 바이트입니다). ‘다운로드’로 저장하세요.',
        toastPasswordIgnored: '이 암호문에는 비밀번호가 설정되어 있지 않아 입력한 비밀번호가 무시되었습니다.',
        toastHugeFile: '파일이 매우 커서 처리에 오래 걸리거나 브라우저 메모리 제한으로 실패할 수 있습니다. 계속 처리 중…',
        alertPasteTextFailed: '텍스트 붙여넣기에 실패했습니다.',
        alertEncryptError: '암호화에 실패했습니다',
        alertEncryptSelfCheckFailed:
                        '자체 검사 실패: 생성된 암호문을 원본 데이터로 되돌릴 수 없어 암호화를 중단했습니다(출력 없음). 다른 옵션으로 다시 시도하거나 이 문제를 알려주세요.',
        alertDecryptError: '복호화에 실패했습니다',
        alertDecryptWrongPassword:
            '비밀번호가 틀렸거나 암호문이 손상되었습니다. 암호화할 때 사용한 비밀번호인지 확인하세요.',
        alertPasswordRequired: '이 암호문은 비밀번호로 암호화되었습니다. 비밀번호를 입력한 뒤 복호화하세요.',
        alertDecryptMissingPassword:
            '이 암호문은 비밀번호로 암호화된 것으로 보입니다. 암호화할 때 사용한 비밀번호를 입력하세요.',
        alertDecryptInvalidCipher:
            '암호문을 인식할 수 없습니다. 미리보기가 아닌 전체 암호화 결과를 붙여넣으세요.',
        alertUnexpectedError: '예기치 않은 오류가 발생했습니다',
        alertCopyFailed: '복사하지 못했습니다.',
        alertCopyTooLarge:
            '암호문이 너무 길어({0}자) 복사하면 페이지가 멈출 수 있습니다. ‘다운로드’로 파일로 저장한 뒤 그 파일을 복호화 영역으로 끌어다 놓으세요.',
        alertDownloadFailed: '다운로드에 실패했습니다.',
        alertFileTypeNotTxt: '복호화 모드에서는 .txt와 .gz 파일만 지원합니다. .txt 또는 .gz 파일을 다시 끌어다 놓으세요.',
        toastDecodeFileFailed: '파일 내용을 디코딩하지 못했습니다. 파일 형식이나 내용을 확인하세요.',
        toastParamsExtractError: '암호화 파라미터 추출 중 오류가 발생했습니다.',
        optionAlgorithmLabel: '암호화 알고리즘',
        optionKdfLabel: '키 유도',
        optionArgon2MemLabel: 'Argon2id 메모리 (MB, t=3)',
        optionIterationsLabel: '반복 횟수',
        optionBaseLabel: '출력 진법',
        optionEmojiVersionLabel: 'Emoji 버전',
        previewLabel: '미리보기 [{0}/{1}]',
        restoredLabel: '복원됨 [{0}]',
        ariaEncryptMode: '암호화',
        ariaDecryptMode: '복호화',
        progressResume: '계속',
        progressPause: '일시정지',
        progressStop: '중지',
        progressFinalizing: '파일 저장을 마무리하는 중…',
        predTitle: '예상 출력',
        predLineRaw: '직접 다운로드(.txt): 크기 약 {0} MB, 시간 약 {1}',
        predLineGz: '압축 다운로드(.gz): 크기 약 {0} MB, 시간 약 {1}',
        decPredTitle: '복호 예상',
        decPredLine: '복호 크기 ≤{0} MB(미압축) / 약 {1} MB(압축됨), 시간 약 {2}',
        decPredNeedsPassword: '이 암호문에는 올바른 비밀번호가 필요합니다',
        decPredCleaned: '입력에 섞인 {0}개의 외부 문자(보이지 않는 서식 문자 등)를 자동으로 제거했습니다',
        encPredDirty: '입력에 {0}개의 보이지 않는 서식 문자가 있습니다——그대로 암호화됩니다(제거하지 않음)',
        predArgonMemWarn: '이 설정은 약 {0} GB의 메모리가 필요하며, 메모리가 부족한 기기에서는 실패하거나 충돌할 수 있습니다',
        predPbkdf2SlowWarn: '반복 횟수가 매우 높아 암호화와 복호화에 시간이 오래 걸립니다',
        downloadOptRaw: '직접',
        downloadOptGzip: '압축',
        downloadOptGzipHint: '압축에 약 {0} 더 걸립니다',
        alertGzipUnsupported: '이 브라우저는 압축 다운로드를 지원하지 않습니다.',
        alertGzipTooLarge: '이 .gz는 압축 해제 후 크기가 비정상적으로 커서 처리를 거부했습니다(gzip 폭탄 가능성).',
        alertCopyPasswordFailed: '비밀번호 복사에 실패했습니다.',
        alertPastePasswordFailed: '비밀번호 붙여넣기에 실패했습니다.',
        alertReadFileError: '파일 읽기 오류: {0}',
    },
    ru: {
        mainTitle: 'DarkEmoji',
        standardBtnText: 'Стандарт',
        maxBtnText: 'Максимум',
        customBtnText: 'Свой',
        inputPlaceholderEncrypt: 'Введите текст или любой файл',
        inputPlaceholderDecrypt: 'Введите Emoji',
        expandBtnText: 'Развернуть',
        collapseBtnText: 'Свернуть',
        pasteBtnText: 'Вставить',
        copyBtnText: 'Копировать',
        pastedBtnText: 'Вставлено',
        copiedBtnText: 'Скопировано',
        clearBtnText: 'Очистить',
        clearedBtnText: 'Очищено',
        emptyBtnText: 'Пусто',
        selectOrDropText: 'Выберите или перетащите',
        passwordPlaceholder: 'Пароль (необязательно)',
        showBtnText: 'Показать',
        hideBtnText: 'Скрыть',
        generateBtnText: 'Сгенерировать',
        generatedBtnText: 'Сгенерировано',
        outputPlaceholderEncrypt: 'Emoji на выходе',
        outputPlaceholderDecrypt: 'Текст или исходный файл на выходе',
        downloadText: 'Скачать',
        aboutLinkText: 'О программе',
        githubLinkText: 'GitHub',
        alertNoInput: 'Текст или файлы не введены.',
        alertNoContentToDownload: 'Нет содержимого для скачивания.',
        alertNeedEncrypt: 'Это содержимое ещё не зашифровано. Сначала нажмите «Зашифровать».',
        alertNeedDecrypt: 'Это содержимое ещё не расшифровано. Сначала нажмите «Расшифровать».',
        alertCopyTextFailed: 'Не удалось скопировать текст.',
        alertBinaryUseDownload: 'Это двоичный файл: результатом расшифровки являются исходные байты. Сохраните его кнопкой «Скачать».',
        toastPasswordIgnored: 'В этом шифртексте пароль не задан, поэтому введённый пароль был проигнорирован.',
        toastHugeFile: 'Этот файл очень большой: обработка может занять много времени или завершиться ошибкой из-за ограничений памяти браузера. Обработка продолжается…',
        alertPasteTextFailed: 'Не удалось вставить текст.',
        alertEncryptError: 'Не удалось зашифровать',
        alertEncryptSelfCheckFailed:
                        'Самопроверка не пройдена: сгенерированный шифртекст не восстанавливается в исходные данные, шифрование прервано (результат не выдан). Попробуйте другие параметры или сообщите о проблеме.',
        alertDecryptError: 'Не удалось расшифровать',
        alertDecryptWrongPassword:
            'Неверный пароль или повреждённый шифртекст. Убедитесь, что пароль совпадает с использованным при шифровании.',
        alertPasswordRequired: 'Этот шифртекст зашифрован с паролем. Введите пароль и повторите расшифровку.',
        alertDecryptMissingPassword:
            'Похоже, этот шифртекст зашифрован паролем. Введите пароль, использованный при шифровании.',
        alertDecryptInvalidCipher:
            'Шифртекст не распознан. Вставьте полный результат шифрования, а не предпросмотр.',
        alertUnexpectedError: 'Неожиданная ошибка',
        alertCopyFailed: 'Не удалось скопировать.',
        alertCopyTooLarge:
            'Шифртекст слишком длинный ({0} символов), копирование может подвесить страницу. Скачайте его как файл и перетащите этот файл в область расшифровки.',
        alertDownloadFailed: 'Не удалось скачать файл.',
        alertFileTypeNotTxt:
            'В режиме расшифровки поддерживаются только файлы .txt и .gz. Перетащите файл .txt или .gz ещё раз.',
        toastDecodeFileFailed:
            'Не удалось декодировать содержимое файла. Проверьте формат и содержимое.',
        toastParamsExtractError: 'Произошла ошибка при извлечении параметров шифрования.',
        optionAlgorithmLabel: 'Алгоритм шифрования',
        optionKdfLabel: 'Деривация ключа',
        optionArgon2MemLabel: 'Память Argon2id (MB, t=3)',
        optionIterationsLabel: 'Число итераций',
        optionBaseLabel: 'Основание вывода',
        optionEmojiVersionLabel: 'Версия Emoji',
        previewLabel: 'Предпросмотр [{0}/{1}]',
        restoredLabel: 'Восстановлено [{0}]',
        ariaEncryptMode: 'Зашифровать',
        ariaDecryptMode: 'Расшифровать',
        progressResume: 'Продолжить',
        progressPause: 'Пауза',
        progressStop: 'Стоп',
        progressFinalizing: 'Завершение сохранения файла…',
        predTitle: 'Ожидаемый результат',
        predLineRaw: 'Прямая загрузка (.txt): ≈{0} МБ, время ≈{1}',
        predLineGz: 'Сжатая загрузка (.gz): ≈{0} МБ, время ≈{1}',
        decPredTitle: 'Ожидаемый результат расшифровки',
        decPredLine: 'Размер после расшифровки ≤{0} МБ (без сжатия) / ≈{1} МБ (в сжатом виде), время ≈{2}',
        decPredNeedsPassword: 'Для этого шифртекста нужен правильный пароль',
        decPredCleaned: 'Из входа автоматически удалены посторонние символы (невидимые форматирующие символы и т. п.): {0}',
        encPredDirty: 'Во входе есть невидимые форматирующие символы: {0} — они будут зашифрованы как есть (без очистки)',
        predArgonMemWarn: 'Для этого уровня требуется около {0} ГБ памяти; на устройствах с недостатком памяти возможен сбой или аварийное завершение',
        predPbkdf2SlowWarn: 'Число итераций очень велико; шифрование и расшифровка занимают много времени',
        downloadOptRaw: 'Прямая',
        downloadOptGzip: 'Сжатая',
        downloadOptGzipHint: 'Сжатие добавит около {0}',
        alertGzipUnsupported: 'Этот браузер не поддерживает сжатые загрузки.',
        alertGzipTooLarge: 'Этот .gz распаковывается в аномально большой объём — обработка отклонена (возможна gzip-бомба).',
        alertCopyPasswordFailed: 'Не удалось скопировать пароль.',
        alertPastePasswordFailed: 'Не удалось вставить пароль.',
        alertReadFileError: 'Ошибка чтения файла: {0}',
    }
};

// Helper function to get translation with fallback
function getTranslation(key, ...params) {
    let lang = currentLanguage;
    // 如果最后一个参数是「已存在的语言代码」，按语言代码处理（setLanguage 会这样调用）。
    // 以前只判断“是字符串且不含 {数字}”，结果把填充参数（文件名、错误信息等）误当成语言代码，
    // 导致文案回退成英文或直接显示键名。现在必须是真实存在的语言才会被当作语言代码。
    const lastParam = params.length > 0 ? params[params.length - 1] : undefined;
    if (typeof lastParam === 'string' && !/\{\d+\}/.test(lastParam) && translations[lastParam]) {
        lang = params.pop();
    }
    
    // 获取翻译文本
    let text = translations[lang]?.[key] || translations['en']?.[key] || key; // Fallback to English then the key itself
    
    // 替换参数占位符（如果有）
    if (params.length > 0 && text.includes('{')) {
        params.forEach((param, index) => {
            text = text.replace(new RegExp(`\\{${index}\\}`, 'g'), param);
        });
    }
    
    return text;
}

// Function to set the language.
// persist=false is used for the initial auto-detected language: it must NOT be
// stored, so later visits keep re-detecting and keep following the system
// language until the user manually picks one (which persists).
function setLanguage(lang, persist = true) {
    currentLanguage = lang;
    if (persist) localStorage.setItem('language', lang);

    if (!languageLink || !languageDropdown || !languageOptions) {
        console.error("Language elements not found for setting language.");
        return;
    }

    document.documentElement.lang = lang; // Update html lang attribute
    const selectedOption = languageDropdown.querySelector(`[data-lang="${lang}"]`);
    if (selectedOption) {
        // Button shows the language endonym; the dropdown keeps English labels.
        languageLink.textContent = selectedOption.dataset.native || selectedOption.textContent;
    }

    // Update active state for language buttons
    languageOptions.forEach(option => {
        option.classList.toggle('active', option.dataset.lang === lang);
    });

    // Update elements with data-translate-key attribute
    document.querySelectorAll('[data-translate-key]').forEach(element => {
        const key = element.dataset.translateKey;
        // Check if it's a placeholder
        if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
            // Handle specific placeholders directly
            if (key === 'inputPlaceholderEncrypt' || key === 'outputPlaceholderEncrypt' || key === 'passwordPlaceholder') {
                 element.placeholder = getTranslation(key, lang);
            }
            // Input/Output placeholders related to mode are handled in switchMode (in index.js)
        } else {
            // Update textContent for other elements
             // Ensure the element to update actually exists
             if (element) {
                 element.textContent = getTranslation(key, lang);
             }
        }
    });

    // 无文字图标按钮（🔒/🔓 模式按钮等）的可访问名称 / 读屏标签
    document.querySelectorAll('[data-translate-aria]').forEach(element => {
        element.setAttribute('aria-label', getTranslation(element.dataset.translateAria, lang));
    });

    // Restore the correct encryption/decryption mode placeholder AFTER updating general text
    if (window.switchMode && typeof window.switchMode === 'function') {
        const currentMode = window.isEncryptMode ? 'encrypt' : 'decrypt';
        window.switchMode(currentMode, false); // Call switchMode without saving state to update placeholders
    }

    // Output 框里的体积预测文案是运行时拼出来的（不在 data-translate-key 里），需要单独刷新
    if (typeof window.refreshPredictionText === 'function') {
        window.refreshPredictionText();
    }

}

// Function to toggle language dropdown
function toggleLanguageDropdown(e) {
    e.preventDefault(); // Prevent adding # to URL
    e.stopPropagation();
    if (languageDropdown) {
        languageDropdown.classList.toggle('show');
        // Close cipher menu if open (assuming cipherMenu is globally accessible or passed)
        if (window.cipherMenu && window.cipherMenu.classList.contains('show')) {
            window.cipherMenu.classList.remove('show');
        }
    }
}

// --- Initial Setup and Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
    // Ensure elements exist before proceeding
    if (!languageLink || !languageDropdown || !languageOptions) {
        console.error("Language UI elements not found on DOMContentLoaded.");
        return;
    }

    // Apply initial language. In auto mode (nothing stored) do not persist the
    // detected value, so the choice keeps following the system language.
    setLanguage(currentLanguage, !!localStorage.getItem('language'));

    // Translation is in place: release the i18n-boot gate so the page paints
    // directly in the final language (no English-then-translated flash).
    document.documentElement.classList.remove('i18n-boot');

    // Live-follow system language while in auto mode: browsers fire no event
    // when the language list changes, so re-check whenever the tab regains
    // visibility (there is no cost — the detection is a cheap loop).
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (localStorage.getItem('language')) return; // user chose manually
        const detected = detectSystemLanguage();
        if (detected !== currentLanguage) setLanguage(detected, false);
    });

    // Language Selector Logic
    languageLink.addEventListener('click', toggleLanguageDropdown);
    languageOptions.forEach(option => {
        option.addEventListener('click', () => {
            setLanguage(option.dataset.lang);
        });
    });
});

// Close language dropdown when clicking outside
document.addEventListener('click', (e) => {
    // Check if elements exist before accessing contains method
    if (languageDropdown && languageLink && !languageDropdown.contains(e.target) && !languageLink.contains(e.target)) {
        languageDropdown.classList.remove('show');
    }
});

// Expose the getTranslation function globally
window.getTranslation = getTranslation;
window.setLanguage = setLanguage;
window.toggleLanguageDropdown = toggleLanguageDropdown;
window.languageDropdown = languageDropdown; // Make dropdown accessible for closeDropdowns called from index.js 