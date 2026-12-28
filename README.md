# Groove Archive · GCFP 成绩管理

![Songs: 143](https://img.shields.io/badge/Songs-143-19cbea.svg)
![Charts: 1144](https://img.shields.io/badge/Charts-1144-19cbea.svg)

Groove Archive 用来管理 Nintendo Switch 游戏《Groove Coaster: Future Performers》（以下简称 GCFP）的成绩。您可以轻松录入成绩，查看个人 B30、Groove Rating 和进步曲线。无需注册即可免费使用。

Groove Archive tracks scores, B30 and Groove Rating for _Groove Coaster: Future Performers_ (GCFP). Use it locally without an account, or sign in on the Cloudflare site to sync your score history across devices.

## 立即体验

| 入口                                                            | 说明                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [Cloudflare 完整版](https://sakuya39.me/)                       | 可注册站内账号同步成绩，并按需绑定 Nintendo 账号，以自动读取截图更新成绩 |
| [GitHub Pages 本地版](https://himemiyatori.github.io/gcfp-b30/) | 成绩仅保存在当前浏览器，首次识别成绩后即可离线使用                       |

**两个站点的本机数据相互独立。** 如需迁移，请使用 Excel 导入导出功能。请注意，Excel 只包含每张谱面的当前最佳成绩，无法迁移完整历史和每日趋势。

## 录入与查看成绩

- **截图识别**　批量上传结算页或选曲页截图，浏览器通过 PaddleOCR 识别并录入。
- **B30与趋势**　BASIC 和 ADVANCED 各取最佳 30 张谱面，分别计算 Groove Rating 和 Floor（地板）。支持生成 B30 成绩图，以及查看 Rating 变化趋势。
- **曲库与历史**　按曲名、歌手或别名搜索，按模式、难度、分类和等级筛选。也可查看该曲的谱面信息与历史成绩。
- **便捷修改**　在「成绩一览」手动新增或编辑每条成绩
- **Excel支持** 在设置中下载模板，填好分数后批量导入。亦可借此进行数据迁移或备份。
- **界面语言**　支持简体中文、繁体中文、日语和英语。可单独切换日文或英文曲目信息。

## 账号与云同步

在完整版的「账号与设置」用邮箱进行注册。已有账号可以用密码或邮箱验证码登录。**同步成绩只需站内账号，Nintendo 绑定可以跳过。**

登录后会自动同步成绩历史。换设备时登录同一账号即可获取云端历史。另外，**每日 Rating 快照只保存在本机**，所以不同设备的趋势图可能不同。

### Nintendo 相册自动识别成绩

**该功能需要 Nintendo Switch 2 设备**。在设备上启用截图自动上传后，每次打开网站时，均会自动获取相册里 GCFP 的新截图，识别后自动录入成绩。

我们保证不读取您 GCFP 以外其他游戏的截图。

## 数据与隐私

本机成绩保存在浏览器 IndexedDB 中。清除站点数据会删除本机记录和未上传的修改。识别缩略图、失败记录和每日趋势不随成绩历史上传。

绑定 Nintendo 后，服务器会加密保存授权凭据和续期缓存，以便其他设备登录同一站内账号后可恢复绑定。相册原图经 Cloudflare Worker 中转。第三方协议来源见 [Worker 声明](worker/NOTICE.md)。

## 本地开发

建议使用 Node.js 24.21.0。只开发前端时无需配置账号服务。

```sh
corepack enable
yarn install
yarn dev:local
```

开发账号、同步或相册功能时，先按[账号系统配置](docs/账号系统配置.md)准备 `.dev.vars`，仅对新建的本地空库运行 `yarn db:init:local`，再运行 `yarn dev` 构建完整版并启动本地 Worker。

| 命令                                                                                 | 用途                         |
| ------------------------------------------------------------------------------------ | ---------------------------- |
| `yarn test`                                                                          | Excel 文件读写验收           |
| `yarn build`                                                                         | 前端类型检查与本地版生产构建 |
| `yarn check:worker`                                                                  | Worker 类型检查              |
| `yarn test:account`、`yarn test:sync`                                                | 账号与同步接口验收           |
| `yarn build:server` 后分别运行 `yarn test:account-browser`、`yarn test:sync-browser` | 完整版浏览器验收             |

## 开发文档

- [使用与开发手册](docs/usage.md)涵盖模块结构、曲库维护、OCR、Excel、历史趋势、Nintendo 相册和浏览器验收。
- [账号系统配置](docs/账号系统配置.md)说明 Workers、D1、邮件服务、部署、同步协议和数据归属。

## 曲库与许可

[曲库](src/data/songs.json)收录 143 首歌、1144 张谱面，覆盖到 Ver.1.0.16，未能记录的物量字段为 `null`。曲库同样按 GPL-3.0 提供，使用、修改或再分发时请注明来源 [Groove Archive](https://github.com/HimemiyaTori/gcfp-b30)。

项目采用 [GPL-3.0](LICENSE)。Nintendo 协议适配文件 `worker/nintendo.ts` 采用 [AGPL-3.0-or-later](worker/AGPL-3.0.txt)，详见 [worker/NOTICE.md](worker/NOTICE.md)。
