# LibreTV / Cloudflare Pages — 当前接力入口
最后核验：2026-12-26（北京时间，资源族目录访问阻塞专项；历史记录以各节日期为准）。本文件是给新 Codex / GPT 窗口的工作交接，不是产品需求替代文件。
**不要重新建项目。** 现有项目就是 G:\CodexWorkspace\04_PROJECTS\LibreTV_CF_Deployment。
GitHub：https://github.com/t1tzhuce6-tech/LibreTV
当前正式线上：https://libretv.solveta.us.ci/ （Cloudflare Pages 项目 libretv，别名 libretv-2gj.pages.dev；下方旧 Pages 地址仅为历史记录。）
历史流水和证据见 docs/LIBRETV_DISCOVERY_HISTORY_20261015.md。

## 0. 新接手者先做的四件事
1. 在现有目录读取本文件和历史文件；不要凭旧会话直接改站。
2. 检查 git status、分支、origin/main、Cloudflare 最近部署及用户最新反馈。
3. 代码修改须从最新 origin/main 新建功能分支；先运行 npm test，再改；通过 PR 合并，验收上线。
4. 单轮改动范围保持小，尽量每个步骤不超过约20分钟；上线前必须实测真实数据与浏览器页面。
## 1. 已核对的磁盘/Git 事实
- 工作目录存在，包含 index.html、js/、css/、functions/、test/、docs/、.git/。
- 2026-10-15 07:36：本地分支 feat/nexus-chinese-lists-20261015，HEAD=ef90819。
- 已 git fetch；远端 origin/main=a526d7e44242a507f1677236a3af3e4f440a5211。
- 本地功能分支与 origin/main 分别有1个独有提交（GitHub squash 合并造成）；不要把 ef90819 当主线，也不要重复合并。
- 核验前 git status 干净；随后接力文档为新建未提交的本地文件，不影响生产代码。
- 本地 npm test：110/110 通过，0失败（2026-10-15接力前实测）。
- GitHub 最新主线：a526d7e “Add Chinese Nexus editorial directory with full ranked lists”。
- Cloudflare Pages 项目：libretv-private-20261013；此前验证生产构建 success、部署 SHA=a526d7e。
- Cloudflare 实际 HTTP 200 的数据以及浏览器验收详情见历史文件；不要将它误写成永久可用保证。
## 2. 用户的实际目标和边界
- 做好用、中文优先、基本免维护的影视发现入口；不愿意手工维护几十个失效影视源或片单。
- 豆瓣只是多个榜单来源之一；爱奇艺、腾讯、猫眼等需要各自真实排名和原平台分类，不能混起来假造总榜。
- 能分页的必须能继续翻，不能只接25条首屏；无分页的不能臆造更多数据。
- 中文主题/种草片单需要标题、说明、海报、完整作品列表；原来 My Lists 全英文且恐怖/成人内容较多，已降为备用。
- 成年内容应在片单目录、分类、影片三级过滤；恐怖题材不要默认大量推荐，可独立隐藏/另设选项。
- 用户点影片可走网站原有 QuickPlay 自动找片；找不到时可复制中文片名回站搜索。不得承诺所有影片一定能播放。
- 网站原有两个配置方案必须保留独立设置；旧 IPTV 前端已按要求移除，未经明确批准不得重新加入。
- 未批准的第3阶段：选某个具体片源之后，该片源横向分类、细分类下拉、影片查询都只用这个片源真实 type_id。
## 3. 已实现、已合并进 main 的部分
- 方案1：原始 LibreTV VOD；方案2：由 hebijunge/tvbox-config 的 healthy.json 导入兼容 MacCMS 源，配置互相独立。
- 内容策略：隐藏成人源/目录/片名；旧的电视直播 UI 移除，内部旧 IPTV 文件尚在，勿误删或重启用。
- 六个短榜：豆瓣电影、国产剧、海外剧、两类综艺、百度热播剧；上游多为6～10部，只能当短榜。
- 豆瓣热门电影/电视剧：复用原豆瓣分页接口，每批20，向下追加；现在仍是两个粗分类，不是完整豆瓣分类。
- 豆瓣海报：functions/poster-image.js 通过受限图片代理解决 Douban CDN HTTP 418 防盗链。
- 爱奇艺风云榜：独立模式；12个频道、榜单原始顺序和热度、每次25部、追加至第50名已浏览器验收。
- Nexus 中文片单：共43个原专题，默认屏蔽3个明确成人/恐怖/惊悚专题，实际页面40个；中文名称、海报、原名次。
- My Lists 英文社区：原541份公开目录，非空过滤后约140份；只放在中文专题页面的手动备用入口。
- 所有新影视入口点击影片仍使用已有 QuickPlay；Nexus 另有单独复制片名按钮。
## 4. 真实验收证据：区分程序实现和实测
- 爱奇艺真实 JSON：mesh.if.iqiyi.com/portal/pcw/rankList/comSecRankList，category_id=-1、tag=0、pg_num=1/2。
- 线上 functions/iqiyi-rank 接口：总榜第1批25部，第2批25部；电影/电视剧频道各25部，含海报和热度字段。
- 真 Chrome 对生产页：选择爱奇艺总榜 25部→点击追加50部（末张#50）→切到电影变25部（首张#1），抽查前5张海报成功，无JS异常。
- Nexus 元数据来自原站页面 Schema.org CollectionPage / ItemList，不是我们自动编榜；线上目录40专题。
- Nexus 线上：高分悬疑电影完整100部，热门欧美剧作者50部、过滤后48部；浏览器展示100部，抽查前8张海报全部成功。
- Chrome 曾与第三方浏览器验收得到相互矛盾的爱奇艺切换报告；之后独立 Chrome DOM 验证25→50与换频道成功。
- 上述证明接口与主要UI实际可用，不等于所有100部都可在所选片源播放；也不等于 iPhone 所有缓存版本均无问题。
- 正式承诺必须依据当前代码及当次重新测试，不得把本文件里的历史观察当最新健康检测。
## 5. 核心文件速查
- index.html：首页入口加载顺序/静态版本参数；css/iqiyi-ranks.css、css/nexus-lists.css：新模块样式。
- js/hot-list.js：首页模式切换与豆瓣分页、每周六小榜。
- functions/hot-list.js：6个短榜60s API数据；js/iqiyi-ranks.js：爱奇艺UI；functions/iqiyi-rank.js：爱奇艺固定上游读取。
- js/nexus-lists.js：中文专题目录、详情、QuickPlay和复制；functions/nexus-directory.js：目录的Schema.org解析。
- functions/nexus-list.js：单份片单ItemList解析；js/curated-lists.js、functions/curated-*.js：原英文备用源。
- js/douban.js：旧豆瓣推荐和既有分页读取；js/browse-live.js：片源选择及目前分类逻辑。
- js/catalog-adapter.js：MacCMS类目 normalClasses/categoryIds；js/profile-manager.js：两套方案状态。
- js/quick-play.js：真实搜索/播放协调；js/content-policy.js：成人内容策略。
- service-worker.js：PWA缓存版本，现主线 APP_VERSION=20261015-nexus-v1。
- test/：node --test（npm test）；尤其 iqiyi-ranking.test.mjs、nexus-chinese.test.mjs。
## 6. 尚未实现或尚未充分验证：不可表述为完成
- 爱奇艺目前只验收 tag=0 的热播类；飙升、免费、必看、期待、N刷、热搜等榜型尚未确认真实独立请求，不能直接用网页路径的数字冒充接口参数。
- 爱奇艺源代码设 page<=40 安全上限（不是官方宣称最大页数）。用户希望尽可能完整翻阅，须验证上限后再调整。
- 豆瓣电影/电视剧热门当前人为设约400候选上限，也不是完整的电影17类、电视10类体验。
- Nexus 当前目录依赖固定链接顺序与结构化项目顺序对应；上游变化会造成错位，需补强解析校验。
- Nexus 完整内容未显示评分、年份、精确类型等丰富元数据，只有片名、排名、封面和标题简介。
- 成人筛选为规则组合，不是100%安全；用户曾报告英文片单出现色情和恐怖内容。
- 猫眼网页目前公开榜单约30名；腾讯9个频道短榜约10名。尚未接进网站；网页能看不等于有稳定官方API。
- 第3阶段片源→横向分类→细类→列表的严格联动，用户已认可思路但尚未实施。
- 仅测试自动找片入口存在，尚未全面验收某个爱奇艺/Nexus作品最终播放成功率。
## 7. 建议的下一轮顺序（先诊断/评审，再经用户确认实施）
1. 核对生产现场与用户最近截图/反馈；跑 npm test 和真实浏览器，先处理当前可用性问题。
2. 方案设计：完整豆瓣分类、多平台独立榜型、中文专题质量/说明/过滤、手机可读性和稳定缓存。
3. 对爱奇艺不同榜型逐一抓取浏览器真实网络请求，仅接入已验证完全不同的真实数据。
4. 补完豆瓣分类，避免新旧两个豆瓣入口重复；检验各标签翻页和图片来源。
5. 评估猫眼/Tencent等独立数据的合法、稳定读取与退路；不强行绕过登录或反爬机制。
6. 按已讨论的第3阶段做片源/分类严格联动（状态失效、旧请求污染、无类目不可静默回全部）。
7. 每个小变更：单独分支、测试、PR、Cloudflare、手机与Chrome真实验收；失败可回退。
**不要一次性执行全套，也不要创建另一个LibreTV项目；未经用户确认不要自行大改导航或重加直播。**

## 8. 新窗口 / Codex 接力口令
请接手现有项目 G:\CodexWorkspace\04_PROJECTS\LibreTV_CF_Deployment。
先完整阅读 HANDOFF_CURRENT.md 和 docs/LIBRETV_DISCOVERY_HISTORY_20261015.md。
从磁盘/Git/线上现场核对已验证事实与未完成问题，特别注意当前本地功能分支不是GitHub已squash合并的main。
不要新建项目、不要复做已完成爱奇艺/中文专题、不要重新添加旧直播UI。
先给我现状差异、最重要的下一项工作和风险；等我确认再修改。若获准修改，用origin/main创建新分支、运行测试、PR合并并验收生产。


## 9. 爱奇艺安全片源 P0 专项（2026-10-15 本地分支）
本轮直接核对和修复方案参见 docs/LIBRETV_SOURCE_POOL_P0_AUDIT_20261015.md。
分支 fix/iqiyi-safe-source-pool-20261015 从 origin/main 82eb484 建立：排除成人源、扩大榜单播放安全源池、无需返回首页修改勾选即可换源。
本文写入时尚未合并/部署；本地114项测试通过，不等于生产站已完成授权浏览器首帧及移动端验收。通过 PR 合并后必须再核查。

## 10. 官方榜单可复用入口与片源可见性（2026-10-15）
参见 docs/LIBRETV_RANK_EXTENSION_ARCHITECTURE_20261015.md。已在 PR #21 的同一功能分支继续开发：
新增 js/rank-bridge.js 为官方榜单的统一播放桥，爱奇艺先接入；QuickPlay 搜索增加限时的第2/3页补漏；
QuickPlay 和播放器换源弹窗显示片源总数、已检查数、匹配数，禁止过期播放历史绕开当前安全片源池；
方案二刷新后保留十多个手动选择源有新增回归测试。upstream Git remote 指向 wxst/LibreTV，但没有合并上游代码。
未合并到 main、未部署生产，最终线上实机首帧/换源/高速高清验收仍待完成。

## 11. 用户新增验收要求：换源查询所有已接入安全片源（2026-10-15）
用户在播放器显示“66-360*”的截图中明确要求：从榜单进入后手动点【换源】，不应只查已勾选的两个源或写死12个；后续新增的普通源也应自动进入候选，排除明显色情源、禁用源、同接口重复源，优先稳定高清高速。
本分支在 PR #21 上修正：safeSourceIds(true) 改为动态枚举 API_SITES 所有来源及当前方案所有自定义源（不受勾选限制）；首页/播放器都刷新订阅，换源及 QuickPlay 在扫描前等待同步；每次只并发4路、最多查3页，逐步显示匹配来源，历史质量数据影响优先级。
模拟100个不同正常源+未勾选普通自定义源通过；订阅上限从75提高到300（用于防止异常大规模订阅）；两个方案的勾选仍独立。非活动方案快照的独立自定义源目前未跨方案映射，不能宣称全部已覆盖。
正式生产仍是 origin/main，未经 Cloudflare Preview HTTP/授权浏览器真实播放验收，不得宣称截图中的行为已更新。

## 12. Cloudflare Preview 修复及实机范围（2026-10-15）
具体见 docs/LIBRETV_RANK_EXTENSION_ARCHITECTURE_20261015.md 末尾。
已查明 Pages 预览原先禁用（preview_deployment_setting=none），本轮仅开启当前修复分支 custom 预览，不触动 main/生产。
Cloudflare重试 ae0d888 预览成功，https://2fa23f59.libretv-private-20261013.pages.dev/ 可访问。
Edge真实浏览器：首页和播放器注册49源、动态安全候选42源，而方案一勾选仍为7；实际调用换源弹窗并注入2个模拟匹配，确认查遍42源/两个切换按钮/搜索进度文字。
预览无 PASSWORD，代理无鉴权返回401，生产有密钥；真实代理→首帧/画质/缓冲需独立授权，不能把模拟的2条当成实播。现有哈希式代理鉴权存在待审安全边界；不可随意复制生产密码到预览。
PR #21 保持 Draft，正式生产未更新，未请求合并。

## 13. 换源卡片真实分辨率 vs HLS清单声明（2026-10-15）
本轮以 origin/main 931b34a 派生 feat/switch-source-resolution-20261015 分支，详情见 docs/LIBRETV_SWITCH_RESOLUTION_20261015.md。
用户要求截图的换源弹窗，在现有测速数字旁增加每条线路的分辨率。实现遵守证据分级：当前已播放流以 videoWidth/videoHeight 显示“实际解码”；其他线路只能从原有 HLS 清单测速得到 RESOLUTION，标注“清单声明”；没有来源则显示“分辨率未知”，不能猜1080P。
复用测速，无独立下载额外媒体段，原有42安全候选池不变；随当前播放集数优先采样。测试125/125通过。若未合并本分支，则正式站点依然没有新分辨率标签。

## 14. 片源质量第二阶段：成人专用源清理与高清基线（2026-10-15）
见 docs/LIBRETV_SOURCE_QUALITY_AUDIT_20261015.md。
从 origin/main d68e588 建立独立修复分支 fix/source-quality-adult-cleanup-20261015。本轮线上27条订阅源经新规则实际核算：排除10条成人专用条目，保留17条（13条可搜索）；对独立域名、重命名、旧浏览器缓存和自定义源同时禁止。尚未确认有成人属性的正常综合影视源不整站删除，继续按内容过滤。
真实测试《轧戏》同集 HLS 声明：光速1920x1080 4.096Mbps；360 1920x1080 0.991Mbps；U酷1280x720 2Mbps；非凡1280x720 0.8Mbps；影视工厂1080x608 0.8Mbps。豪华一个集数的 ffprobe 实测H264 1920x1080，其他源不一定能在采集机探测；真实质量需多集、多时段核验。
外部发现的七条新候选均未满足实时可搜索条件，未接入。后续要提高平均画质，优先验证光速及豪华码率/缓冲/质量后再评估自动优先级。
用户明确要求安全源直接移除，完成独立PR并发布至 main 后才算线上生效。发布时必须核对服务端订阅返回值、浏览器候选池和PWA缓存版本。

## 15. 央视全局搜索隔离与专区独立搜索（2026-12-26）
- 基线：生产 Pages canonical 与实时 GitHub main b459fdf09363f4d3316350a00128d66dc80f3447 一致；旧生产部署 ID 19b38921-bee0-463a-b060-8354fb43d628 可备查回退。沿用已有仓库，本轮独立分支 fix/cctv-isolated-global-search-20261226；没有覆盖旧本地工作分支或 _RESEARCH/。
- 需求：全局关键词请求只排除央视，不隐藏正常结果、不移除源；央视专区仍独立查找节目。新增 globalSearch 属性默认参与，只有 cctv_official 声明 false。LibreContentPolicy.globalSearchSourceIds 独立约束首页实际请求池并防止同端点别名重入；原 searchable、safeSourceIds、selectedAPIs、热榜/QuickPlay/详情/官方链接不改。
- 在「片源库 → 🌟央视大全」显示「搜索央视」输入框；请求既有同源 /cctv-vod?ac=videolist&wd=...；保持既有登录校验和内容/标题过滤。新查询、清除、切换源取消旧请求；清除恢复此前分类页。区分无结果与请求失败，不假造分页。
- 版本 1.2.29，App shell 20261226-cctv-isolated-search-v1、首页/播放器相关静态 URL 20261226cctvsearch1。不修改域名、服务器、Worker、后端或生产认证。
- 施工前 npm test 133/133；修改后 139/139（6项新回归）。本机真实 Edge/Playwright 1280px 和393px 各完整实测：49个普通全局请求、0个央视全局请求；央视专搜1次/0个其他源请求；真实本地测试密码登录、换词、清除恢复原分类第2页、空/错误、热榜资格均通过。浏览器用隔离 loopback 与模拟响应，未访问影视数据/媒体流或生产密码。专项复验脚本 scripts/smoke-cctv-search.mjs，用现有 Playwright + 浏览器即可运行。
- 上线验收：独立 PR → GitHub CI → 指定 Git 分支的 Pages Preview → 合并 main → 生产部署 commit/status 与正式域名静态资源/公开分类接口读回。提交时此处只记已实测本地事实；实际 Preview/生产部署 ID 和验收结果在本轮 PR 回执中补记。真机 iPhone 与实际影视上游检索/播放未纳入本轮验证，不宣称通过。

## 16. 资源族目录访问阻塞及安全暂停（2026-12-26）
- 本轮从已上线 1.2.29 的 main 6fe515751c14fd0a25e8a14f9304b890ff6fa71e 独立分支 fix/source-directory-safe-refresh-20261226 继续；保留第15节 CCTV 隔离搜索、原本地工作树与 _RESEARCH/。旧生产 Pages 回退点 5e2d2126-0424-4f57-a6a9-d8ef16dc2773。
- 12/20 已恢复的 Refresh LibreTV Source Directory workflow 仍连续失败；2026-12-26 15:27:43 北京最新 run 51915486107 实证 SYNC_FAILED Catalog HTTP 403。相同正常 Windows GET 对资源站主页与既有官方目录 API 返回 Cloudflare challenge HTML（Just a moment），而非 JSON；未查得提供方正式的新机器访问接口或办理授权说明。不得通过伪造来源、验证码、代理换出口、第三方镜像或复制浏览器身份绕开拒绝。
- 本轮**只暂停该目录任务的每日 schedule**，保留 GitHub Actions 手动 workflow_dispatch、其他 Actions、Pages 自动生产发布。等待目录提供方明确允许的机器访问渠道；有正式授权后，先遵守 Retry-After 并人工触发一次目录刷新，验证真实 JSON、候选过滤及 PR 差异，再恢复原 cron 25 1 * * *。本轮不再次请求被拒绝的 upstream，未恢复实时刷新。
- 新脚本将403/挑战/授权阻止、429 Retry-After、redirect、非JSON、网络超时和异常缩减分类并以非零状态退出、Actions summary 明确旧快照，不创建发布PR；无自动重试；旧快照成对校验并安全写入。正常合法目录仍走原过滤逻辑和人工复审 PR，不改变当前手工源、选源、CCTV及其他业务。页面片源库显示实际快照日期和过期提醒，版本 1.2.30 / PWA 20261226-directory-safe-refresh-v1。
- 旧生产自动目录仍为 2026-10-17 10:36:56 北京，60条（39 ready/21 review），两文件哈希完全不变。基线139/139；修改后148/148（9个新增用例），实际旧目录注入403返回 SYNC_BLOCKED ACCESS_BLOCKED、非零状态、两文件字节完全一致。真实 Edge 1280px/393px 用本地模拟数据通过，旧快照提示与央视独立搜索、49普通源/0央视全局请求、清除恢复、热榜资格全通过；没有实际影视搜索、媒体播放。
- 本轮发布目标为安全暂停/诊断和旧快照可用性，不是恢复上游目录。经过独立 PR、CI、Cloudflare Preview 后合并 main 并读回正式域名和工作流；实际发布 ID、验收回执见本轮 PR。待提供方授权后另行恢复同步；iPhone 实机刷新未验收。

## 17. 资源族目录人工快照更新（2026-12-26）
- 基线：正式 main df710b6a5a059b134c96e447f920c185142f079c（1.2.30），旧生产 Pages 1eefecf3-f5b7-4ed4-8c8f-7d2e9c2f381e；独立工作树、分支 chore/manual-source-directory-20261226，保留旧工作区、_RESEARCH/ 和既有手动源。
- 正常浏览器打开官方主页成功；官方下载页面返回500，同一官方目录 API 在该浏览器公开显示 JSON，无登录或挑战。2026-12-26 18:54:16.157 北京人工获取，用已有解析逻辑离线处理必要字段。原始目录77条（55 ok /22 down）；规范投影 JSON SHA256 e72162e5314c9ed3554261f3aa068dd5409a4233b98e3440b2decb8b8a8f6420。逐条77项和整表校验匹配，无凭据或实际影视媒体。原过滤规则排除17条，60条原 ID 全部保留，0增/0删/0晋升；1条豆瓣资源站因目录 down 转review，38 ready/22 review。其独立手工登记不动，实际服务状态未检测。
- 成对更新 data/auto-source-directory.json 和 js/auto-source-feed.js，版本1.2.31、快照资源20261226manualdirectory1及PWA 20261226-manual-directory-v1。保留原权限、其他业务、央视独立搜索、原定时暂停及手动工作流。
- 本次只人工更新公开目录快照。浏览器公开访问成功不证明提供方允许服务器无人值守访问，不恢复 cron，不重试已被拒绝机器请求；正常恢复条件仍按第16节。旧目录可通过上述 main/Pages 回退。发布和独立读回见本轮PR回执；不声称实际播放或iPhone实机验收。

## 18. 目录导入与持久事件提醒（2026-12-26）
- 基线正式 main 17c798005c9ee8956fa3f3690a3d33d0cec485be / 1.2.31 / Pages 5160108e-94d6-4035-bfe3-f6458afa487e；独立现有项目工作树 LibreTV_Directory_Incident_20261226，原3443081及_RESEARCH/不改。当前目录数据60条（38 ready /22 review）及央视、手工源、认证、选源不改。
- 采集与导入脱钩：正常人机浏览实际公开即时目录用 browser-live + 真实ISO观察时间；official-export 仅接受自身有明确 generatedAt 与状态记录的官方JSON。时间不得晚于当前5分钟、旧于48小时或不比已保存目录新；旧的73条下载不能按下载时钟伪装新目录。原解析过滤及配对生成保留，增加身份异动阈值（旧ID缺失超25%，至少5条），候选变更只可经审核PR发布。不再提供默认CLI请求旧API。无人值守许可入口未证实，cron仍暂停。
- 本机工具：npm run directory:import -- --file <文件> --source browser-live --snapshot-at <实际ISO时间> 生成本地候选；npm run directory:submit -- 同样参数将最小公开字段送入既有手动GitHub workflow。official-export 有自身 generatedAt 时可不传snapshot-at。实际获取失败可用 --failure <已观测故障码> 记录。不要提交凭据、非公开数据、旧文件或电影媒体。GitHub当前 Actions 默认权限read且禁止GITHUB_TOKEN创建/批准PR；本工作流只以显式contents:write保存独立候选分支 auto/source-directory-refresh-<run>-<attempt>，由现有授权用户/连接器审核开PR；不改变设置、不创建新凭据、不自动合并main；送审失败和目录获取/校验失败区分记录。
- 状态 JSON 只含固定枚举、事件ID及开始/结束时间。现有公开仓库专用 source-directory-status 分支通过GitHub contents固定文件CAS写入，首次/新类型/恢复才改变一次，重复事故只读回记录并写Actions summary，不触发main/预览构建。不将“处理了失败”冒充“取数成功”，业务结果 CATALOG_NOT_UPDATED 显式；意外处理/状态写入错误仍失败。初始事件取已实证的自动刷新阻塞（12/26 15:27:43 北京），并非测试告警。
- 现有 Pages Functions 新增同源 /source-directory-status 严格沿用现有密码校验、拒绝任意参数、仅从固定本仓库状态文件读取；服务器端短缓存（60秒）、浏览器/Service Worker禁缓存。只读失败显示“状态暂不可读取”和最后已知状态，首次暂无缓存用随站发布的初始真实状态；不妨碍搜索及视频。主页仅一个非阻塞可关闭条，详情可查看全部活动及历史事件；本浏览器 localStorage 按稳定事故ID关闭，刷新/重开不重复，同类恢复再发则新ID；设备之间独立，清除浏览器数据会丢失关闭记录。不新增服务、数据库、账号或付费。
- 1.2.32 / PWA 20261226-directory-incident-v1。基线149/149，新版158/158，含原403/429/HTTP500/超时、坏/旧/无日期/异常身份文件保护、状态去重与写后读回、固定白名单及保护、PWA。真实Edge393px和1280px各测登录、关闭刷新/重开、独立设备、重复/恢复/新事件、状态读取故障、原央视专搜及49普通全局/0央视。全用隔离模拟文件，无真实影视媒体请求，不宣称无人值守取数、实际播放或iPhone实机验收；正式发布ID及读回见PR回执。
