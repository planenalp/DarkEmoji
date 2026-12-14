// Language DOM Elements
const languageLink = document.getElementById('languageLink');
const languageDropdown = document.getElementById('languageDropdown');
const languageOptions = languageDropdown?.querySelectorAll('.language-option'); // Add null check for safety

// Language State
let currentLanguage = localStorage.getItem('language') || 'en'; // Default to English

// Translations
const translations = {
    en: {
        mainTitle: 'DarkEmoji',
        defaultBtnText: 'Default',
        customBtnText: 'Custom',
        inputPlaceholderEncrypt: 'Input',
        inputPlaceholderDecrypt: 'Encrypted Input',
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
        outputPlaceholderEncrypt: 'Output',
        outputPlaceholderDecrypt: 'Decrypted Output',
        downloadText: 'Download',
        aboutLinkText: 'About',
        githubLinkText: 'GitHub',
        alertNoInput: 'No text or files were entered.',
        alertNoContentToDownload: 'No content to download.',
        alertCopyTextFailed: 'Failed to copy text.',
        alertBinaryUseDownload: 'This is a binary file: it was decrypted to raw bytes. Use Download to save it.',
        toastPasswordIgnored: 'This ciphertext has no password set, so the password you entered was ignored.',
        toastPasswordSaferDefaults: 'Password set: switched to Custom with stronger defaults (Iterations 1M). You can still change any option.',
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
        alertEncodeError: 'Encoding failed.',
        alertJSONError: 'Failed to process JSON data.',
        alertBase64ToBinaryFailed: 'Failed to convert Base64 to binary data.',
        alertDownloadFailed: 'Download failed.',
        alertLargeFileProcessError: 'Failed to process the oversized file reference.',
        alertFileTypeNotTxt:
            'In decryption mode only .txt files are supported. Please drop a .txt file and try again.',
        toastDecodeFileFailed: 'Failed to decode the file content. Please check the file format or contents.',
        toastParamsExtractError: 'An error occurred while extracting encryption parameters.',
        optionAlgorithmLabel: 'Encryption Algorithm',
        optionIterationsLabel: 'Iteration Count',
        optionBaseLabel: 'Output Base',
        optionDummyLabel: 'Dummy Emoji',
        optionEmojiVersionLabel: 'Emoji Version',
        previewLabel: 'Preview [{0}/{1}]',
        restoredLabel: 'Restored [{0}]',
        ariaEncryptMode: 'Encrypt',
        ariaDecryptMode: 'Decrypt',
        progressResume: 'Resume',
        progressPause: 'Pause',
        progressStop: 'Stop',
        outputSizePrediction: 'Estimated output: ≈{0} MB of emoji text  ({1} · Dummy {2}%)',
        alertCopyPasswordFailed: 'Failed to copy password.',
        alertPastePasswordFailed: 'Failed to paste password.',
        pastePermissionHint: 'The browser blocked direct clipboard access. Just press Ctrl/⌘+V anywhere on the page (on touch screens: long-press > Paste).',
        pastePermissionHintWeb: 'Clipboard reading is blocked. Allow "Clipboard" in the site settings (next to the address bar), or just press Ctrl/⌘+V anywhere on the page (on touch screens: long-press > Paste).',
        pasteCaptured: 'Pasted into the input box.',
        alertVeryLargeFile: 'File is too large ({0}MB). For stability, an encrypted link will be created instead of processing the content directly.',
        alertLargeFileDecrypt: 'This appears to be a large file reference. It cannot be processed directly in the browser. Please use a dedicated tool or try again with a smaller file size.',
        alertReadFileError: 'Error reading file: {0}',
    },
    'zh-Hans': {
        mainTitle: '暗表情',
        defaultBtnText: '默认',
        customBtnText: '自定义',
        inputPlaceholderEncrypt: '输入',
        inputPlaceholderDecrypt: '加密输入',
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
        outputPlaceholderEncrypt: '输出',
        outputPlaceholderDecrypt: '解密输出',
        downloadText: '下载',
        aboutLinkText: '关于',
        githubLinkText: 'GitHub',
        alertNoInput: '未输入任何文本或文件。',
        alertNoContentToDownload: '没有可下载的内容。',
        alertCopyTextFailed: '复制文本失败。',
        alertBinaryUseDownload: '这是二进制文件，已还原为原始字节，请用「下载」保存。',
        toastPasswordIgnored: '这条密文没有设置密码，你输入的密码已被忽略。',
        toastPasswordSaferDefaults: '已设置密码：自动切换到 Custom 并提升默认强度（迭代 1M）；你仍可自由修改任何选项。',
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
        alertEncodeError: '编码失败。',
        alertJSONError: '处理 JSON 数据时出错。',
        alertBase64ToBinaryFailed: 'Base64 转换为二进制失败。',
        alertDownloadFailed: '下载失败。',
        alertLargeFileProcessError: '处理超大文件引用时出错。',
        alertFileTypeNotTxt: '解密模式仅支持 .txt 文件，请重新拖入 .txt 文件。',
        toastDecodeFileFailed: '解码文件内容失败，请检查文件格式或内容。',
        toastParamsExtractError: '提取加密参数时发生错误。',
        optionAlgorithmLabel: '加密算法',
        optionIterationsLabel: '迭代次数',
        optionBaseLabel: '输出进制',
        optionDummyLabel: '干扰表情',
        optionEmojiVersionLabel: 'Emoji 版本',
        previewLabel: '预览 [{0}/{1}]',
        restoredLabel: '已还原 [{0}]',
        ariaEncryptMode: '加密',
        ariaDecryptMode: '解密',
        progressResume: '继续',
        progressPause: '暂停',
        progressStop: '停止',
        outputSizePrediction: '预计输出：约 {0} MB emoji 密文（{1} · 干扰 {2}%）',
        alertCopyPasswordFailed: '复制密码失败。',
        alertPastePasswordFailed: '粘贴密码失败。',
        pastePermissionHint: '浏览器阻止了直接读取剪贴板。直接在页面任意位置按 Ctrl/⌘+V 即可（手机上长按→粘贴）。',
        pastePermissionHintWeb: '浏览器已屏蔽剪贴板读取。可在地址栏旁的站点设置里允许「剪贴板」，或直接在页面任意位置按 Ctrl/⌘+V（手机上长按→粘贴）。',
        pasteCaptured: '已粘贴到输入框。',
        alertVeryLargeFile: '文件太大（{0}MB）。为确保稳定性，将创建一个加密链接而不是直接处理内容。',
        alertLargeFileDecrypt: '检测到这是一个超大文件引用，无法在浏览器中直接处理。请使用专用工具或减小文件大小后再尝试。',
        alertReadFileError: '读取文件错误：{0}',
    },
    'zh-Hant': {
        mainTitle: '暗表情',
        defaultBtnText: '預設',
        customBtnText: '自訂',
        inputPlaceholderEncrypt: '輸入',
        inputPlaceholderDecrypt: '加密輸入',
        expandBtnText: '展開',
        collapseBtnText: '折疊',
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
        outputPlaceholderEncrypt: '輸出',
        outputPlaceholderDecrypt: '解密輸出',
        downloadText: '下載',
        aboutLinkText: '關於',
        githubLinkText: 'GitHub',
        alertNoInput: '未輸入任何文字或檔案。',
        alertNoContentToDownload: '沒有可下載的內容。',
        alertCopyTextFailed: '複製文字失敗。',
        alertBinaryUseDownload: '這是二進位檔案，已還原為原始位元組，請用「下載」儲存。',
        toastPasswordIgnored: '這條密文沒有設定密碼，你輸入的密碼已被忽略。',
        toastPasswordSaferDefaults: '已設定密碼：自動切換到 Custom 並提升預設強度（迭代 1M）；你仍可自由修改任何選項。',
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
        alertEncodeError: '編碼失敗。',
        alertJSONError: '處理 JSON 資料時發生錯誤。',
        alertBase64ToBinaryFailed: 'Base64 轉換為二進位失敗。',
        alertDownloadFailed: '下載失敗。',
        alertLargeFileProcessError: '處理超大檔案參照時發生錯誤。',
        alertFileTypeNotTxt: '解密模式僅支援 .txt 檔案，請重新拖入 .txt 檔案。',
        toastDecodeFileFailed: '解碼檔案內容失敗，請檢查檔案格式或內容。',
        toastParamsExtractError: '擷取加密參數時發生錯誤。',
        optionAlgorithmLabel: '加密演算法',
        optionIterationsLabel: '迭代次數',
        optionBaseLabel: '輸出進位',
        optionDummyLabel: '干擾表情',
        optionEmojiVersionLabel: 'Emoji 版本',
        previewLabel: '預覽 [{0}/{1}]',
        restoredLabel: '已還原 [{0}]',
        ariaEncryptMode: '加密',
        ariaDecryptMode: '解密',
        progressResume: '繼續',
        progressPause: '暫停',
        progressStop: '停止',
        outputSizePrediction: '預計輸出：約 {0} MB emoji 密文（{1} · 干擾 {2}%）',
        alertCopyPasswordFailed: '複製密碼失敗。',
        alertPastePasswordFailed: '貼上密碼失敗。',
        pastePermissionHint: '瀏覽器阻止了直接讀取剪貼簿。直接在頁面任意位置按 Ctrl/⌘+V 即可（手機上長按→貼上）。',
        pastePermissionHintWeb: '瀏覽器已封鎖剪貼簿讀取。可在網址列旁的網站設定裡允許「剪貼簿」，或直接在頁面任意位置按 Ctrl/⌘+V（手機上長按→貼上）。',
        pasteCaptured: '已貼到輸入框。',
        alertVeryLargeFile: '檔案太大（{0}MB）。為確保穩定性，將建立一個加密連結而不是直接處理內容。',
        alertLargeFileDecrypt: '偵測到這是一個超大檔案引用，無法在瀏覽器中直接處理。請使用專用工具或減小檔案大小後再嘗試。',
        alertReadFileError: '讀取檔案錯誤：{0}',
    },
    ja: {
        mainTitle: 'ダーク絵文字',
        defaultBtnText: 'デフォルト',
        customBtnText: 'カスタム',
        inputPlaceholderEncrypt: '入力',
        inputPlaceholderDecrypt: '暗号化された入力',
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
        outputPlaceholderEncrypt: '出力',
        outputPlaceholderDecrypt: '復号された出力',
        downloadText: 'ダウンロード',
        aboutLinkText: '情報',
        githubLinkText: 'GitHub',
        alertNoInput: 'テキストまたはファイルが入力されていません。',
        alertNoContentToDownload: 'ダウンロードする内容がありません。',
        alertCopyTextFailed: 'テキストのコピーに失敗しました。',
        alertBinaryUseDownload: 'バイナリファイルです（復号結果は生のバイト列）。「ダウンロード」で保存してください。',
        toastPasswordIgnored: 'この暗号文はパスワード未設定のため、入力したパスワードは無視されました。',
        toastPasswordSaferDefaults: 'パスワードを設定しました：Custom に切り替え、既定の強度を上げました（反復 1M）。各項目は自由に変更できます。',
        alertPasteTextFailed: 'テキストの貼り付けに失敗しました。',
        alertEncryptError: '暗号化に失敗しました',
        alertEncryptSelfCheckFailed:
                        '自己チェックに失敗しました：生成した暗号文を元データに戻せないため、暗号化を中止しました（出力なし）。別の設定で再試行するか、この問題を報告してください。',
        alertDecryptError: '復号化に失敗しました',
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
        alertEncodeError: 'エンコードに失敗しました。',
        alertJSONError: 'JSON データの処理に失敗しました。',
        alertBase64ToBinaryFailed: 'Base64 からバイナリへの変換に失敗しました。',
        alertDownloadFailed: 'ダウンロードに失敗しました。',
        alertLargeFileProcessError: '巨大ファイル参照の処理中にエラーが発生しました。',
        alertFileTypeNotTxt:
            '復号モードでは .txt ファイルのみ対応しています。.txt ファイルをドロップし直してください。',
        toastDecodeFileFailed: 'ファイル内容のデコードに失敗しました。ファイル形式や内容を確認してください。',
        toastParamsExtractError: '暗号化パラメータの抽出中にエラーが発生しました。',
        optionAlgorithmLabel: '暗号化アルゴリズム',
        optionIterationsLabel: 'イテレーション回数',
        optionBaseLabel: '出力基数',
        optionDummyLabel: 'ダミー絵文字',
        optionEmojiVersionLabel: '絵文字バージョン',
        previewLabel: 'プレビュー [{0}/{1}]',
        restoredLabel: '復元済み [{0}]',
        ariaEncryptMode: '暗号化',
        ariaDecryptMode: '復号化',
        progressResume: '再開',
        progressPause: '一時停止',
        progressStop: '停止',
        outputSizePrediction: '出力予測：約 {0} MB の絵文字暗号文（{1} / ダミー {2}%）',
        alertCopyPasswordFailed: 'パスワードのコピーに失敗しました。',
        alertPastePasswordFailed: 'パスワードの貼り付けに失敗しました。',
        pastePermissionHint: 'ブラウザがクリップボードの読み取りをブロックしました。ページ上で Ctrl/⌘+V を押してください（タッチ端末では長押し→貼り付け）。',
        pastePermissionHintWeb: 'クリップボードの読み取りがブロックされています。アドレスバー横のサイト設定で「クリップボード」を許可するか、ページ上で Ctrl/⌘+V（タッチ端末では長押し→貼り付け）を押してください。',
        pasteCaptured: '入力欄に貼り付けました。',
        alertVeryLargeFile: 'ファイルが大きすぎます（{0}MB）。安定性を確保するため、コンテンツを直接処理せず、暗号化されたリンクを作成します。',
        alertLargeFileDecrypt: 'これは大きなファイル参照のようです。ブラウザで直接処理することはできません。専用ツールを使用するか、ファイルサイズを小さくしてから再試行してください。',
        alertReadFileError: 'ファイル読み込みエラー：{0}',
    },
    ko: {
        mainTitle: '다크이모지',
        defaultBtnText: '기본값',
        customBtnText: '사용자 정의',
        inputPlaceholderEncrypt: '입력',
        inputPlaceholderDecrypt: '암호화된 입력',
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
        outputPlaceholderEncrypt: '출력',
        outputPlaceholderDecrypt: '복호화된 출력',
        downloadText: '다운로드',
        aboutLinkText: '정보',
        githubLinkText: 'GitHub',
        alertNoInput: '텍스트나 파일이 입력되지 않았습니다.',
        alertNoContentToDownload: '다운로드할 내용이 없습니다.',
        alertCopyTextFailed: '텍스트 복사에 실패했습니다.',
        alertBinaryUseDownload: '바이너리 파일입니다(복호화 결과는 원본 바이트). 「다운로드」로 저장하세요.',
        toastPasswordIgnored: '이 암호문에는 비밀번호가 설정되어 있지 않아 입력한 비밀번호가 무시되었습니다.',
        toastPasswordSaferDefaults: '비밀번호가 설정되어 Custom으로 전환하고 기본 강도를 높였습니다(반복 1M). 각 옵션은 자유롭게 변경할 수 있습니다.',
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
            '암호문이 너무 길어({0}자) 복사하면 페이지가 멈출 수 있습니다. "다운로드"로 파일로 저장한 뒤 그 파일을 복호화 영역으로 끌어다 놓으세요.',
        alertEncodeError: '인코딩에 실패했습니다.',
        alertJSONError: 'JSON 데이터 처리 중 오류가 발생했습니다.',
        alertBase64ToBinaryFailed: 'Base64를 바이너리로 변환하지 못했습니다.',
        alertDownloadFailed: '다운로드에 실패했습니다.',
        alertLargeFileProcessError: '대용량 파일 참조를 처리하는 중 오류가 발생했습니다.',
        alertFileTypeNotTxt: '복호화 모드에서는 .txt 파일만 지원합니다. .txt 파일을 다시 끌어다 놓으세요.',
        toastDecodeFileFailed: '파일 내용을 디코딩하지 못했습니다. 파일 형식이나 내용을 확인하세요.',
        toastParamsExtractError: '암호화 파라미터 추출 중 오류가 발생했습니다.',
        optionAlgorithmLabel: '암호화 알고리즘',
        optionIterationsLabel: '반복 횟수',
        optionBaseLabel: '출력 진법',
        optionDummyLabel: '더미 이모지',
        optionEmojiVersionLabel: '이모지 버전',
        previewLabel: '미리보기 [{0}/{1}]',
        restoredLabel: '복원됨 [{0}]',
        ariaEncryptMode: '암호화',
        ariaDecryptMode: '복호화',
        progressResume: '계속',
        progressPause: '일시정지',
        progressStop: '중지',
        outputSizePrediction: '예상 출력: 약 {0} MB 이모지 암호문 ({1} / 더미 {2}%)',
        alertCopyPasswordFailed: '비밀번호 복사에 실패했습니다.',
        alertPastePasswordFailed: '비밀번호 붙여넣기에 실패했습니다.',
        pastePermissionHint: '브라우저가 클립보드 읽기를 차단했습니다. 페이지에서 Ctrl/⌘+V 를 누르세요 (터치 기기에서는 길게 눌러 붙여넣기).',
        pastePermissionHintWeb: '클립보드 읽기가 차단되었습니다. 주소 표시줄 옆 사이트 설정에서 「클립보드」를 허용하거나, 페이지에서 Ctrl/⌘+V (터치 기기에서는 길게 눌러 붙여넣기)를 누르세요.',
        pasteCaptured: '입력란에 붙여넣었습니다.',
        alertVeryLargeFile: '파일이 너무 큽니다({0}MB). 안정성을 위해 콘텐츠를 직접 처리하는 대신 암호화된 링크가 생성됩니다.',
        alertLargeFileDecrypt: '이것은 대용량 파일 참조인 것 같습니다. 브라우저에서 직접 처리할 수 없습니다. 전용 도구를 사용하거나 파일 크기를 줄인 후 다시 시도하세요.',
        alertReadFileError: '파일 읽기 오류: {0}',
    },
    ru: {
        mainTitle: 'Тёмные эмодзи',
        defaultBtnText: 'По умолчанию',
        customBtnText: 'Пользовательский',
        inputPlaceholderEncrypt: 'Ввод',
        inputPlaceholderDecrypt: 'Зашифрованный ввод',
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
        outputPlaceholderEncrypt: 'Вывод',
        outputPlaceholderDecrypt: 'Расшифрованный вывод',
        downloadText: 'Скачать',
        aboutLinkText: 'О программе',
        githubLinkText: 'GitHub',
        alertNoInput: 'Текст или файлы не были введены.',
        alertNoContentToDownload: 'Нет содержимого для скачивания.',
        alertCopyTextFailed: 'Не удалось скопировать текст.',
        alertBinaryUseDownload: 'Это двоичный файл: результатом расшифровки являются исходные байты. Сохраните его кнопкой «Скачать».',
        toastPasswordIgnored: 'В этом шифртексте пароль не задан, поэтому введённый пароль был проигнорирован.',
        toastPasswordSaferDefaults: 'Пароль задан: включён режим Custom с повышенной стойкостью (итераций 1M). Любой параметр можно изменить вручную.',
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
        alertEncodeError: 'Не удалось выполнить кодирование.',
        alertJSONError: 'Не удалось обработать данные JSON.',
        alertBase64ToBinaryFailed: 'Не удалось преобразовать Base64 в двоичные данные.',
        alertDownloadFailed: 'Не удалось скачать файл.',
        alertLargeFileProcessError: 'Ошибка при обработке ссылки на слишком большой файл.',
        alertFileTypeNotTxt:
            'В режиме расшифровки поддерживаются только файлы .txt. Перетащите файл .txt ещё раз.',
        toastDecodeFileFailed:
            'Не удалось декодировать содержимое файла. Проверьте формат и содержимое.',
        toastParamsExtractError: 'Произошла ошибка при извлечении параметров шифрования.',
        optionAlgorithmLabel: 'Алгоритм шифрования',
        optionIterationsLabel: 'Число итераций',
        optionBaseLabel: 'Основание вывода',
        optionDummyLabel: 'Пустые эмодзи',
        optionEmojiVersionLabel: 'Версия эмодзи',
        previewLabel: 'Предпросмотр [{0}/{1}]',
        restoredLabel: 'Восстановлено [{0}]',
        ariaEncryptMode: 'Зашифровать',
        ariaDecryptMode: 'Расшифровать',
        progressResume: 'Продолжить',
        progressPause: 'Пауза',
        progressStop: 'Стоп',
        outputSizePrediction: 'Ожидаемый размер: ≈{0} MB текста из эмодзи ({1} / пустышки {2}%)',
        alertCopyPasswordFailed: 'Не удалось скопировать пароль.',
        alertPastePasswordFailed: 'Не удалось вставить пароль.',
        pastePermissionHint: 'Браузер заблокировал доступ к буферу обмена. Нажмите Ctrl/⌘+V в любом месте страницы (на сенсорных экранах — долгое нажатие → Вставить).',
        pastePermissionHintWeb: 'Чтение буфера обмена заблокировано. Разрешите «Буфер обмена» в настройках сайта рядом с адресной строкой или нажмите Ctrl/⌘+V в любом месте страницы (на сенсорных экранах — долгое нажатие → Вставить).',
        pasteCaptured: 'Вставлено в поле ввода.',
        alertVeryLargeFile: 'Файл слишком большой ({0}МБ). Для обеспечения стабильности будет создана зашифрованная ссылка вместо прямой обработки содержимого.',
        alertLargeFileDecrypt: 'Похоже, это ссылка на большой файл. Его нельзя обработать напрямую в браузере. Пожалуйста, используйте специальный инструмент или попробуйте снова с файлом меньшего размера.',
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

// Function to set the language
function setLanguage(lang) {
    currentLanguage = lang;
    localStorage.setItem('language', lang);

    if (!languageLink || !languageDropdown || !languageOptions) {
        console.error("Language elements not found for setting language.");
        return;
    }

    document.documentElement.lang = lang; // Update html lang attribute
    const selectedOption = languageDropdown.querySelector(`[data-lang="${lang}"]`);
    if (selectedOption) {
        languageLink.textContent = selectedOption.textContent;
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

    // Equalize button widths after text updates
    if (window.equalizeRowButtonWidths && typeof window.equalizeRowButtonWidths === 'function') {
        window.equalizeRowButtonWidths('#optionAlgorithm');
        window.equalizeRowButtonWidths('#optionIterations');
        window.equalizeRowButtonWidths('#optionBase');
        window.equalizeRowButtonWidths('#optionEmojiVersion');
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

// Helper function to close dropdowns (now defined globally in index.js or here)
// We define it here to keep language logic together, assuming cipherMenu is global
function closeDropdowns() {
    if (window.cipherMenu) window.cipherMenu.classList.remove('show');
    if (languageDropdown) languageDropdown.classList.remove('show');
}


// --- Initial Setup and Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
    // Ensure elements exist before proceeding
    if (!languageLink || !languageDropdown || !languageOptions) {
        console.error("Language UI elements not found on DOMContentLoaded.");
        return;
    }

    // Apply initial language setting
    setLanguage(currentLanguage);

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
window.currentLanguage = currentLanguage; // index.js might need this for alerts if not passed
window.setLanguage = setLanguage;
window.toggleLanguageDropdown = toggleLanguageDropdown;
window.closeDropdowns = closeDropdowns; // Make closeDropdowns available globally
window.languageDropdown = languageDropdown; // Make dropdown accessible for closeDropdowns called from index.js 