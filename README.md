# Groove Archive · FP 成绩管理

![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)
![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)
![Songs: 132](https://img.shields.io/badge/Songs-132-19cbea.svg)
![Charts: 1056](https://img.shields.io/badge/Charts-1056-19cbea.svg)

Groove Archive 是《Groove Coaster: Future Performers》（Nintendo Switch）的成绩管理工具：上传结算截图或 Excel，自动记录成绩、计算 B30 与 Groove Rating，并按时间记录进步。

Groove Archive is a score manager for Groove Coaster: Future Performers on Nintendo Switch. Upload result screenshots or an Excel sheet to record scores, calculate your B30 and Groove Rating, and track progress over time.

## 在线使用

有两个部署，功能不一样：

| 部署 | 地址 | 说明 |
| --- | --- | --- |
| GitHub Pages | https://himemiyatori.github.io/gcfp-b30/ | 纯本地版：成绩只存在当前浏览器，不绑定账号、不读相册 |
| sakuya39.me | https://sakuya39.me/ | 完整版：多了 Nintendo 账号绑定、自动从 Switch 相册拉取截图识别录入；账号系统（跨设备同步）正在开发中 |

## 功能

- **截图识别录入**：16:9 结算页、选曲页截图批量上传，浏览器内 OCR（PaddleOCR）识别后直接入库，每批最多 60 张，每张不超过 20 MiB
- **B30 与 Rating**：BASIC / ADVANCED 各取前 30 张谱面，自动计算 Groove Rating 和 Floor
- **历史与趋势**：每条成绩保留历史，Rating 按日 / 月 / 年展示趋势
- **Excel 导入导出**：在设置页下载模板，填分后批量导入；成绩可导出备份
- **曲库查询**：按曲名、歌手、别名搜索，按模式、难度和分类筛选
- **多语言**：简体中文、繁體中文、日本語、English，首次访问按浏览器语言自动匹配
- **Nintendo 相册同步（仅 sakuya39.me）**：绑定 Nintendo 账号后，从 Switch 相册自动拉取截图识别录入
- **账号系统（仅 sakuya39.me，开发中）**：跨设备同步成绩，尚未开放
- **本地存储（GitHub Pages 版）**：成绩保存在当前浏览器（IndexedDB），无需注册账号；清除站点数据会删除成绩

## 快速开始

直接使用在线版即可，无需安装。想只用本地版就打开 GitHub Pages，想自动拉相册就打开 sakuya39.me。

使用方法：

1. 在首页上传结算截图，或下载 Excel 模板填好分数后导入
2. 在成绩管理页查看、编辑成绩
3. 在 B30 页查看前 30 强和 Rating

## 曲库

曲库位于 `src/data/songs.json`，共 132 首歌、1056 张谱面，覆盖到 Ver.1.0.15（2026-11-05 免费更新），物量数据已全部补齐。Song ID 分配后不变，Chart ID 为 `{songId}-{mode}-{difficulty}`。

曲库变更须递增 `src/data/metadata.json` 中的 `songLibraryVersion`，Rating 规则变更须递增 `ratingRuleVersion`。曲库维护方法见 [使用与开发手册](docs/usage.md)。

## 本地开发

使用 Node.js 24.21.0，启用 Corepack 后：

```sh
corepack enable
yarn install
yarn dev
```

`yarn dev` 先构建服务端版本，再启动本地 Worker，默认地址 http://127.0.0.1:8787。需要纯前端 Vite 开发服务时运行 `yarn dev:local`，默认地址 http://127.0.0.1:5173；已有服务端构建时可用 `yarn dev:server` 启动 Worker。

验证命令：

```sh
yarn test
yarn build
```

技术栈：Vue 3 + TypeScript + Vite，Dexie（IndexedDB）、Pinia、UnoCSS；服务端为 Cloudflare Workers，账号系统（跨设备同步）正在开发中，使用 Workers + D1。Nintendo 相册绑定配置见 [使用与开发手册](docs/usage.md)。

## 文档

- [使用与开发手册](docs/usage.md)：运行、功能细节、曲库维护、验证、Excel、历史趋势、Nintendo 相册配置
- [一期设计与验收归档](docs/FP_B30_一期设计文档.md)
- [二期设计文档](docs/FP_B30_二期设计文档.md)
- [三期设计文档](docs/FP_B30_三期设计文档.md)

## 隐私

- GitHub Pages 版：成绩和偏好保存在本地浏览器，不上传到服务器
- 截图只在当前页面会话内处理，缩略图和最近一次识别结果保存在本机
- sakuya39.me 的 Nintendo 相册功能只在绑定后访问相册；未绑定时不发相关请求。绑定页有第三方处理说明和源码链接，见 [worker/NOTICE.md](worker/NOTICE.md)

## License

GPL-3.0，见 [LICENSE](LICENSE)。
