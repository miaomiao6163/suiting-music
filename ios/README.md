# 随听音乐 iOS 版（V1.0.9）

iOS 版与安卓 / 网页版共用同一套前端（`ios/www/`，来自 `web_v3/`），外面套 Capacitor 原生壳：

- 支持「设置 → 检查新版本」：请求 GitHub 仓库最新 Release，有更新时弹出更新说明，点「立即更新」用系统浏览器打开最新版本发布页。
- 下载音乐走 IndexedDB（离线保存音频 + 歌词），播放页只显示一张封面并显示歌词；剪贴板 / 分享走 iOS 系统能力。
- 已配置 `UIBackgroundModes: audio` 与 AVAudioSession playback（锁屏 / 后台继续播放）、ATS 放开（http 音频源可播）。

## 方式一：不装 App，直接用 iOS 网页版（推荐普通用户，现在就能用）

用 iPhone 的 Safari 打开网页版链接 → 分享 → 「添加到主屏幕」，就会以独立 App 图标全屏运行（PWA），全部功能与安卓版一致，并且永远是最新版本。

## 方式二：自己构建 IPA（需要 Mac + Xcode 16）

```bash
cd ios
npm install
npx cap sync ios
cd ios/App
pod install
open App.xcworkspace   # 在 Xcode 里选自己的苹果开发者账号签名后 Archive
```

## 方式三：GitHub Actions 云端打包未签名 IPA

仓库 Actions 页面运行 `Build iOS (unsigned IPA)` 工作流（`workflow_dispatch`），完成后在 Artifacts 下载 `SuiTing-Music-iOS-unsigned-ipa`。
未签名 IPA 需要用 sideloadly / AltStore 等工具配合自己的 Apple ID 自签安装。
