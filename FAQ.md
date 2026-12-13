# Sleepy Web 常见问题

> 内容基线为 main 分支 ccf99af（2026-12-05），package.json 版本 1.0.69。本仓库不发布 GitHub Releases，官方实例在 [sleepy.is-my.app/preview](https://sleepy.is-my.app/preview)。内容核对日期：2026-12-13。

## 基本

### Sleepy Web 是什么？

Sleepy 安卓课程表的浏览器版本，用 React 18 + Vite + IndexedDB 实现，与安卓共享课表格式和核心算法。可以在电脑、平板或手机浏览器里看课表，也可以部署成自己域名下的只读家庭课表。

### 需要注册账号吗？数据存在哪？

不需要。课表存在当前浏览器的 IndexedDB 里，默认不上传。数据按域名隔离：换浏览器、换域名或用隐私窗口都看不到原来的课表，需要重新导入。

### 能代替安卓版吗？

不能完全代替。小组件、精确闹钟提醒、前台服务、实时活动通知、系统日历写入等是安卓专属，Web 上不做；日历方面 Web 提供 ICS 导出。

## 导入导出

### 怎么把安卓上的课表搬到网页？

在安卓 Sleepy 里导出 `.sleepy` 原生格式，然后在 Web 的导入页选择该文件。所有导入都会先预览，确认后才写入，不会静默覆盖现有课表。

### 支持哪些导入格式？

sleepy-v1（`.sleepy`，含课程和作息表）、WakeUp 分享文本、WakeUp JSON、ICS、带表头的 CSV、HTML 表格、逐行纯文本。

### 能从教务系统导入吗？

Web 包含已从安卓移植的协议族和单校解析器，完整列表见 `src/domain/jw/parserRegistry.ts`。浏览器直接抓教务会受跨域、登录流程和验证码限制；需要时可以自己部署 `worker/` 里的跨域中转 Worker，它不能也不应保存账号密码。遇到抓不到的学校，用安卓版导入后再导出 `.sleepy` 更稳。

## 分享

### 能把课表做成网页链接发给别人看吗？

能。在导出或分享弹窗里生成预览链接，课表经压缩和 AES-128-GCM 加密后放在链接的 `#share=` 部分。对方打开后只在内存里预览，不会写进他的浏览器数据库，除非他点「保存到我的课表」。注意密钥是公开的，加密只是让链接里不出现明文，拿到链接的人都能看到内容。

### 分享文本是什么格式？

课程分享文本现在使用 sleepy-v1 格式，各端 Sleepy 都能导入。

## 自部署

### 怎么部署一个只给家人看的课表？

把安卓导出的文件放到 `public/schedule.sleepy`，按需设置访问密钥（`npm run public:key-hash -- "密钥"` 得到哈希，填入 `.env.public.local` 的 `VITE_PUBLIC_ACCESS_KEY_HASH`），执行 `npm run build:public`，再部署到 Vercel 或 Cloudflare Workers。详细步骤见 [README](README.md)。

### 设了访问密钥，课表就安全了吗？

不完全。密钥只是前端闸门，`.sleepy` 是静态文件，懂开发者工具的人仍能直接请求下载。如果必须防下载，请把课表放进私有对象存储，并用 Worker 或 Edge 中间件鉴权。

### 私人课表会被提交到 Git 吗？

`public/schedule.sleepy`、`.env.public.local` 和 `.env.production.local` 已加入 `.gitignore`，但提交前仍请自己检查。CI 部署也可以用 `PUBLIC_SCHEDULE_B64` 密钥注入课表，不提交文件。

## 使用

### 课程组色改乱了，能恢复吗？

能。在课程编辑页的组色区点「恢复默认」，确认后随保存一起恢复成自动配色；不保存就退出则不生效。

### 网格太挤怎么办？

可以双指缩放或按住 `Ctrl/⌘` 滚动滚轮调整行高，设置会保存；晚上没课的行会自动收起。

## 开发与反馈

### 怎么本地运行？

需要 Node.js 20 及以上。`npm install` 后运行 `npm run dev`；提交前建议跑 `npm test` 和 `npm run build`。

### 去哪里反馈？

提交到 [Issues](https://github.com/lingion/sleepy-web/issues)。教务适配请附学校、系统类型、脱敏后的页面样本和复现步骤，不要提交账号、密码、Cookie 或真实课表文件。
