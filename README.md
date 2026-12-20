# DarkEmoji

Turn text and files into a long string of emoji — right in your browser. Zero backend, zero upload: your content and your key never leave the page.

**Version: v1.0** · **Live site: <https://darkemoji.com>**

The full technical walkthrough lives on the in-site **About** page (6 languages).

## Features

- **Two ciphers, both authenticated (AEAD)**: AES-256-GCM (default) or ChaCha20-Poly1305. A tampered ciphertext or a wrong password fails loudly instead of silently returning garbage.
- **Key derivation you can choose**: PBKDF2 (500k – 100M iterations, default 1M) or Argon2id (64 – 2048 MB memory, default 64 MB) for strong GPU/offline-cracking resistance.
- **Text and files**: paste text or drop a file, get emoji back; drop the emoji string back to restore the original. The 30-byte header embeds every parameter, so ciphertexts decrypt regardless of which options were used.
- **Efficient emoji encoding**: choose an emoji Unicode version and output base; the tool auto-locks each version to its size-optimal base (roughly 3–4× the original size).
- **Fully client-side**: all crypto runs locally in Web Workers. Nothing is sent anywhere — the site works even as a static page on GitHub Pages.
- **Preview, estimates and compressed download**: as you type, the Output box shows a live ciphertext preview; with an uploaded file or on the three heaviest KDF tiers it shows an estimated size and time instead. Downloads can be plain `.txt` or a smaller `.gz`, and a `.gz` file can be dropped straight back for decryption.
- **Follows your device**: interface language and light/dark theme auto-follow system settings until you pick manually, and your picks are remembered.

## Data risks — read before use

- **Lost password = lost data.** The password is never stored and cannot be recovered from the ciphertext.
- **Copy the ciphertext verbatim.** It is a string of emoji; apps that "tidy" emoji (strip skin tones, rewrite sequences, convert to text) can corrupt it and break decryption.
- **No password ≠ confidential.** Without a password the key comes from public parameters, so anyone holding the emoji string can decrypt it — it only disguises content as emoji. Always set a password for sensitive content.

## Privacy

Encryption and decryption happen entirely in your browser. There is no account, no analytics, no server component, and no telemetry. The only site-owned storage is two preferences (language, theme) plus a small timing-calibration cache (measured throughput and KDF timings — no input, files, or passwords) in `localStorage`.

## Browser support

Any modern evergreen browser (Chrome / Edge / Firefox / Safari). Argon2id with 1024/2048 MB is best used on desktop-class machines; mobile OSes may reclaim that much memory mid-run. On the four heaviest KDF tiers (Argon2id 1024/2048 MB and PBKDF2 50M/100M) the page skips the live preview and background timing calibration and shows an estimated size and time with a memory or time warning; clicking Encrypt or Decrypt still runs the real job.

## License

Copyright © 2025–2026 planenalp. Released under the [MIT License](LICENSE); the site footer carries the same notice (© 2025–2026 planenalp · MIT License · v1.0), with the license name linking to this repository's LICENSE. Vendored third-party libraries keep their own licenses and attribution (@noble/ciphers: MIT; argon2-browser WASM bundle: MIT, based on the Apache-2.0/MIT dual-licensed PHC reference implementation).

---

<br>

# DarkEmoji（中文）

把文本 / 文件加密成一串 Emoji 的纯前端工具。零后端、零上传，密钥只在你自己的浏览器里。

**版本：v1.0** · **在线站点：<https://darkemoji.com>**

完整的技术原理与安全说明请见站内 **About** 页（支持 6 种语言）。

## 功能特性

- **两种认证加密（AEAD）算法**：AES-256-GCM（默认）或 ChaCha20-Poly1305。密文被篡改或密码错误时解密会明确失败，不会悄悄返回错误数据。
- **密钥派生可选**：PBKDF2（50 万 – 1 亿次迭代，默认 100 万）或 Argon2id（64 – 2048 MB 内存，默认 64 MB），后者能大幅提高 GPU / 离线爆破成本。
- **文本与文件皆可**：粘贴文本或拖入文件即可得到 Emoji 密文，把密文原样贴回即可还原。30 字节头部内嵌全部参数，解密时自动识别，与当前选项无关。
- **高效的 Emoji 编码**：可选 Emoji Unicode 版本与输出 Base，工具会自动锁定每个版本体积最优的 Base 组合（密文约为原文的 3–4 倍）。
- **完全本地计算**：全部加解密在浏览器内的 Web Worker 中完成，数据不经过任何服务器，静态托管（GitHub Pages）即可运行。
- **实时预览、估算与压缩下载**：输入文字时输出框实时显示密文预览；上传文件或选中三个最重的 KDF 档位时，改为显示估算的体积与耗时。下载可选纯文本 `.txt` 或更小的压缩版 `.gz`，`.gz` 文件可直接拖回解密。
- **跟随设备**：界面语言与明暗主题默认跟随系统设置，手动选择后会被记住，不再受系统变化影响。

## 数据风险须知

- **忘记密码 = 数据永久丢失**：密码不会被保存，也无法从密文反推，遗忘即不可恢复。
- **请原样复制 / 传输密文**：密文是一串 Emoji，若经过会改动 Emoji 的软件（去掉肤色、改写序列、转成文字等），可能损坏并导致无法解密。
- **不设密码 ≠ 保密**：无密码密文只是把内容"伪装成 Emoji"，任何人拿到都能解开；敏感内容务必设置密码。

## 隐私说明

加解密全程在你自己的浏览器内完成：没有账号、没有统计、没有服务端、没有数据上报。站点自身只使用 `localStorage` 保存两项偏好（语言、主题）以及一小份耗时校准缓存（实测速度与 KDF 耗时，不含任何输入内容、文件或密码）。

## 浏览器支持

各大现代浏览器（Chrome / Edge / Firefox / Safari）均可使用。Argon2id 选 1024/2048 MB 档位时建议在桌面设备使用，移动端系统可能在运行中回收该量级内存。在最重的四个 KDF 档位（Argon2id 1024/2048 MB 与 PBKDF2 50M/100M）下，页面不做实时预览与后台耗时校准，改为显示估算的体积/耗时并附内存或耗时提示；点击加密/解密时照常执行。

## 开源协议

版权所有 © 2025–2026 planenalp。本项目基于 [MIT 协议](LICENSE) 发布；页面页脚也标注同一行（© 2025–2026 planenalp · MIT License · v1.0，其中协议名链接到本仓库 LICENSE）。内置第三方库保留各自协议与署名（@noble/ciphers：MIT；argon2-browser WASM 打包：MIT，底层为 Apache-2.0/MIT 双协议的 PHC 官方参考实现）。
