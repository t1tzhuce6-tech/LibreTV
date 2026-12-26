# LibreTV 动态资源站完整目录接入 · 2026-10-17

## 结论与背景
原版只认 /api.php/provide/vod/ 并用 6.5 秒单次测试删除其他来源，导致 77 条登记记录只取 21 条。现在改成读取资源站目录官方列表 JSON：
https://www.ziyuanzu.com/api/v1/sources?limit=100
保留目录原始 URL，不按源名合并。

## 数据快照
- 官方发布 77 条 API，全部 apiType=json；其中 status=ok 57、status=down 20。
- 安全/成人专用过滤 17 条，安全候选记录保留 60 条；其中 ready=39、review=21（包含 HTTP 混合内容、目录待恢复）。
- 六类发布路径均保留：/api.php/provide/vod[/]、/provide/vod/、/inc/api.php、/api.php、/api/json.php。
- 已有、本地手动和自动目录按规范化完整链接去重。实际浏览器片源库总计 69 条，热榜可搜索候选 49 条，待验证 20 条。
- 注册标签：本地源、自动接入、自动接入·待验证。待验证保留在下拉框，不自动参与搜索/热榜；网站恢复后下次同步可升为 ready。用户手动打开待验证源仅是自愿尝试，不保证 HTTPS 混合内容或受限接口能播放。
- 接口验证仅证明来源可登记或其状态来自资源站目录，并非视频播放验收。不进行未经授权的访问绕过。用户已要求屏蔽成人专用来源。

## 实现与测试
- scripts/sync-source-directory.mjs：只抓取官方 JSON 列表一次，不由 Cloudflare Worker 每次访问外部网站；静态保存 data/auto-source-directory.json 和 js/auto-source-feed.js。使用 atomic-ish 临时文件再 rename。
- js/auto-source-registry.js：同步导入，保留安全站点目录与可搜索集合分离；按完整 API URL 去重。
- js/browse-live.js：片源库下拉读取 catalogIds，既能浏览 ready 也能看到 review。
- js/content-policy.js：safeSourceIds 拦截成人专用、searchable=false，并去重；全站搜索最多 5 个并发，热榜按用户已保存的选择与排序。
- .github/workflows/auto-source-directory.yml：定时创建复审 PR，不直接推送 main。只有项目负责人合并更新 PR 才会进入线上环境。
- 2026-10-17 实测 Node 126/126 PASS；静音 Chrome 本地显示片源库 69、热榜选源 49；全选、反选、保存、两页切换、CMS 三级目录按原有 type_id 查询通过，浏览器 JS 异常为空。
- 本轮使用 feat/native-dualviews-source-prefs-20261016 的工作树，不动正式站点、DR Docker 或其代理服务。

## 尚需
Cloudflare 独立 Preview 真实页面验收和后续 iPhone 实测。在线播放成功率、高清码率及授权未经逐站核实，不能声称所有 49 条可实际播放。

## 2026-12-26 现行目录维护状态（优先于上述历史计划）

上游现有目录 API 连续返回 HTTP 403；2026-12-26 最新 [自动任务记录](https://github.com/t1tzhuce6-tech/LibreTV/actions/runs/51915486107) 明确失败，普通 Windows GET 也收到 Cloudflare 挑战页面。没有发现已公开授权的替代接口。本次保留 2026-10-17 生成的 60 条目录记录及原有手动来源，不宣称更新成功。

从 1.2.30 起，只暂停本工作流的定时触发，GitHub Actions 中手动 Run workflow 入口保留，其他 CI 和 Cloudflare Pages 发布照常。脚本遇到授权拒绝、挑战、重定向、限流、非 JSON 或异常数据明确失败退出（不重试、不替换旧快照、不生成候选 PR）。Retry-After 如提供，在 Actions summary 中列出不得提前重试的时间。未获得官方授权前，不使用非官方镜像、伪造来源、验证码或其他方式绕过访问控制。

恢复顺序：
1. 从目录提供方的正式渠道确认机器请求授权、正式接口及限制；若需申请、费用或注册，先由用户决定，不把凭据写进仓库。
2. 在许可时间以后使用现有手动 workflow_dispatch 做一次正常刷新，确认 SYNC_RESULT、真实时间和候选差异；若仍 BLOCKED/FAILED，保持暂停。
3. 合法目录成功且复审 PR 验收通过后，再独立变更恢复原每日 cron 25 1 * * *，不得默认反复试探。

片源库显示最后已保存快照日期与过期提醒；这不是实际播放能力评估，旧的各源可用性仍以独立验证为准。

## 2026-12-26 18:54 北京人工快照（1.2.31）
正常浏览器公开访问了前述官方目录 API，捕获时间 2026-12-26T10:54:16.157Z。原目录77条、55 ok/22 down，必要字段规范投影 SHA256 e72162e5314c9ed3554261f3aa068dd5409a4233b98e3440b2decb8b8a8f6420。官方 /download 此时返回500；没有借助登录、验证码、复制凭据或伪造身份恢复机器访问。
现有目录解析和筛选逻辑排除17条；60条原ID全部保留，0新增、0移除、0晋升；豆瓣资源站上游报告down，自动登记从ready转review，共38 ready /22 review。独立手动登记及用户选源、央视搜索保持不变。成对更新目录及浏览器资源并刷新PWA缓存。
此快照替代上一节所述旧10/17快照日期；仅表示真实人工目录获取，不保证各资源实际播放成功率，也不等于修复GitHub自动访问。定时触发仍暂停、手动入口保留，恢复条件保持上一节不变。
