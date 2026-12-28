# Groove Archive · FP 成绩管理

![Songs: 143](https://img.shields.io/badge/Songs-143-19cbea.svg)
![Charts: 1144](https://img.shields.io/badge/Charts-1144-19cbea.svg)

Groove Archive 用来管理 Nintendo Switch 游戏《Groove Coaster: Future Performers》的成绩。上传截图、导入 Excel 或手动录入，就能查看个人 B30、Groove Rating 和进步曲线。无需注册即可使用，登录后可跨设备同步成绩历史。

Groove Archive tracks scores, B30 and Groove Rating for Groove Coaster: Future Performers. Use it locally without an account, or sign in on the Cloudflare site to sync your score history across devices.

## 选择版本

| 入口 | 适合的用法 |
| --- | --- |
| [Cloudflare 完整版](https://sakuya39.me/) | 可直接在本机使用，也可注册站内账号同步成绩，按需绑定 Nintendo 账号读取相册 |
| [GitHub Pages 本地版](https://himemiyatori.github.io/gcfp-b30/) | 成绩仅保存在当前浏览器，没有账号、云同步或相册入口 |

**两个站点的本机数据相互独立。** 从本地版切换到完整版时，在原站「偏好设置」导出 Excel，再到新站导入。Excel 只包含每张谱面的当前最佳成绩，无法迁移完整历史和每日趋势。

## 录入与查看成绩

- **截图识别**　批量上传结算页或选曲页截图，浏览器通过 PaddleOCR 识别并录入。切换页面后任务会继续运行。
- **手动与 Excel 录入**　在「成绩一览」手动新增或编辑，也可以在设置中下载模板，填好分数后批量导入。
- **B30 与趋势**　BASIC 和 ADVANCED 各取最佳 30 张谱面，分别计算 Groove Rating 和 Floor。可导出 B30 成绩图，按日、月、年查看 Rating 变化。
- **曲库与历史**　按曲名、歌手或别名搜索，按模式、难度、分类和等级筛选。点击曲名或封面可查看该曲的谱面与历史成绩。
- **界面语言**　支持简体中文、繁體中文、日本語和 English，可单独切换日文或英文曲目信息。

## 账号与云同步

在完整版的「账号与设置」用邮箱注册，验证邮箱后设置密码，昵称可选。已有账号可以用密码或邮箱验证码登录。**同步成绩只需站内账号，Nintendo 绑定可以跳过。**

登录后会自动同步成绩历史，也可以在设置中点击「立即同步」。换设备时登录同一账号即可获取云端历史。各设备根据历史计算最佳成绩和 B30，**每日 Rating 快照只保存在本机**，所以不同设备的趋势图可能不同。

### 首次同步怎么选

如果云端为空且从未清空过，本机尚未关联账号的成绩会自动上传。如果出现「如何处理本机成绩？」提示，先核对弹窗中的账号邮箱。

| 选择 | 结果 |
| --- | --- |
| 合并 | 保留本机未归属的历史和云端历史。两边都有要保留的成绩时选这一项 |
| 保留本地 | 永久清空该账号的云端成绩，改用本机未归属的成绩 |
| 保留云端 | 永久删除本机未归属的成绩，改用云端成绩 |

### 换设备、退出与清空

- **换设备前**，先在原设备确认同步成功。标为「仅本机」的记录仍参与本机最佳成绩计算，不会自动上传。
- **退出登录**会保留本机成绩和账号的 Nintendo 绑定。同一浏览器在同一站点共用一份成绩库，退出后对已有账号成绩的修改要重新登录原账号才能同步。直接换号会丢弃原账号未提交的修改。
- **清空云端成绩**会同时清除当前设备的成绩、历史、趋势和相册处理记录，其他设备下次同步时也会移除旧成绩。账号和 Nintendo 绑定保留，相册中的截图可能再次录入。
- **注销账号**会删除账号、云端成绩和绑定，并退出所有设备。各设备已保存的本机成绩保留。

### 可选的 Nintendo 相册导入

先在 Nintendo Switch 2 上启用截图自动上传，再在完整版登录站内账号，选择「绑定 Nintendo 账号」并按提示授权。打开网站时，距上次更新满 3 分钟就会自动检查相册中的新截图，也可点击「更新成绩」手动读取。截图在本机识别，录入后的成绩历史参与云同步。

## 数据与隐私

本机成绩保存在浏览器 IndexedDB 中。清除站点数据会删除本机记录和未上传的修改。识别缩略图、失败记录和每日趋势不随成绩历史上传。

绑定 Nintendo 后，服务器会加密保存授权凭据和续期缓存，其他设备登录同一站内账号后可恢复绑定。相册原图经 Worker 中转。解绑对所有设备生效，已录入的成绩保留。第三方协议来源见 [Worker 声明](worker/NOTICE.md)。

## 本地开发

使用 Node.js 24.21.0 和 Corepack。只开发前端时无需配置账号服务。

```sh
corepack enable
yarn install
yarn dev:local
```

Vite 默认监听 http://127.0.0.1:5173 。

开发账号、同步或相册功能时，先按[账号系统配置](docs/账号系统配置.md)准备 `.dev.vars`，仅对新建的本地空库运行 `yarn db:init:local`，再运行 `yarn dev` 构建完整版并启动本地 Worker，默认地址为 http://127.0.0.1:8787 。

| 命令 | 用途 |
| --- | --- |
| `yarn test` | Excel 文件读写验收 |
| `yarn build` | 前端类型检查与本地版生产构建 |
| `yarn check:worker` | Worker 类型检查 |
| `yarn test:account`、`yarn test:sync` | 账号与同步接口验收 |
| `yarn build:server` 后分别运行 `yarn test:account-browser`、`yarn test:sync-browser` | 完整版浏览器验收 |

## 开发文档

- [使用与开发手册](docs/usage.md)涵盖模块结构、曲库维护、OCR、Excel、历史趋势、Nintendo 相册和浏览器验收。
- [账号系统配置](docs/账号系统配置.md)说明 Workers、D1、邮件服务、部署、同步协议和数据归属。
- [侧边栏动画实现经验](docs/侧边栏动画实现经验.md)记录响应式布局、动画中断和交互检查方法。

## 曲库与许可

[曲库](src/data/songs.json)收录 143 首歌、1144 张谱面，覆盖到 Ver.1.0.16，未收录的物量字段为 `null`。曲库按 GPL-3.0 提供，使用、修改或再分发时请注明来源 [Groove Archive](https://github.com/HimemiyaTori/gcfp-b30)。

项目采用 [GPL-3.0](LICENSE)。Nintendo 协议适配文件 `worker/nintendo.ts` 采用 [AGPL-3.0-or-later](worker/AGPL-3.0.txt)，详见 [worker/NOTICE.md](worker/NOTICE.md)。
