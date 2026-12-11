# 金华徒步路线地图

把两步路（2bulu）导出的 GPX 轨迹做成一张可筛选、可看剖面、能导航到起点的地图。
纯静态站点，没有构建步骤、没有 npm，MapLibre GL 直接 vendor 在本地。

线上：<https://ijinhua.com>

数据是金华一带的徒步路线，来自两步路用户上传的轨迹。**每条路线都保留原作者署名**
（上传者昵称、录制日期），并给一句「去哪儿找原轨迹」：详情页写明去两步路 App 的「轨迹」
搜索栏搜**路线名**，旁边一个复制路线名的按钮 —— 名字取自上传者自己写的 `<name>`，也就是
App 里那条轨迹的名字，而 App 的使用说明写着搜索栏可「搜索轨迹编号、名称或描述」。
口径是**给「去哪儿找」的线索，不是替人分发文件**。仍然不显示的两项：上传者的数字 ID、
源文件名（见「撤下通道」）。

**别把 GPX 里的 `<TrackId>` 当「两步路编号」显示** —— 2026-09-30 装过一次又撤了。那个号在
App 里搜不到；而站主报的真实编号（洪武古道 `38422774`）在这份导出文件里压根不存在：64 个
GPX 的根级 `<extensions>` 全扫过，Id 类字段只有 `TrackId` / `TrackTypeId` / `StartDistrictId` /
`EndDistrictId` / `CreaterId` / `OriginCreaterId` / `ThumbnailId` 七个，没有一个是面向用户的
公开编号。**导出格式不带这个编号，别再从文件里找它。** `source.track_id` 字段留着（追溯导出
记录用），只是不再显示。将来若从 App 里人工抄到真编号，另开一张显式的对照表来显示
（照 `tools/data/route-aliases.json` 的做法），不要拿 TrackId 冒充。

## 快速开始

```bat
:: 双击 serve.bat —— 起本地服务并打开浏览器（端口 8012）
```

```bash
python -m http.server 8012     # 或者手动起
```

> 直接双击 `index.html`（`file://`）也能看，因为数据包成了 `data/routes.index.js` +
> `data/routes.geom.js`（都是 `window.HIKE_*` 赋值）而不是靠 `fetch` 加载 ——
> 后者在 `file://` 下会被浏览器拦掉。

## 目录结构

```
jinhua-hike/
├── index.html          页面骨架（筛选条 / 地图 / 面板 / 图例）
├── app.js              全部前端逻辑：地图、筛选、列表、详情、剖面
├── style.css
├── favicon.svg          站点图标（矢量，现代浏览器优先用这个）
├── favicon.ico          同图的 16/32/48 三档（浏览器按约定讨的 /favicon.ico、Windows 快捷方式）
├── apple-touch-icon.png 180px 方角版（iOS 加到主屏用）
├── vendor/             MapLibre GL 本地兜底（主路径走七牛 CDN，CDN 挂了它接管）
├── data/               构建产物，由 tools/ 下的脚本生成
│   ├── routes.json     完整数据（含 geometry / annotations）
│   ├── routes.geojson  标准 GeoJSON，供外部工具吃
│   ├── routes.index.js 列表元数据（window.HIKE_INDEX，64KB / gzip 10KB，首屏就要）
│   ├── routes.geom.js  几何 + 标注点（window.HIKE_GEOM，493KB / gzip 133KB，可晚一步到）
│   ├── spots.js        点位（window.SPOT_DATA，量级小，跟元数据一起上）
│   └── spots.geojson   点位的标准 GeoJSON
├── gpx/                两步路导出的原始 GPX + MANIFEST.json（字节指纹）
├── spots/              打卡点：入口页 + 点位源数据（两个身份凑在一处，见「两个入口页」）
│   ├── index.html      入口页（线上是 /spots/，body 上挂 theme-spots）
│   ├── spots.json      一个点一条，坐标手标（照 gpx/ 的地位：源在库里、产物在 data/）
│   └── photos/         自己拍的照片（WebP，宽 1200）
├── yunhai/             云海参考：**内容页，不是地图主题**（见「三个入口页」）
│   └── index.html      入口页（线上是 /yunhai/，自己一套 <style>，不加载 app.js）
├── tools/              构建与自查脚本（Python 3；只有 prep_photos.py 用到 Pillow）
│   ├── build_routes.py
│   ├── build_spots.py
│   ├── check_dupes.py
│   ├── check_gpx_manifest.py
│   ├── prep_photos.py  点位照片压 WebP（手动跑一次，不进流水线）
│   └── data/jinhua_counties.json   金华 9 个县市区的行政边界多边形
├── docs/               README 用的演示截图（demo-*.png，随版本库走）
│   ├── multi-theme.md  多题材改造清单（徒步 / 玩水 / 赏秋）
│   └── icons/          图标的两个尺寸变体源码（见下节）
└── shots/              自测截图（不进版本库）
```

## 三个入口页

一个仓、一套壳、多个入口页。**没有框架，也没有第二份逻辑** —— 主题就是 `<body>` 上
一个 class，`app.js` 只读它、不猜：

```js
const THEME = document.body.classList.contains('theme-spots') ? 'spots' : 'hike';
```

让 HTML 自己说话，是因为静态站没有服务端路由。这样也不会出现「某处漏改就错主题」。

| 入口 | 路径 | 主题 | 页面上有什么 |
|---|---|---|---|
| 徒步路线 | `/` | 无 class（默认） | 80 条两步路轨迹 + 全套筛选（点线同屏） |
| 打卡点 | `/spots/` | `theme-spots` | 只有点位，一条路线也不放 |
| 云海参考 | `/yunhai/` | **不参与主题机制** | 一张内容页：判据 + 观景点 + 什么时候去 |

**第三个入口和上面两个不是一类东西，别把它做成 `theme-yunhai`。**
`/spots/` 是同一套地图壳换一份数据（所以它们共用一个 `#map` / `#panel` / `app.js`）；
`/yunhai/` 里没有地图、没有面板、没有筛选，它是一篇**读的东西**。
硬塞进主题机制，就等于让 `app.js` 去伺候一个既没有 `#map` 也没有 `#panel` 的页面
—— 那才是真的错主题。所以它自己一套 `<style>`、自己那 4 行填数量的脚本、不加载 `app.js`。
（附带一条必须做的补救：`style.css` 里 `body{overflow:hidden}`、`.bar{position:absolute}`
是全屏地图的规矩，内容页照搬过来就是一条**滑不动**的页面。`/yunhai/` 里用
`body.theme-yunhai` 那两条把 `overflow` 和 `.bar` 改回文档流，别删。）

**三个入口是同一套世界观**（都切「站上有哪些专题」、都是跳转而不是开关），
所以第三个可以直接排在 `.entries` 里；`flex-wrap:wrap` 是给窄屏兜底的
（390px 一行塞得下，360px 往下掉一行，而不是横向顶出去）。

`/spots/` 与首页的差别只有三处：

1. **HTML** —— 自己的 `<title>` / `description` / og 标签、自己的品牌名；藏掉只对路线
   有意义的控件（区域 / 难度 / 距离 / 亲子涉水 / 排序 / 重置）；图例只留点位那一行；
   脚本**不加载 `routes.geom.js`（gzip 133KB）** —— 这一页没有路线，那 133KB 一字节不花。
   `routes.index.js`（gzip 10KB）则是**要**加载的，就为了左下角「徒步路线」入口上那个
   数字是真的（见下面「两个入口上的数量」）。
2. **app.js 里的分支（共 6 处，都以 `IS_SPOTS` 开头）** —— `filtered()` 返回空、
   `spotHits()` 铺出全部点位（搜索框仍能筛）、计数文案、`renderList` 的空态、
   `geomReady` 放行、开场镜头 `fitAllSpots()`。最后那个是**必须**的：
   `geomReady` 初值看 `window.HIKE_GEOM` 在不在，这一页不加载几何，不特判就永远
   等不到，`bootMap()` 卡在门口、地图根本建不起来。
3. **CSS** —— 只多了一条 `.entries`（左下角那排入口）。入口之间是**跳转**不是开关，
   所以没有反白态那种东西。

### 入口上的数量

`app.js` 会给前两个入口填数量（徒步路线 / 打卡点），**不写死**：

```js
if (entryCntHike && routes.length) entryCntHike.textContent = routes.length;
if (entryCntSpot && spots.length) entryCntSpot.textContent = spots.length;
```

写死的数字一定会撒谎 —— 上线那天写着 4，第二天点位加到 6，页面上还挂着 4。
这就是 `/spots/` 要加载 `routes.index.js` 的唯一理由：10KB 换一个不说谎的数字，划算。

**「云海参考」那个入口没有数量**，因为它不是「有多少条」那种东西 —— 它是一篇说明。
`/yunhai/` 上照样给前两个入口填数（本页自己那 4 行脚本读 `window.HIKE_INDEX` /
`window.SPOT_DATA`，同样不写死）。

**「点位」那个复选框已下架**（2026-09-26）。它和那排入口长得像、做的事却不同
（一个切列表、一个开关图层），并排摆着没人分得清；而且窄屏下 `.map-tools` 整块是
`display:none`，手机上本来就够不到它。现在**地图上点线永远同屏** —— 入口切的只是
「面板看谁」。`state.spotsOn` 恒为 `true`，字段留着：将来真要做「隐藏点位」时还在。

**改 DOM 顺序会踩的坑**：窄屏那条 `.entries{bottom:calc(46% + 24px)}` 好懂，但
`#panel.collapsed ~ .entries{bottom:72px}` 用的是**兄弟选择器** —— `.entries` 必须排在
`#panel` **之后**，中间挪了位置，面板一收起入口就飞回屏幕中间。

   **另有一类坑不在上面三条里：按「页面相对」的资源引用。** 点位照片的路径是相对
   **站根**存的（`spots/photos/x.webp`），在子目录里直接当 `src` 用会多出一层
   （`/spots/spots/photos/…` → 404，且只在入口页现形，首页一切正常）。app.js 用
   `document.currentScript` 算出站根再拼绝对 URL（`sitePath()`），所以**加新入口页
   不用改任何路径代码** —— 但新写的资源引用都得过一遍它。

### `/spots/` 为什么是一条真路径，而不是 hash 深链

微信爬链接时**不发送 hash**。`/#spot=xxx` 在它眼里就是首页，62 个点爬出一个样，
分享卡片也就只能一个样。`/spots/#spot=xxx` 是真实存在的目录，爬虫拿到 200，
卡片才有得改；将来一个点一个 `<title>`，搜索引擎也才收得到。

一条链接两种读法：**爬虫看路径**（拿 `/spots/` 的 meta），**人看 hash**（落在那一个点上）。

### 别急着抽主题框架

**三个例子还是抽不出共性 —— 而且第三个暴露了「入口页」这个词本身有歧义。**
前两个是同一套地图壳换数据（那部分真该抽），第三个是一张内容页（根本不该进这套机制）。
硬要抽就只剩前两个，「抽两个」等于没抽。等玩水 / 赏秋真做出来再回头看 —— 它们跟打卡点
共用 `spots/` 这份源数据，入口页各自的目录另开。（`/spots/` 既是入口页又是源数据
目录只是命名撞车，别把 `spots.json` 挪走。）

## 站点图标怎么来的

同一张图，三份产物。源码是 `favicon.svg`（主图）加 `docs/icons/` 里两个变体：

- `favicon.svg` —— 绿底、白色双峰、右上角一点太阳（跟页面上那个品牌绿点一个色 `#059669`）
- `docs/icons/favicon-16.svg` —— **16px 是重画的，不是缩小的。** 大图缩到 16px 会糊：
  实测太阳糊成一团黄绿、山脊全是半透明过渡色；小尺寸专版把太阳放大、脊线压到半像素上
- `docs/icons/favicon-square.svg` —— 苹果版，**不留圆角**（iOS 自己会切圆角，我们再切
  一道就是双重圆角、四角发黑）

生成过程留在 `tools/` 里了（一次性脚本，不进流水线）：

```bash
cd E:/code/jinhua-hike
NODE_PATH="$LOCALAPPDATA/Temp/jh-hike/node_modules" node tools/render_icons.js   # 需要本机 Chrome
python tools/build_icons.py                                                      # 拼 ICO，需要 Pillow
```

两条都是踩出来的：

1. **渲染前必须把 SVG 的固有 `width/height` 换成 `100%`** —— SVG 带着 `width="64"` 时
   Chrome 就按 64px 画，视口小于 64 截到的是左上角那一块（真踩过：32px 那格画出来
   是半个圆角）。脚本里改完会断言一次，改不掉直接抛。
2. 截图要 `omitBackground`，否则圆角外面糊上白底。

`build_icons.py` 把 16/32/48 三张 PNG 手拼进 ICO 容器（PNG 载荷直接塞，Vista 以后都认），
拼完两头都验：Pillow 能列出三档尺寸、浏览器 `<img>` 能解码出 48x48。

`index.html` 里三个 `<link rel="icon">` 全写上——只留 SVG 的话，按约定讨
`/favicon.ico` 的客户端（老浏览器、部分爬虫、Windows 快捷方式）照样扑空。

## 数据管线

```
gpx/*.gpx  ──build_routes.py──▶  data/routes.{json,geojson}
                                 + routes.index.js + routes.geom.js
```

```bash
python tools/build_routes.py            # 读 gpx/*.gpx，输出 data/
python tools/build_routes.py --src gpx  # 指定来源目录
```

管线**可复现**：GPX 不变，重跑一遍产物字节不变。

### 派生字段来源

这是本 README 的正题——`build_routes.py` 的注释里写着「派生字段的来源都在 README 里写明」。
下表逐条对应代码，**不确定的一律给 null，不猜不编**。

| 字段 | 来源 / 规则 |
|---|---|
| `id` | `"tb_" + TrackId`；无 TrackId 时用路线名把非单词字符换成 `_` |
| `name` | GPX `<extensions><name>`；缺失则用文件名（去扩展名） |
| `region` | 行政区归属，三步法，见下 |
| `region_source` | 上一步实际用了哪条路（说明可信度） |
| `difficulty` | 距离＋累计爬升的**透明规则**，见下 |
| `difficulty_reason` | 上面那条规则的可读文本（UI 里会显示） |
| `family` | 距离 ≤8km 且 爬升 ≤400m 且（用时未知 或 ≤5h）→ `true`，否则 `null` |
| `family_reason` | 规则文本；不满足则 `null` |
| `family_tag` | 描述 / 标注点 / 标签里**正面**出现「亲子·家庭·儿童·遛娃」→ `true`，否则 `null`。同一分句里带否定词（不适合/不宜/勿/禁止/危险…）不算 —— 实测「线路不适合新手和亲子」曾被判成亲子可走 |
| `has_water` | **三态**（2026-10-17 改）：命中「瀑布·溪·涧·水潭·深潭·水源·涉水」→ `true`；**有文字可看**（描述或标注点非空）但没命中 → `false`；描述和标注点都空 → `null`。理由见下 |
| `water_reason` | 命中的关键词（只有 `true` 时才有） |
| `distance_km` | 相邻 trkpt 的大圆距离累加（R = 6371.0088 km），保留 2 位 |
| `ascent_m` / `descent_m` | 累计爬升/下降，**3 m 滞回阈值**滤掉 GPS 高程抖动 |
| `ele_min` / `ele_max` | 所有 trkpt 高程的最小/最大值 |
| `hours` | 优先首末 trkpt 时间戳之差；无时间戳退用扩展 `TimeUsed`（毫秒）；**若它为 0 视为无效，给 null** |
| `pause_hours` | 扩展 `PauseTime`（毫秒） |
| `track_points` | trkpt 原始点数（抽稀前） |
| `waypoints` | `<wpt>` 个数 |
| `geometry_from` | `trk` 或 `rte`——两步路有时导出「路线」而非「轨迹」，见下 |
| `start` / `end` | 首点 / 末点经纬度 |
| `tags` | 扩展 `TrackTags`，按 `,`、`，`、`、`、空白切分 |
| `description` | 扩展 `description` |
| `annotations` | 所有带 name 或 desc 的 `<wpt>`（lon/lat/name/desc/ele/time） |
| `source` | provider = 两步路(2bulu)、track_id、creator、creator_id、app_version、begin_time、原始文件名 |
| `geometry` | LineString，坐标为 `[lon, lat, ele?]`；**RDP 抽稀 eps = 0.00004（≈4 m）** |

### 行政区归属：三步法

`region` 不靠猜，三步依次降级，越靠前越可信：

1. **`PosStartName` 里恰好出现一个县市区名** → 直接采用。这是上传者自己填的，最可信。
   注意它是**自由文本**（形如「金华市义乌市上溪镇五星社村…」），所以用「包含」匹配而非整串相等。
2. **按真实行政边界判定** —— 拿轨迹起点做点在多边形内判断，边界取自阿里云 DataV.GeoAtlas
   的金华市 9 个县市区完整多边形（`tools/data/jinhua_counties.json`）。
   起点判不出来时（GPS 抖动 / 跨市），沿轨迹取 1/4、1/2、3/4、末点**投票取多数**。
3. **退回「离县城中心最近」**，并在 `region_source` 里明确标注是近似。

> ⚠️ **第 2 步有个必须做的坐标转换。** DataV.GeoAtlas 的边界是 **GCJ-02（火星坐标）**，
> 而 GPX 是 **WGS-84**，本地实测两者差约 **560 m**。不转换的话边界附近的点会判到隔壁县：
> 实测 25 条有上传者自报县名的路线，**直接判对 24/25，先转 GCJ 再判 25/25**。
> 所以 `county_of()` 里那步 `_wgs2gcj()` 不是可选优化。

### 难度 / 亲子 / 涉水

**难度**是系统按「距离＋累计爬升」判的，**不是两步路官方评级**（图例里也写明了）：

| 难度 | 条件 | 颜色 |
|---|---|---|
| 休闲 | ≤ 8 km 且爬升 ≤ 400 m | 绿 `#059669` |
| 中等 | ≤ 15 km 且爬升 ≤ 900 m | 橙 `#d97706` |
| 困难 | 距离 > 15 km 或爬升 > 900 m | 红 `#b91c1c` |

**亲子 / 涉水**两条都是布尔标记，数据不足时给 `null`（未知），不硬猜：
亲子可以来自系统判定（距离/爬升/用时）也可以来自文本关键词。

**涉水是三态，不是一个 null 糊过去**（2026-10-17 修；原先是 `true` / `null` 两态）：

| 值 | 含义 | 条数 |
|---|---|---|
| `true` | 描述 / 标注点 / 标签里命中了涉水关键词 | 32 |
| `false` | **有文字可看**（描述或标注点非空），但里面没提到水 | 27 |
| `null` | 描述和标注点**都空** —— 真的无从判断 | 7 |

天条有三条，改这处之前先读：

1. **`false` 不等于「现场没有水」。** 上传者没写，山上的瀑布不会自己消失。
   所以详情页那句话写的是「**没提到**」，不是「没有」——
   `app.js` 的 `waterRow()` 里三个分支的文案都是有意的，别改成一句「无涉水」。
2. **判断「有没有文字可看」时不能算上 `tags`。** tags 里是「徒步 / 爬山 / 外部导入」
   这类分类词，条条都有几个；拿它当依据，`false` 和 `null` 就永远分不开
   （34 个 `null` 会全部变成 `false`，等于没修）。检索面（含 tags）和可判断性
   （不含 tags）是**两个字符串**，`tools/build_routes.py` 和 `app.js` 的
   `parseGpxText` 必须用同一套口径 —— 这两处不同步是这条的老毛病。
3. **检索面那个 `blob` 不许动。** 动了已有条目会整批翻面；改之前先跑一遍
   「原 `true` 的有没有被翻掉」，必须为空。

`app.js` 里那条筛选（`r.has_water !== true` 就排除）**不改** —— 「涉水 / 瀑布」
这个开关要的就是「确定有水」，把 `false` / `null` 一起放进来反而是错的。

### 海拔剖面为什么不单独存

`geometry` 的坐标本身就是 `[lon, lat, ele]`，**前端从几何现算剖面**。
曾经单独存过一份 240 点的抽稀剖面，单条约 1.6 KB gzip —— 等于把高程存了两遍。

有个连带约束：抽稀时**必须强制保留最高点和最低点**。否则前端从几何算出来的剖面峰值
会低于 `ele_max`，两个数字对不上。

### 「轨迹」与「路线」

两步路导出有两种形态：

- `<trk>/<trkpt>`：**轨迹**，带录制时间戳，正常路径。
- `<rte>/<rtept>`：**路线**，没有录制时间（在 App 里合并/拆分多段后导出会走这条）。

没有 trkpt 时回退用 rtept，其余口径（距离 / 爬升 / 难度 / 剖面）完全一致，
但 `geometry_from` 会记成 `rte` 以示区别。另外「路线」类文件里 `TimeUsed` / `PauseTime`
都是 0，**不能当成功耗时**，否则用时显示成 `0 h`。

## 详情页上的导航入口（「怎么去」那排按钮）

起点坐标转成 GCJ-02 后给两个地图入口。有一处 2026-10-17 的改动别改回去：

| 按钮 | 桌面 | 手机 |
|---|---|---|
| 高德导航到起点 | ✅ 落**路径规划页**（能输起点，桌面照样有用） | ✅ 靠 `data-app` 调起高德 App |
| 百度地图打开起点 | **不渲染** | ✅ 调起百度 App，进 App 点一下「导航」 |

**桌面上的百度那条撤掉了。** 理由：`api.map.baidu.com/marker` 只会**标个点**，
而百度网页端的路径规划要 `origin` 给地名或坐标、**没有「我的位置」**
（实测 `origin=我的位置` 被丢进搜索页）—— 它给不出「从当前位置过去」，
摆在那儿就是个名不副实的入口。高德反过来，网页版直接落路径规划页，所以它两边都留。

两个别忘的实现细节：

1. `nav` 那一组是用 `nav.join('')` 拼的 —— 百度那条在桌面上求值成 `null`，
   **不 `.filter(Boolean)`，页面上就会多出一个孤零零的「null」**。
2. 链接里的坐标用的是构建期转好的 `nav_gcj`，不是 `start`。`api.map.baidu.com/marker`
   按 GCJ-02 理解坐标，喂 WGS-84 会原样透传、落点偏约 560 m；老数据没这字段时退回
   `start`，至少不会拼出一个 `undefined` 的链接。

## 自查脚本

都是 Python 标准库，无需依赖。

```bash
python tools/check_dupes.py             # 导入前体检：找重复/疑似重复的 GPX
python tools/check_gpx_manifest.py      # 校验 gpx/ 原始字节，不一致则退出码 1
python tools/check_gpx_manifest.py --write   # 确认改动后，按当前 gpx/ 重写清单
python tools/check_gpx_manifest.py --quiet   # 只报问题（build_routes.py 内部会调）
```

**`check_dupes.py`** 做五类检查：① 文件内容完全相同；② TrackId 相同；③ 路线名相同；
④ 几何形状高度重合（沿路径等距取 40 点，50 m 容差，双向重合 ≥ 80%）；
⑤ 与 `data/routes.json` 里已上线的路线比对。明细写到 `data/_scan.json`（自测产物，不入库）。

## GPX 原始字节为什么不能碰

详情页**不再提供「下载原始 GPX」**：原始 GPX 是两步路用户上传的作品，本站只做整理展示，
主动分发文件是越界的那一步 —— 是否分发是上传者的处置权。

但仓库里那份原始字节仍是全站的基准：页面上的每个数字（距离、爬升、海拔剖面、标注点）
都由它算出来。三个坑：

1. 本机 `core.autocrlf=true`，git 会把 GPX 的 CRLF 压成 LF。实测「北山第一瀑石佛大盘尖.gpx」
   工作区 169314 字节、仓库里只有 164150 —— 差 5164，正好是 CRLF 的个数。
   **构建照样成功**，光看「跑通了」根本发现不了。
2. 所以 `.gitattributes` 里写了 `*.gpx -text`，**禁止一切行尾转换，别删它**。
3. `gpx/MANIFEST.json` 记录当前全部 GPX 的 sha256 与字节数（现在 80 个）；`build_routes.py` 收尾时会自动
   跑一次校验（quiet 模式），不一致就提示。清单**刻意不放时间戳** —— 只有内容真变了 diff 才动。

另注：站点发布的是整个仓库，`gpx/` 也在发布范围内。**因此"删掉按钮"并不等于"文件不可达"**，
它只是不再主动指路。要真正不公开，得把源数据移出发布范围 —— 那是另一件事，别以为改个 UI 就到头了。

## 撤下通道

站上摆的是别人上传的作品，所以得给出「我不想被摆」的出口。面板底部常驻一行：

```
版权归上传者所有 · 撤下自己的轨迹请邮件 ijinhua2026@163.com
```

`mailto:` 链接带好主题「请求撤下轨迹」，点一下就能写。**详情页末尾那段版权说明里也再写一遍**
—— 上传者多半是顺着某条路线的分享链接进来的，人站在详情页上，出口就得在那儿，
不能指望他先回列表去翻页脚。

- **为什么放面板底部、不挂图例旁边**：窄屏 `@media (max-width:900px)` 里 `.legend{display:none}`，
  跟着图例走手机上就看不见了；放地图上又挡底图。面板底部是宽窄屏都露脸、又不占地的地方。
- 窄屏把面板收成 48px 时这行一起藏（`#panel.collapsed .panel-foot{display:none}`），
  否则那点字会被 `overflow:hidden` 切一半。
- 文案压到一行（32px 高）：面板宽 378px、手机上 366px，
  「版权归轨迹上传者所有。想撤下自己的轨迹，发邮件到 …」这类客套句子必折成两行、白吃 16px。
- **这一行只保证「联系得上」，不等于「撤得下来」。** 真撤下要动 `gpx/` 里的源文件，
  再跑一遍 `check_gpx_manifest.py --write` → `build_routes.py` → 推上去
  （GitHub Pages 的缓存最长 10 分钟才刷）。就是「新增一条路线」的反向操作。
- **撤下之后，老分享链接必须还活着**：`#route=<已撤下的 id>` 会走 `applyHash()` → `toast()`
  说一句「这条路线不在站里了」。这条路径 64 条数据时从没被走到过，第一次删才暴露一个 TDZ 炸点
  （`toast()` 用的 `let tt` 原先声明在文件下半篇 → `ReferenceError` → **整个模块停摆**：
  地图不建、`window.__hike` 都没挂上，只剩一张列表戳在那儿）。`tt` 已上移到文件顶部。
  **规矩**：凡是模块初始化时会走到的函数，它碰的模块级变量都得声明在文件上方；删路线后
  要专门拿老深链开一次页面，断言 `window.__hike` 存在且地图建起来了 ——
  「模块半路死掉」和「功能没被触发」看起来一样。

### 撤下之后又拿新轨迹顶上：老 id 的去向表

撤下一条、再用一条新导出的轨迹替换它（2026-09-29：`tb_66435210` 兰溪芝堰飞桥顶环线 →
`tb_90494173` 兰溪飞桥顶，同一座山、同一条起点的另一版轨迹），当年的分享链接不能就此作废 ——
别人微信里那条 `#route=tb_66435210` 还得能打开。

```
tools/data/route-aliases.json  ──build_routes.py──▶  data/routes.index.js 的 aliases 字段
                                                     ──app.js 的 applyHash() 查一次
```

- 表是手写的、极小的：`{"aliases": {"<已不在站的 id>": "<顶上来的 id>"}}`。
- **构建期双向校验，不合就报错退出**：老 id 若还在站上（说明根本没撤下，表里留着是谎话）、
  或新 id 不在站上（指向空气），`build_routes.py` 都不写产物。手滑的 id 不会悄悄变成死链。
- 前端只在 `applyHash()` 里查一次，随后 `select()` 末尾的 `syncHash()` 会把地址栏换成新 id ——
  用户看到的是顶上来的那条轨迹，**复制到的也是新链接**，旧 id 自然退场。有去向了就不弹 toast，
  链接本来就是给「同一个地方」的；**只有真的谁也不认识那个 id 时，才说「这条路线不在站里了」**。
- 别删表里的条目：删掉就等于宣告当年的分享链接作废。表要跟着 `routes.index.js` 一起发 ——
  晚一步到就等于老链接先撞一次死链，所以它写在 index 里，不另开文件。
- 取 `ALIASES` 一律写成 `(window.HIKE_INDEX || {}).aliases || {}` 这种能退化的取法。
  `/spots/` 现在也加载 `routes.index.js`（为了入口上的数量），但**别依赖它一定在** ——
  哪天有人为了省那 10KB 把它去掉，搜索框开屏就 ReferenceError。

## 点位：自己打点，跟两步路那批数据分开

徒步路线来自两步路用户上传的 GPX；**点位是本站自己实地打的点**，两套数据、两条管线，
互不参与对方的筛选。地图右上角那个「点位」开关是它们唯一的总闸。

```
spots/spots.json + spots/photos/  ──build_spots.py──▶  data/spots.js + data/spots.geojson
```

**机器只校验，不替你选点** —— 坐标必须人手填，并且写清来源与精度。这条规矩从徒步那边
沿用过来，`build_spots.py` 校验不过就退出码 1、不写产物。

```bash
python tools/build_spots.py               # 校验 + 生成
python tools/build_spots.py --check-only  # 只看校验结果
```

**搜索框能搜到点位**（2026-09 起）：输入关键词时，命中的点位在列表**顶部单列一段「点位」**，
下面才是路线（两段都出现时各自挂个小标签）。三条界线，写在这儿免得日后糊涂：

1. **只认搜索框里的关键词**，不认区域/难度/距离那几个 chip —— 那几把尺子是量路线的
   （里程、爬升），点位没有这些，硬套只会得出莫名其妙的结果。
2. **「点位」那个开关关着时不出结果**。开关是显式的，关了就是「不看点位」，搜索结果不该
   比地图多出用户明说不想看的东西（点开一个地图上根本没画出来的点，更怪）。这种时候
   空结果里会写明「点位里有 N 个匹配，但右上角的『点位』开关关着」，免得「搜了没反应」查不出原因。
3. **没输关键词就不列点位**。这个列表的本义是「路线列表」，点位是搜出来的、不是铺出来的 ——
   六十条路线底下再挂三个点，那个「60 / 60 条路线」的头也就没法读了。

`ensureVisible()` 也跟着认点位了：搜索只命中点位时（比如「比耶」），若它不在视野里，
镜头会给过去（`maxZoom` 卡 14，跟 `fitToSpot` 一个尺度）；已经在视野里就不动 ——
这条老规矩没变。

### 一个点长这样

```json
{
  "id": "shuanglong-shuishan",          // 小写字母/数字/连字符，稳定不改
  "name": "双龙洞外那片水杉",
  "kind": "打卡点",                      // 类目，见 build_spots.py 的 KINDS（目前只有「打卡点」一种）
  "region": "婺城区",
  "lon": 119.62123, "lat": 29.13891,     // WGS-84，手标
  "coord_src": "Google Earth 手标",      // 坐标哪来的，必须写
  "coord_acc_m": 20,                     // 精度（米），必须写
  "intro": "秋天这里的红水杉很漂亮，沿路一整排，下午三四点斜光最好看。",
  "best_from": "11-中", "best_to": "12-上",   // 最佳观赏期，按旬
  "season_note": "2025 年偏暖，比往年晚一周",  // 今年的实际情况，可空
  "verified_at": "2025-11-23",           // 最后一次亲眼确认
  "access": "免费；车停路边空地，往里走 5 分钟",
  "tags": ["免费", "开车可达"],
  "photos": [
    {
      "file": "shuanglong-01.webp",      // 只写文件名，实际在 spots/photos/
      "caption": "11 月下旬，下午三点左右",
      "shot_at": "2025-11-23",
      "credit": null,                    // null＝本站自摄（见下）
      "credit_url": null,
      "license": null
    }
  ]
}
```

### 时间轴按「旬」——这是赏秋图的骨头

`best_from` / `best_to` 写「11-中」这种形式（月-上/中/下）。详情页和悬停气泡会根据
**今天的旬**算出一句话：还在等 / 正是时候 / 刚过去 / 今年这季已过。

不写时间，这就是一堆钉子：用户十月打开和十二月打开看到的一样。写了时间，它才回答
「现在该去哪儿」——而这一句别人抄不走，因为他们不会年年去更新。

代价也说清楚：**这是长期的债**。银杏黄得早晚年年不同，每年秋天得回来更新一次
`season_note` 和 `verified_at`。

### 「NEW」标记：只认 git 首次提交，不认手填

列表卡片和详情页标题上的红色 `NEW`，基准是 `data/spots.js` 里那条 `added_at`
（这条点位**第一次进仓库**的日期）。它是 `build_spots.py` 在构建期从 git 历史里取的：

```bash
git log --format=%ad --date=short -S '"id": "lunvhu"' -- spots/spots.json   # 取最早一条
```

三条口径，别改歪：

1. **不让人手填。** 加了点忘填、或者顺手把打卡日期当添加日期填进去，立刻失真，
   而产物上看不出来。git 的首次提交时间是硬证据，谁都能自己敲上面那条命令复核。
2. **不烧成布尔值。** 产物里只有 `added_at`，前端的 `isNew()` 拿今天减它，超过
   `NEW_DAYS`（`app.js` 顶部，现在 30）就不亮。写了 `is_new: true`，「新」就会永远新下去，
   还得有人记得回来关。
3. **按日历天比，不按毫秒比。** 毫秒口径下，昨天零点前加的点位到今天 20 点已经超过
   30×24 小时，第 30 天当天就不亮了 —— 人说的「30 天」不是这个意思。
   实测边界：今天 / 1 天 / 29 天 / 30 天都亮，31 天起不亮；`added_at` 缺失或格式错也不亮。

拿不到 git 历史（导出成 zip 交给别人跑）时不编日期：`added_at` 为 `null`、不亮 NEW，
构建照样成功，只在输出里提醒一句。**宁可不显示，也不给一个假日期。**

范围只有点位，路线卡片上没有这枚标记 —— 那是另一套数据（两步路 GPX），没开口子。

**列表顺序跟它配套：最近加的排最前。** `build_spots.py` 收尾按 `added_at` 倒序排（同一天按
名字），原先那套「按最佳观赏期的旬排」撤了 —— 那套逻辑下刚加的点沉在中段，NEW 徽标等于白挂。
缺 `added_at` 的一律排最后：算不出日期，不等于它是最新的。

顺序在**构建期**定一次，前端照读 `spots` 数组，不再排第二遍 —— 两处各排一遍，早晚对不上。

### 图片与版权

- 图放 `spots/photos/`，**WebP、宽 1200、单张 400 KB 以内**（超过了脚本会提醒）。
  **用 `tools/prep_photos.py` 压，别手动压** —— 它顺带按 EXIF 转正（手机竖拍不转正会躺倒）、
  丢掉含 GPS 的 EXIF（站点已公开点位，没必要再交出每次拍摄的精确坐标）、宽度只缩不放。
  手动压必忘后两件。输出名是 `<前缀>-01.webp`，直接填进 `photos[].file`。
  详情页挂了 `loading="lazy"`，别让列表把图都拉下来。
- **画面中部偏下会打一枚 `ijinhua.com` 水印**：水平居中，文字中心落在**距底边 1/4 图高**
  处（= 图高的 3/4，改位置就改 `prep_photos.py` 的 `WM_Y_RATIO`）。缩完尺寸之后打，
  字号跟最终宽度走；不想要加 `--no-watermark`。理由很实在：图一旦离开这个站就没头没尾了，
  被人存下来再转发，谁也认不出是哪来的。（原先贴在右下角，2026-09-24 挪到中下。）
- **照片在详情页有高度上限**：宽屏 `max-height:46vh`、窄屏 `34vh`（`style.css` 的 `.shot`）。
  竖幅图会被限高、宽度跟着收窄并居中 —— 面板宽 376px、手机 364px，一张 1200×2133 的竖图
  不限高就是 611px 高（占面板 92.7%），手机上更是面板高的 1.9 倍，光看图就得滚两屏。
  限完：宽屏占 64%、窄屏 93%，简介不用滚（宽屏）或滚一点点（手机）就看得见。
  `figure.shot` 用 `width:fit-content` 收成**跟图同宽**再居中，署名行因此贴着图的左右边缘，
  不会出现「图居中、字左对齐」两套基准线。**横幅图不受影响，照旧撑满内容宽。**
- **`credit` 为 `null` 就是「本站自摄」**，详情页会写「本站自摄」。
- 别人的图**必须**同时填 `credit`（摄影者）和 `license`（授权方式），脚本会卡住不放。
  建议再填 `credit_url` 链回原帖。**没有授权就别用** —— 这个站自己的版权声明才立得住。

### 加一个点的流程

**先从 `spots/inbox/` 认准是哪张原图**，别拿最上面那张 —— 那个目录是累积的（gitignore，旧图不自动清），
常同时躺着前几个点用过的照片。文件名里的时间（`微信图片_<YYYYMMDDHHMMSS>`）对上「打卡时间」，
再拿已有 `spots/photos/*.webp` 的尺寸反推核对一次（`prep_photos` 只缩宽到 1200，`1200*H/W` 应吻合：
2296x4080 → 1200x2132）。两条都合再动手。

```bash
# 1. 到现场，拍照，用 Google Earth 取 WGS-84 坐标（记下精度）
# 2. 图片压成 WebP、宽 1200，丢进 spots/photos/
python tools/prep_photos.py --prefix shuanglong 原图1.jpg 原图2.jpg
# 3. 往 spots/spots.json 里加一条（region 别拍脑袋：county_of(lon,lat) 算，顺手量离县界的距离）
# 4. python tools/build_spots.py     # 校验通过才生成 data/spots.js
# 5. 本地 serve.bat 看一眼（首页 + /spots/ + /yunhai/ 三页都要看），提交并推上线
```

## 新增一条路线

```bash
# 1. 两步路 App 导出 GPX，丢进 gpx/
# 2. 先体检，别让重复的混进去
python tools/check_dupes.py
# 3. 重新构建 data/
python tools/build_routes.py
# 4. 确认原始字节是有意改动后，更新清单
python tools/check_gpx_manifest.py --write
# 5. 本地 serve.bat 看一眼，提交
```

