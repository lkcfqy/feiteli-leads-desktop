# FEITELI Lead Desk（独立桌面获客系统）

这是与 `feitelifitness.com`、网站后台和 Cloudflare 完全分离的桌面软件。同一套代码支持 Windows 与 macOS：

- Windows：安装版 `.exe` 和免安装版 `.exe`
- macOS：通用版 `.dmg` / `.zip`，兼容 Apple Silicon 与 Intel Mac
- 客户、草稿、评分和跟进记录：本地 SQLite 数据库
- 默认免费浏览器搜索：不需要 API 密钥或付费搜索服务
- 可选 Brave Search API：Windows 系统加密 / macOS Keychain 加密
- 软件不自动群发邮件；所有开发信由用户本人审核和发送

## 已实现功能

1. 按国家、客户类型和产品方向生成三组精准搜索词，并在 Google、Bing 或 DuckDuckGo 中打开。
2. 批量粘贴人工确认的企业官网，自动访问公开页面并提取业务邮箱、电话、WhatsApp 和 LinkedIn。
3. 按域名去重，执行退订名单拦截，并按 FEITELI 的商业自由重量定位评分。
4. 生成英文开发信草稿，支持人工修改、批准、复制到 Gmail 和记录发送结果。
5. 导出 CSV；备份或恢复完整本地客户库。
6. Windows 与 Mac 使用同一种 `.feiteli-backup` 文件迁移数据；API 密钥需在新电脑重新输入。

## Windows 直接使用

在 `release` 文件夹中：

- `FEITELI-Lead-Desk-Setup-1.1.0-x64.exe`：安装版，会创建桌面和开始菜单快捷方式。
- `FEITELI-Lead-Desk-Portable-1.1.0-x64.exe`：免安装版，双击即可运行。

当前本地构建未使用商业代码签名证书。若要把软件公开分发给其他 Windows 用户，应先购买代码签名证书并重新打包，避免系统显示“未知发布者”。

首次打开即可进入“一键找客户”使用默认免费模式，不需要配置密钥。选择市场、客户类型和产品后，点击“生成并打开 3 组搜索”，从结果中确认真正的企业官网，再把网址粘贴回软件自动调研。

如果希望使用全自动搜索，可以在“软件设置”中选配 [Brave Search API](https://brave.com/search/api/) 密钥。网站地址仅作为开发信签名文字，不会连接网站后台。

## 在 MacBook 构建通用版

最终 macOS 安装包应在 MacBook 上构建。把整个项目文件夹复制到 Mac，安装 Node.js 24 后，在终端进入项目目录运行：

```bash
npm install
npm run dist:mac
```

产物位于 `release/`。如果要分发给其他 Mac 用户且不希望出现“未知开发者”提示，还需要 Apple Developer 的代码签名和公证；仅自己使用时可先构建未公证版本。

## 开发与验证

```bash
npm install
npm test
npm run build
npm run dev
```

Windows 打包：

```bash
npm run dist:win
```

## 数据位置

- Windows：`%APPDATA%\FEITELI Lead Desk\local-data\`
- macOS：`~/Library/Application Support/FEITELI Lead Desk/local-data/`

搜索和官网调研需要互联网连接；客户数据库和软件设置默认只保存在当前电脑。免费模式不会自动抓取搜索结果页，而是由用户确认公司官网后再调研。系统只收集公开企业联系方式，无法保证每个官网都公开邮箱或电话。
