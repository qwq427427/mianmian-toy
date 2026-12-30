# 眠眠手记 · 可核对的状态记录预览（Bilibili Toy 交互 Demo）

一个**纯静态、离线可玩**的单页 Demo：30 秒内体验「AI 整理的每一条都能核对、能改、不替你做主」。

> 点掉一个不认同的 **AI 状况标签** → 原话里对应的**下划线和 `[编号]` 一起消失**，剩下的编号**自动重排**；摘要也跟着变；点「保存」才出现轻量反馈。
>
> **合成演示数据，非真实用户记录** · 无需注册 · 无需 API Key · 不联网 · 不上传 · 无埋点。

当前状态：**已上线** → **https://mianmian-toy.netlify.app/**（Netlify，公开；已用 390×844 / 1280×800 公网实测）。GitHub 仓库 [github.com/qwq427427/mianmian-toy](https://github.com/qwq427427/mianmian-toy) 已推送，Pages 已设为 `main / (root)`，但首次构建在 GitHub Actions 里排队卡住，`https://qwq427427.github.io/mianmian-toy/` 暂时是 404（恢复后可作镜像）。B 站 Toy 提交待你账号操作。

---

## 快速体验

- **线上（当前可用）**：<https://mianmian-toy.netlify.app/>
- 直接双击 `index.html`（已验证 `file://` 下可用；字体、图片全部本地加载）。
- 或者在本目录起一个静态服务器：

  ```powershell
  python -m http.server 8000
  # 打开 http://127.0.0.1:8000/
  ```

玩法：

1. 初始看到 `1 情绪低落`、`2 睡不好`、`3 不想回消息` 三枚标签；原话里对应片段有下划线和 `[1][2][3]`。
2. 点 **`3 不想回消息 ×`** → 标签变橙淡出；第 3 句的下划线与 `[3]` 一起消失，原句短暂变淡加删除线（约 1 秒复原）；摘要去掉「不太想回消息。」；顶部提示「已取消 1 个标签，编号已重排」。
3. 点 **`2 睡不好 ×`**（中间编号）→ 后面的 `[3]` 自动变成 `[2]`。
4. 顶部 **「恢复演示初始状态」** 一键回到 3 个标签、初始摘要。
5. **状态摘要**可编辑：点掉标签会同步改这一句；**手动改过之后，再点标签不会覆盖你写的版本**，可点「恢复自动摘要」按标签重新生成。
6. 点 **「保存」** → 弹出「已写入这条记录（演示数据，不上传）」及真实 App 的后续说明；不落盘、不上传。

## 截图

| 手机 390×844 · 初始 | 点掉「不想回消息」 | 保存反馈 |
|---|---|---|
| ![初始](screenshots/01-mobile-390-initial.png) | ![点掉 3](screenshots/02-mobile-390-after-remove3.png) | ![保存](screenshots/07-mobile-390-save-modal.png) |

| 点掉中间的 2（`[3]`→`[2]`） | 手动改摘要（点标签不覆盖） | 桌面 1280×800 |
|---|---|---|
| ![点掉 2](screenshots/04-mobile-390-remove-middle.png) | ![手动摘要](screenshots/06-mobile-390-manual-summary.png) | ![桌面](screenshots/10-desktop-1280-initial.png) |

更多截图见 `screenshots/`。

---

## 数据口径：与 90 秒成片第 4 镜一致

2026-12-30 与用户确认：**按已渲染成片第 4 镜（00:34.5–00:48.0）那版演示数据**，不按交接文档第 3 节旧示例；交接文档第 3 节已同步改为成片版。

```json
{
  "id": "demo-2026-12-30",
  "convTitle": "让ta帮你记录状态 · 临时话题",
  "summary": "最近情绪偏低，睡眠变浅、夜间醒来多次；不太想回消息。",
  "messages": [
    { "ts": "20:14", "text": "这两天有点提不起劲" },
    { "ts": "20:15", "text": "昨晚醒了好几次，早上有点没力气" },
    { "ts": "20:16", "text": "不太想回消息" }
  ],
  "tags": [
    { "label": "情绪低落", "category": "emotion", "number": 1,
      "evidence": [{ "msg": 0, "quote": "提不起劲" }] },
    { "label": "睡不好", "category": "condition", "number": 2,
      "evidence": [{ "msg": 1, "quote": "昨晚醒了好几次" }] },
    { "label": "不想回消息", "category": "condition", "number": 3,
      "evidence": [{ "msg": 2, "quote": "不太想回消息" }] }
  ]
}
```

- 字段命名与交接文档第 3 节一致；`demo-data.js` 与 `demo-data.json` 内容相同（测试会校验）。
- 编号不写死：每次渲染都用 `renumber()` 按 `emotion → condition → other`、同类保序重新编号 `1..N`。
- 数据是纯合成、无高危词、无真实聊天/病历/医生/药名/Key。

## 交互与规则（与 App 对齐）

| 行为 | 实现 |
|---|---|
| 编号状况标签 | `toy-logic.js → renumberTags()`：`emotion → condition → other`，同类保持原顺序，编号 `1..N`；与 `status_summary.dart → StatusSummaryResult.renumber()` 一致 |
| 逐字证据 | `sanitizeTags()`：`evidence.quote` 必须逐字出现在 `messages[msg].text` 里，否则丢证据；无有效证据的标签整条丢弃 |
| 下划线 + `[编号]` | `buildAnnotatedRuns()`：按原话逐条切 runs；仅在预览页标注；同一片段可挂多个编号；部分重叠的后者跳过；编号一起重排 |
| 取消标签 | 只标注仍选中的标签；点击后标签淡出 → 原话下划线与 `[n]` 移除 → 剩余编号从 1 连续重排 → 摘要同步 → toast + 原句约 1 秒删除线提示 |
| 排序/中间编号 | 取消中间标签后，后面编号立刻顺延（如 `1/3` → `1/2`）；测试覆盖取消 1、2、3 与全部取消 |
| 保存语义 | 预览即「可编辑草稿」；点保存只给本地反馈、不落盘不上传；弹层写明真实 App 保存后临时话题自动删除并回原会话 |
| 原话只读 | 原话只渲染文本，不可编辑；改摘要不影响原话 |
| 恢复 | 「恢复演示初始状态」还原 3 个标签、初始摘要、清掉手动摘要与动画中间态；取消动画途中点恢复也不会被延迟定时器回写 |
| 已知边界（照 App，不擅自补） | 标签只能取消/重排，**不能改名**；**保存后不再回看划线**；Demo 不接真实数据库/API/危机弹窗 |

> **与交接文档 §5 参考 JS 的一处差异**：参考 JS 会把同一 `quote` 在原话里的**所有出现位置**都标注；App 实际的 `buildAnnotatedRuns()` 每个 ref 只取**第一个不冲突的出现位置**（只有片段完全相同才把多个编号并到同一段，部分重叠则跳过去找下一个位置）。本 Demo 按 **App 实际实现**移植（见 `toy-logic.js`）；本例 3 条原话里每个 quote 只出现一次，所以两种实现结果相同。交接文档 §5 已补注，测试也锁定了这个边界。
>
> **摘要联动是 Demo 自己的展示规则**：由当前仍选中的标签映射成一句短语，三枚用「，」「；」、两枚用「，」、一枚用「。」；全取消时为空。初始值恰好等于成片版 `summary`。手动改过后保留手写内容，属于与用户确认后的交互选择，不改变 App 的真实摘要逻辑。

## 文件结构

```
toy-demo/
├─ index.html            页面（唯一入口）
├─ toy.css               宣纸/青绿视觉、响应式、动效、无障碍焦点
├─ toy-logic.js          纯逻辑（UMD：浏览器 window.ToyLogic / Node require）
├─ demo.js               渲染与交互
├─ demo-data.js          演示数据（页面直接加载，file:// 可用）
├─ demo-data.json        同内容 JSON（供其它程序复用）
├─ assets/
│  ├─ img/               paper.jpg、X061.webp/png、X061_small.png、favicon.png
│  └─ fonts/             NotoSansSC-subset.woff2、NotoSerifSC-subset.woff2、OFL-*.txt
├─ screenshots/          7 张手机/桌面关键状态截图
├─ tests/
│  ├─ logic.test.js      13 项 Node 测试（无依赖）
│  └─ ui.test.js         16 组真实浏览器交互测试（需 playwright-core + 本机 Edge/Chrome）
├─ package.json          仅测试用（无运行时依赖）
├─ .nojekyll             让 GitHub Pages 原样托管
├─ README.md
└─ B站Toy-提交文案.md     提交 B 站 Toy / 改视频简介与置顶评论的现成文案
```

运行时不需要 npm、框架或构建；`package.json` 只服务于测试。

## 测试

```powershell
# 1) 纯逻辑（无任何依赖）
node --test tests/logic.test.js
# → 13 pass

# 2) 真实浏览器交互（可选；需要本机 Edge 或 Chrome）
npm install                      # 只装 playwright-core（devDependency）
npm run test:ui                  # 等价于 node tests/ui.test.js
# → 16 组全过，截图输出到系统临时目录（可用 TOY_SHOTS 指定）
```

本轮实测结果（Windows / Node 24.22 / Edge 无头）：

- **逻辑测试 13/13 通过**：数据对齐成片、逐字核对、假证据丢弃、renumber、取消 1/2/3、全部取消、摘要联动、同段多编号、部分重叠跳过、只取第一个不冲突位置、空输入安全。
- **浏览器交互测试 16/16 通过**（390×844、360×800、320×700、1280×800）：
  - 初始 3 标签/下划线/`[1][2][3]`/摘要；点掉后下划线与编号消失、重排、摘要同步、删除线、toast；
  - 取消中间 2 → `[3]` 变 `[2]`；取消 1 → 顺延；全部取消 → 空态；恢复初始；
  - 手动摘要保留/恢复自动/同值视为未改/清空视为手动；
  - 保存弹层文案、Esc/背景/按钮关闭、焦点圈定与归还、打开弹层时收起 toast；
  - 取消动画途中点恢复不被回写；键盘 Tab + Enter 操作；
  - 无横向滚动；本地/GitHub Pages 版 390×844 与 1280×800 **整页首屏可见**；保存按钮不被底栏遮住；标签热区 ≥44px；
  - 无外网请求、无 4xx/5xx、无 console 错误；`file://` 双击可玩；`prefers-reduced-motion` 下交互正常；
  - 源码无 Key、无 fetch/XHR/WebSocket/localStorage/sessionStorage，合规文案齐全。

> 以上是本地无头浏览器验证。
>
> **公网实测（2026-12-31 凌晨，含徽标避让版）**：在 `https://mianmian-toy.netlify.app/` 上用无头 Edge 实跑 390×844 与 1280×800：状态 200、两个字体子集与图片正常加载、3 标签/下划线/摘要正确、点掉「不想回消息」后编号重排且摘要同步、保存弹层正常、无 console 错误、无 4xx。Netlify 免费站会注入固定的 `#nl-badge-frame` 徽标（197×64，第三方 iframe）；实测页面已加上 `has-host-badge`，徽标与 `.disc-main` / `.disc-meta` / `.disc-pill` / `#saveBtn` 均不相交；390×844 下「保存」仍在首屏、免责条文字完整（底部「1 2 3」玩法条需轻微滚动才能看到）；1280×800 仍首屏完整。旧随机地址 `regal-belekoy-e58c10.netlify.app` 已改名为 `mianmian-toy.netlify.app`（旧地址已失效）。实测时 HONOR/OPPO 未连接 ADB，真机与 B 站内置 WebView 尚未实测。

## 线上地址（Netlify）

- **公开地址**：<https://mianmian-toy.netlify.app/>
- 部署方式：Netlify Drop 上传 `眠眠手记-Toy演示-可上传.zip`；站点已用你的 Netlify 账号（GitHub 登录 `qwq427427`）持有，并设为 **Public**。
- 更新：登录 Netlify → 项目 `mianmian-toy` → 「丢弃文件以部署」区域重新上传新 zip（会作为新版本立即上线，URL 不变）；或把 Netlify 连到 GitHub 仓库 `qwq427427/mianmian-toy` 自动部署（可选）。
- 旧随机地址 `regal-belekoy-e58c10.netlify.app` 已更名为 `mianmian-toy.netlify.app`，旧地址不再使用。
- **免费版徽标**：Netlify 免费站在右下角注入固定的「Powered by Netlify」徽标（197×64 iframe），免费计划无法关闭。页面检测到 `#nl-badge-frame` 时给 `<html>` 加 `has-host-badge`，在底部免责条预留 64px 空位（宽屏则在右侧留 212px），**不隐藏、不修改徽标**，只避免它压住免责条文字；本地/GitHub Pages 无徽标时布局不变。390×844 下核心内容与「保存」仍在首屏，底部「1 2 3」玩法条需轻微滚动；1280×800 仍首屏完整。

## 部署到 GitHub Pages（无需命令行）

> **当前部署状态（2026-12-31 02:xx）**：仓库 `qwq427427/mianmian-toy` 已创建并推送（Public），Pages 已配置为 `Deploy from a branch → main → / (root)`。但 GitHub 的 `pages build and deployment` 工作流从 02:06 起一直卡在 **queued**（已试过取消并 Re-run all jobs，仍排队）；`https://qwq427427.github.io/mianmian-toy/` 目前返回 404（GitHub Pages「Site not found」）。这是 GitHub 侧的 Actions 排队问题，不是仓库内容或 Pages 配置问题。**当前公开可用链接用 Netlify**（见上）；GitHub Pages 构建一旦成功，二者内容基本一致（GitHub Pages 无平台徽标），可互为镜像。下面步骤保留给以后重做/换账号参考。

1. **注册 / 登录 GitHub**：<https://github.com/signup>（免费、无需信用卡，邮箱验证即可；用户名会出现在网址里）。
2. 右上角 `+` → **New repository**：仓库名如 `mianmian-toy`，选 **Public** → **Create repository**。
3. 进入仓库 → **Add file → Upload files**：把本目录下的 `index.html`、`toy.css`、`toy-logic.js`、`demo.js`、`demo-data.js`、`demo-data.json`、`assets/`、`screenshots/`、`tests/`、`package.json`、`README.md`、`B站Toy-提交文案.md`、`.nojekyll` 一起拖进去 → **Commit changes**。
   - `index.html` 必须在仓库**根目录**（不是放在某个子文件夹里）；`assets` 目录结构别拆散。
   - 不要上传 `node_modules`（若你本地跑过 npm install）或 zip 本身。
   - `.nojekyll` 在 Windows 资源管理器里默认隐藏；资源管理器 → 查看 → 勾选「隐藏的项目」可见。没有它也能跑，只是 GitHub 会走 Jekyll 处理。
4. 仓库 **Settings → Pages → Build and deployment**：
   - **Source**：`Deploy from a branch`
   - **Branch**：`main` + `/ (root)` → **Save**
5. 等 1–2 分钟，同一页顶部会出现 `Your site is live at https://<你的用户名>.github.io/mianmian-toy/`。
6. 用手机浏览器先打开一次，再在 B 站 App 内置浏览器里打开一次确认能点、能重排、能保存。
7. 把这个链接填进 B 站 Toy 的体验链接；简介/置顶评论见 `B站Toy-提交文案.md`。

**如果国内访问慢/打不开**：GitHub Pages 在中国大陆访问不稳定。Demo 是纯静态、无后端，同一份文件夹可原样搬到：

- Cloudflare Pages（`pages.cloudflare.com`，邮箱注册，`*.pages.dev`）
- Netlify（`app.netlify.com/drop` 可拖拽部署，`*.netlify.app`）
- 腾讯 EdgeOne Pages（国内访问更稳，需腾讯云账号/实名）

换平台**不需要改任何代码**；哪条链接在 B 站 App 里打得开就用哪条。

**可选：命令行方式（给熟悉 git 的人）**

```powershell
git init
git add .
git commit -m "眠眠手记 Toy Demo"
git branch -M main
git remote add origin https://github.com/<你的用户名>/mianmian-toy.git
git push -u origin main
# 然后同样在 Settings → Pages 里选 main / (root)
```

## B 站 Toy 提交

见 `B站Toy-提交文案.md`：名称、封面建议、简介、钩子、置顶评论、合规声明、提交前检查清单。名称建议：

> **眠眠手记 · 可核对的状态记录预览**

## 资源、优化与许可

- **宣纸底纹**：来自 `眠眠手记宣传片_宣纸/public/tex/paper.png`（1920×1080 PNG，1.95MB）→ 复制到本 Demo 后压缩为 `assets/img/paper.jpg`（1600×900 JPEG q82，86,858 B）。原图未改。
- **大肥鱼 X061**（问号款，与视频开场/第 4 镜一致）：原 `public/char/X061.png`（850×850 RGBA，802KB）→ `X061.webp`（420×420，47,174 B，主用）/ `X061.png`（211,648 B，`<picture>` 回退）/ `X061_small.png`（120×120，25,155 B，页头小头像）。原图未改。
- **字体**：原 `NotoSansSC-VF.ttf`（17.77MB）与 `NotoSerifSC-VF.ttf`（25.13MB）**不直接加载**；用 fontTools 按页面实际用字裁剪并转 woff2：`NotoSansSC-subset.woff2` 104,420 B、`NotoSerifSC-subset.woff2` 23,544 B。用户手动输入的新字会回退到系统中文/衬线字体。许可为 **SIL OFL 1.1**，全文与来源见 `assets/fonts/OFL-*.txt`。
- **首屏资源**：页面自身实测约 **338KB**（346,373 字节：字体子集 + 压缩图片 + HTML/CSS/JS + favicon），无任何 CDN/外链、运行时不发网络请求。Netlify 免费站还会由平台额外注入一个第三方徽标 iframe（197×64，固定右下角），不是页面代码/资源。相比直接搬原始素材（字体 43MB + 图 2.7MB）轻很多。
- **浏览器支持**：现代手机浏览器（WebP、CSS 变量、`dvh`、`:focus-visible`）；Android 12 / iOS 15+ 没问题。无 IE 兼容。
- **无个人数据**：全部演示数据为合成；无真实聊天、病历、姓名、药名、余额、流水、Key。

## 本轮范围与待办

已完成：

- 单页 Demo、数据/逻辑、视觉、响应式、无障碍、键盘操作、保存反馈、恢复、摘要手动保留。
- 自动化测试：逻辑 13 项 + 浏览器 16 组；公网实测 390×844 / 1280×800（含 Netlify 徽标避让检查）；截图 7 张；README、B 站文案、交接文档同步；可上传文件夹与 zip。
- 2026-12-31 凌晨：创建 GitHub 公开仓库 `qwq427427/mianmian-toy` 并推送；配置 Pages（main / root）；因 Actions 排队卡住，改用 Netlify 上线：**https://mianmian-toy.netlify.app/**（公开，已实测）。Netlify 免费站强制注入的「Powered by Netlify」徽标已在页面里预留空位，不遮挡免责条。
- 交接文档第 3 节示例数据改为成片版；第 5 节补注 App 实际行为差异；新增第 12 节落地记录。

待你 / 待办：

1. **B 站 Toy 提交**：用 `B站Toy-提交文案.md` 里的名称（已填好体验链接）/简介/封面建议，在创作中心提交。
2. **视频简介 + 评论区置顶**补上 `https://mianmian-toy.netlify.app/` 与钩子（成片不用重渲，只改简介/置顶）。
3. 可选：做一张符合 B 站 Toy 封面尺寸的封面图。
4. GitHub Pages 仍在排队；如果它之后构建成功，`https://qwq427427.github.io/mianmian-toy/` 可作镜像。真机 HONOR/OPPO 与 B 站内置 WebView 待设备连接后实测。
