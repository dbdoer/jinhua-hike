/* =========================================================================
   金华徒步路线
   数据：两步路(2bulu)导出的 GPX -> tools/build_routes.py
         -> data/routes.index.js（列表元数据）+ data/routes.geom.js（几何）
   底图：OpenFreeMap(免费无 key) / OpenTopoMap(等高线) / 卫星影像
   点位：spots/spots.json（人工打点）-> tools/build_spots.py -> data/spots.js
   ========================================================================= */
'use strict';

/* 主题：一个仓、一套壳、多个入口页。
   入口页在自己的 <body> 上挂一个 class 声明身份，这里**只读不猜** —— 静态站没有
   服务端路由，让 HTML 自己说话最省事，也不会某处漏改就错主题。
   目前两个：hike（首页 /，徒步路线）、spots（/spots/，打卡点）。
   只抽到「够用」为止：两个例子抽不出共性，别急着包成主题框架。 */
const THEME = document.body.classList.contains('theme-spots') ? 'spots' : 'hike';
const IS_SPOTS = THEME === 'spots';

const DIFF_COLOR = { '休闲': '#059669', '中等': '#d97706', '困难': '#b91c1c' };
const JINHUA = {
  center: [119.72, 29.13],
  zoom: 9,
  // 金华市范围，留一点余量，防止用户把地图拖到天涯海角
  bounds: [[119.05, 28.42], [120.98, 29.82]],
};

/* 点位：本站自己实地打的位置，跟两步路那批路线是两回事。
   源数据在 spots/spots.json（人工维护、坐标手标、机器只校验），
   走 tools/build_spots.py 生成 data/spots.js —— 也用 <script> 加载，file:// 能跑。 */
/* 类别配色。跟 tools/build_spots.py 的 KINDS 是同一张表的两份抄写 ——
   加一个类目，两边都得加，不然图例和卡片上那颗点会退到兜底色。 */
/* 点位只有一个类目：「打卡点」。2026-09-24 站主把瀑布 / 事件点 / 荷花几个类目全并掉了
   —— 图例上从此就一种颜色，不再是一排小色块。颜色沿用原来比耶树那颗深绿 #15803d。
   KIND_COLOR 仍与 tools/build_spots.py 的 KINDS 成对（那边校验、这边上色），
   将来要再分类目，先按老办法量色相找空档，再把两张表一起加。
   旧办法留档：把所有圆点类颜色转 HSL 排序，看最大空档、在空档中间选色 —— 当年
   「打卡点」就是这么挑出来的（色相 142°，落在油菜花 85° 与瀑布 193° 之间那个 108° 空档）。 */
const SPOT_COLOR = '#15803d';
const KIND_COLOR = { '打卡点': SPOT_COLOR };
/* 「新」标记的时长。基准是 data/spots.js 里的 added_at（构建期从 git 首次提交取到的日期），
   前端拿今天减它现算 —— 不烧死布尔值，否则「新」会永远新下去，还得有人记得回来关。
   常量必须声明在文件上方：模块初始化时 refresh() -> renderList() -> spotCardHTML() 就会读它。 */
const NEW_DAYS = 30;
const spots = ((window.SPOT_DATA || {}).spots || []).slice();

/* 站根。点位照片的路径（p.src）是相对**站根**存的（`spots/photos/…`），而子目录
   入口页下按页面相对解析会多出一层 —— /spots/ 里的 `<img src="spots/photos/x.webp">`
   会去要 /spots/spots/photos/x.webp，404（2026-09-26 就这么炸的）。
   所以不猜、也不写死层数：按 app.js 自己的实际地址算出站根，再拼成绝对 URL。
   首页 /、子页 /spots/、将来的 /water/、github.io 子路径、甚至 file:// 双击，
   全都不用改代码。
   `document.currentScript` 只在脚本执行期可读，所以这个 const 必须在文件顶层，
   别挪进任何回调/函数里 —— 挪进去它就成了 null，退回兜底分支。 */
const SITE_ROOT = (() => {
  const el = document.currentScript || document.querySelector('script[src*="app.js"]');
  try { return (el && el.src) ? new URL('.', el.src).href : ''; } catch (e) { return ''; }
})();
function sitePath(rel) {
  if (!SITE_ROOT) return rel;                 // 算不出站根就退回老办法（首页本来也是对的）
  try { return new URL(rel, SITE_ROOT).href; } catch (e) { return rel; }
}

/* 旬的刻度。**必须声明在这里**（文件上方），不能跟 seasonText 那几个函数放在一起：
   下面 `refresh()` 是在模块初始化时就调用的，refresh → seasonText → segText 会读它，
   而那时文件后半段的 const 还处在 TDZ 里 —— 只要有条数据填了最佳观赏期，
   整个页面会以「Cannot access 'SEG_LABEL' before initialization」直接停摆（真炸过，
   2026-09-21 加水门瀑布的时间轴时炸的：地图根本建不起来）。
   函数声明会提升，const 不会，所以函数放哪儿都行，这份表不行。 */
const SEG_LABEL = ['上旬', '中旬', '下旬'];

/* toast 的定时器句柄。**同样必须声明在文件上方**：`applyHash()` 是模块初始化时就跑的，
   而在 hash 里那条路线已被撤下时，它会调 `toast()` 说一句「这条路线不在站里了」——
   toast 里的 `tt` 那时还在下半篇的 TDZ 里，一读就 ReferenceError。真炸过
   （2026-09-28 头一次删路线，老分享链接一打开：整个模块停摆 —— 地图不建、
   `window.__hike` 都没挂上，只剩一张 63 条的列表孤零零戳在那儿）。
   教训跟 SEG_LABEL 那条是同一个：**凡是初始化路径上会走到的函数，它碰的变量都得在文件上方声明**。 */
let tt = null;

/* 列表只要元数据（routes.index.js，~20KB）；几何（routes.geom.js，~130KB）
   晚一步到，到了再挂上去 —— 首屏不必等它，反正地图本来也得等 maplibre。 */
let routes = ((window.HIKE_INDEX || {}).routes || []).slice();

/* 老链接的去向表（老 id -> 现役 id）：某条路线撤下、又被新轨迹顶上时，当年分享出去的
   `#route=<老 id>` 还得好使。表由 tools/data/route-aliases.json 在构建期生成，
   跟着 index 一起到（见 build_routes.py）。同样声明在文件顶部 —— `applyHash()` 是模块
   初始化时就跑的（2026-09-28 就是在这条路径上撞过一次 TDZ）。 */
const ALIASES = (window.HIKE_INDEX || {}).aliases || {};

function attachGeometry() {
  const g = window.HIKE_GEOM;
  if (!g) return;
  routes.forEach(r => {
    const it = g[r.id];
    if (it) { r.geometry = it.geometry; r.annotations = it.annotations || []; }
  });
  // 几何（~130KB）比列表晚好几秒，用户完全可能在它到之前就点开了一条路线 —— 那时
  // 渲染出来的是「0 个上传者标注点」「这条轨迹没有标注点」，剖面也是空的。
  // 几何一到就得把已经打开的那页重画一遍，否则用户盯着一个假的空详情，等多久都不变。
  // 位置在 attachGeometry 里而不是 __onGeomReady 里：几何先到、maplibre 后到时，
  // 真正把几何挂上去的是这里（bootMap 要两样齐了才跑）。renderDetail 自己重新绑
  // 事件，重复调用是安全的。
  if (state.selected) {
    const box = document.getElementById('detail');
    const r = routes.find(x => x.id === state.selected);
    if (box && !box.hidden && r) {
      const keepScroll = box.scrollTop;   // 别把正在读的人弹回页首
      renderDetail(r);
      box.scrollTop = keepScroll;
    }
  }
}
const state = {
  regions: new Set(), diffs: new Set(),
  family: false, water: false, wpt: true,
  dist: 'all', q: '', sort: 'distance',
  selected: null, base: 'liberty',
  spotsOn: true, spotSel: null,
};

/* --------------------------- 分享 / 深链 ---------------------------
   静态站没有服务端路由，深链只能走 hash：#route=tb_83107473 / #spot=shuanglong。
   用 hash 而不是查询串，是因为它不改路径 —— GitHub Pages 不会去找一个不存在的
   文件，file:// 双击打开时也一样能用。id 只含 [a-z0-9_-]，不用转义。

   分享出去的就是「当前这一页」：好友打开，直接落到那条路线 / 那个点的详情。 */
const SHARE_RE = /^(route|spot)=([A-Za-z0-9_-]+)$/;

function shareUrl() {
  const base = location.href.split('#')[0];
  if (state.selected) return base + '#route=' + state.selected;
  if (state.spotSel) return base + '#spot=' + state.spotSel;
  return base;
}

/* 地址栏跟着当前详情走。用 replaceState 而不是 pushState：这个站自己有
   「返回列表」，不必再往浏览器历史里塞一堆中间态。file:// 下 replaceState
   可能被拒，那就安静地不做 —— 地址栏不好看，远不如页面崩掉严重。 */
function syncHash() {
  try {
    const url = shareUrl();
    if (location.href !== url) history.replaceState(null, '', url);
  } catch (_) { /* 不值得为地址栏报错 */ }
}

/* 好友点开链接时，把详情直接摆出来。 */
function applyHash() {
  const m = SHARE_RE.exec((location.hash || '').slice(1));
  if (!m) {
    // hash 没了（点了后退、或手动删了）：回到列表，别留个没人认领的详情
    if (state.selected || state.spotSel) backToList();
    return false;
  }
  const id = m[2];
  if (m[1] === 'route') {
    // 老 id 有去向就先换成现役 id。不额外弹提示：链接本来就是给「同一个地方」的，
    // 而且 select() 末尾的 syncHash() 会把地址栏一并换成新链接 —— 用户看到的是
    // 那条顶上来的轨迹，复制到的也是它的链接，旧 id 就此退场。
    const cur = ALIASES[id] || id;
    if (!routes.some(x => x.id === cur)) { toast('这条路线不在站里了，可能已被撤下'); return false; }
    if (state.selected !== cur) select(cur);
    return true;
  }
  if (!spots.some(x => x.id === id)) { toast('这个点位不在站里了'); return false; }
  if (state.spotSel !== id) selectSpot(id);
  return true;
}

/* 分享时带上一句话，好友在聊天窗口里就能看出这是什么，不用点开才知道。 */
function shareTitle() {
  if (state.selected) {
    const r = routes.find(x => x.id === state.selected);
    if (r) return r.name + '（' + r.distance_km + ' km · 爬升 ' + r.ascent_m + ' m · '
      + r.difficulty + '）· 金华徒步路线';
  }
  if (state.spotSel) {
    const s = spots.find(x => x.id === state.spotSel);
    if (s) return s.name + '（' + s.region + '）· ' + (IS_SPOTS ? '金华打卡地图' : '金华点位');
  }
  return IS_SPOTS ? '金华打卡地图' : '金华徒步路线';
}

/* 是不是真·触摸设备。桌面 Chrome/Edge 上 navigator.share 也是 function（那是 Windows
   的系统分享面板），但那个面板弹不出来时 Chrome 抛的**也是** AbortError（实测文案
   "Share failed"）—— 而 AbortError 在我们这里原本等于「用户自己取消了，别唠叨」，
   于是点分享屏幕上什么都不发生，用户只能报「点了没反应」。
   实测（Chrome 153 / Windows / 线上）：
     navigator.share → function；调一次 → reject AbortError / Share failed；toast 没出。
   桌面要的本来也不是系统面板，是一串能粘进微信的链接。 */
function isTouchDevice() {
  return (navigator.maxTouchPoints || 0) > 0 && window.matchMedia('(pointer: coarse)').matches;
}

/* 手机上优先叫出系统分享面板（微信、钉钉、短信都在里面），桌面直接复制链接。 */
async function doShare() {
  const url = shareUrl(), title = shareTitle();
  track('分享', state.spotSel ? '点位' : '路线', title);
  if (navigator.share && isTouchDevice()) {
    try { await navigator.share({ title, text: title, url }); return; }
    catch (e) {
      if (e && e.name === 'AbortError') return;   // 触摸设备上，这确实是用户按了取消
      /* 其他原因失败就往下走，退回复制 */
    }
  }
  copy(url);
}

/* 分享按钮用事件委托装一次。详情面板每次渲染都把 DOM 重建一遍，给按钮逐个绑
   既啰嗦、又容易在「路线 / 点位」两套渲染里漏掉一个。 */
document.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('[data-share]') : null;
  if (b) { e.preventDefault(); doShare(); }
});

let lastRegionSig = '';

/* ------------------------- 导入 GPX：入口已下线 -------------------------
   站点上不再有任何「导入」入口 —— 按钮、文件选择、拖放蒙层全部去掉。
   导进来的路线只活在浏览器内存里，刷新即消失、不上传、别人看不到。摆着那么
   一个按钮，用户会以为站点能上传自己的轨迹，误会大于用途。

   解析与导入的实现（importFiles / parseGpxText）保留在下面，没删：将来真要给
   用户上传能力，得接后端（Worker 持 token 把 GPX 提到仓库、触发重建），
   到时候把入口重新接上这两个函数就行。 */

/* ----------------------------- 地图 -----------------------------
   建图推迟到 initMap()：列表不依赖地图，得先让它出来。maplibre 有 ~250KB，
   比列表数据重得多 —— 原先两者一起 gate 在 map 的 load 事件上，等于白等。 */
let map = null;
/* map 有值 ≠ 地图能用：`new maplibregl.Map()` 那一刻 map 就非空了，而 routes / ends /
   annos / spots 四个 source 与全部图层是 style.load 回调（onStyleReady）里才加的 ——
   中间隔着整份底图 style 的下载（实测快网络 ~650ms，弱网更长）。
   这段窗口里点筛选 chip / 点卡片 / 敲搜索 / 点重置，全在 refresh() 的
   map.getSource('routes').setData 上抛 TypeError，而点亮 chip、重画列表的代码都排在它后面
   → 用户看到的是「点了毫无反应，chip 都不点亮」，控制台一条 pageerror。
   所以判据用 mapReady，不要用 map。 */
let mapReady = false;

const emptyFC = { type: 'FeatureCollection', features: [] };

/* 默认底图（openfreemap 的 liberty）在境内实测会 TLS 断连。样式拉不回来时
   style.load 不触发，而列表、筛选、交互全挂在初始化里 —— 整个页面跟着瘫掉，
   不只是地图空白。所以留一条兜底：超时就换成纯栅格样式，照常初始化。 */
const FALLBACK_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef2f5' } }],
};
const FALLBACK_AFTER_MS = 6000;
let inited = false;
let fallbackTimer = null;

function applyBase() {
  if (!inited) return;  // 图层还没加，onStyleReady 里会统一应用一次
  map.setLayoutProperty('base-topo', 'visibility', state.base === 'topo' ? 'visible' : 'none');
  map.setLayoutProperty('base-sat', 'visibility', state.base === 'sat' ? 'visible' : 'none');
  const onRaster = state.base !== 'liberty';
  // 栅格底图压在矢量之上，路线加一点不透明度更容易看清
  map.setPaintProperty('route-line', 'line-opacity', onRaster ? 0.95 : 0.92);
  map.setPaintProperty('route-sel', 'line-opacity', onRaster ? 0.9 : 0.85);
  document.querySelectorAll('#base-switch button')
    .forEach(x => x.classList.toggle('on', x.dataset.base === state.base));
}

// 用 style.load 而不是 load：setStyle 之后 load 不会再触发，style.load 会
function onStyleReady() {
  if (inited) return;
  inited = true;
  clearTimeout(fallbackTimer);

  // 1) 备选底图（放在最底层，用 visibility 切换；矢量底图会被它们盖住）
  map.addSource('topo', {
    type: 'raster', tileSize: 256, maxzoom: 17,
    tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
    attribution: '© OpenStreetMap contributors · 样式 © OpenTopoMap (CC-BY-SA)',
  });
  map.addSource('sat', {
    type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  });
  map.addLayer({ id: 'base-topo', type: 'raster', source: 'topo', layout: { visibility: 'none' } });
  map.addLayer({ id: 'base-sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } });

  // 2) 路线
  // 字号栈必须跟着当前底图样式走，否则 MapLibre 会用默认的 Open Sans/Arial Unicode MS，
  // OpenFreeMap 上没有这两个字体，中文标注直接 404 不显示
  const FONT = ((map.getStyle().layers.find(l => l.layout && l.layout['text-font']) || {}).layout || {})['text-font']
    || ['Noto Sans Regular'];

  map.addSource('routes', { type: 'geojson', data: emptyFC, promoteId: 'id' });
  map.addSource('ends', { type: 'geojson', data: emptyFC, promoteId: 'id' });
  map.addSource('annos', { type: 'geojson', data: emptyFC, promoteId: 'id' });
  map.addSource('sel', { type: 'geojson', data: emptyFC });

  map.addLayer({
    id: 'route-line', type: 'line', source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'difficulty'], '休闲', DIFF_COLOR['休闲'], '中等', DIFF_COLOR['中等'], '困难', DIFF_COLOR['困难'], '#64748b'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.2, 12, 3.6, 16, 6],
      'line-opacity': 0.92,
    },
  });
  map.addLayer({
    id: 'route-hover', type: 'line', source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#0f172a', 'line-width': 9, 'line-opacity': 0.22 },
    filter: ['==', ['get', 'id'], '__none__'],
  });
  map.addLayer({
    id: 'route-sel', type: 'line', source: 'sel',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.85 },
  });
  map.addLayer({
    id: 'route-label', type: 'symbol', source: 'routes', minzoom: 10.5,
    layout: {
      'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12,
      'text-offset': [0, -0.9], 'text-anchor': 'bottom', 'text-allow-overlap': false,
    },
    paint: { 'text-color': '#0f172a', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });

  // 3) 起终点 & 沿途标注
  map.addLayer({
    id: 'end-dot', type: 'circle', source: 'ends',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 14, 8],
      'circle-color': ['match', ['get', 'role'], 'start', '#0284c7', '#0f172a'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: 'anno-dot', type: 'circle', source: 'annos',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3.5, 16, 7],
      'circle-color': '#7c3aed', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.6,
      'circle-opacity': 0.95,
    },
  });

  // 4) 点位。它是独立的点图层，不参与路线的筛选，也不进左侧列表
  map.addSource('spots', { type: 'geojson', data: emptyFC, promoteId: 'id' });
  map.addSource('spotSel', { type: 'geojson', data: emptyFC });
  map.addLayer({
    id: 'spot-halo', type: 'circle', source: 'spotSel',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 14, 16, 22],
      'circle-color': '#fff', 'circle-opacity': .9,
    },
  });
  map.addLayer({
    id: 'spot-dot', type: 'circle', source: 'spots',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 13, 8, 16, 11],
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: 'spot-label', type: 'symbol', source: 'spots', minzoom: 10.5,
    layout: {
      'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12,
      'text-offset': [0, -1.15], 'text-anchor': 'bottom', 'text-allow-overlap': false,
    },
    paint: { 'text-color': '#7c2d12', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });

  // 图层齐了才放行 refresh()/select() 里那些 setData。这一行必须在所有 addSource /
  // addLayer 之后 —— 放在上面任何位置都等于没修（见 mapReady 的注释）。
  mapReady = true;

  applyBase();
  bindMapEvents();
  buildFilterChips();
  layoutPanel();
  refresh();
  // 收尾再画一次选中高亮。高亮的 source（sel / spotSel）就是在这段 load 回调里建的，
  // 比 bootMap 里那次调用晚 —— 早一步调就是对着还不存在的 source 写 setData。
  paintSelection();
}

function initMap() {
  if (map) return;
  map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: JINHUA.center,
    zoom: JINHUA.zoom,
    maxBounds: JINHUA.bounds,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-right');
  map.on('style.load', onStyleReady);

  fallbackTimer = setTimeout(() => {
    if (inited) return;
    state.base = 'topo';
    const libBtn = document.querySelector('#base-switch button[data-base="liberty"]');
    if (libBtn) { libBtn.disabled = true; libBtn.title = '默认底图加载失败，已切到备用底图'; }
    toast('默认底图加载超时，已切到备用底图');
    try {
      map.setStyle(FALLBACK_STYLE);
    } catch (_) {
      onStyleReady();
    }
  }, FALLBACK_AFTER_MS);
}
/* 地图要两样齐了才建：maplibre 本体 + 几何数据。两个都是 async 拉的，先后随意。 */
/* 打卡点那一页不加载 routes.geom.js（~115KB，那里根本没有路线），几何永远等不到 ——
   这个主题直接放行，否则 bootMap() 会一直卡在门口，地图根本建不起来（会踩，已防）。 */
let geomReady = IS_SPOTS || typeof window.HIKE_GEOM !== 'undefined';
/* 选中的高亮（路线是加亮的那条线，点位是那圈白光圈）。
   抽成一个函数，因为深链冷启动要走第二遍：带 #route= / #spot= 进来时，
   select()/selectSpot() 早就跑过了 —— 那时 map 还是 null，`if (map)` 把 setData
   全挡掉了。bootMap 只补了镜头，于是好友点开链接看到的是一条没有高亮的线、
   或一朵没有光圈的钉子。镜头和高亮都得补，别再各补一半。 */
function paintSelection() {
  if (!map) return;
  // source 是 map 自己的 load 回调里加的，早于那一刻调用会拿到 undefined —— 直接返回，
  // 反正 load 收尾还会再画一次（见 initMap 末尾）
  if (!map.getSource('sel') || !map.getSource('spotSel')) return;
  const r = state.selected ? routes.find(x => x.id === state.selected) : null;
  const s = state.spotSel ? spots.find(x => x.id === state.spotSel) : null;
  map.getSource('sel').setData(r
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: r.geometry }] }
    : emptyFC);
  map.getSource('spotSel').setData(s
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }] }
    : emptyFC);
}

function bootMap() {
  if (!window.maplibregl || !geomReady) return;
  attachGeometry();
  initMap();
  // 带着分享链接进来时，select() 早在地图建好之前就跑过了 —— 那一次 fitToRoute
  // 因为 map 还是 null 直接返回，镜头根本没动。这里补一次，否则好友点开链接
  // 会停在全金华的大视野上，看不见那条线，等于分享了个空地图。
  const r0 = state.selected ? routes.find(x => x.id === state.selected) : null;
  const s0 = state.spotSel ? spots.find(x => x.id === state.spotSel) : null;
  if (r0) fitToRoute(r0, 0);
  else if (s0) fitToSpot(s0, 0);
  else if (IS_SPOTS) fitAllSpots(0);   // 打卡点页开场：镜头落到这批点的范围上
  paintSelection();
}
window.__initMap = bootMap;
window.__onGeomReady = () => { geomReady = true; bootMap(); };

/* 先把列表摆出来，不等地图。refresh() 里地图那一段在 map === null 时整块跳过。 */
refresh();
bootMap();   // 两个资源都在缓存里时，这一步就已经齐了
// 分享链接（#route=… / #spot=…）：把详情直接摆出来。放在首屏之后跑，别拖慢列表；
// 地图没建好也没关系，bootMap 收尾会补镜头。
applyHash();
window.addEventListener('hashchange', applyHash);

// 顶部筛选条高度会随 chip 换行变化，面板顶边跟着走，别互相压
function layoutPanel() {
  const bar = document.querySelector('.bar');
  const panel = document.getElementById('panel');
  // 窄屏下面板贴在底部（样式表里的 media query），此时别写内联 top，否则把它顶下去、底下空一截
  const entries = document.getElementById('entries');
  if (window.matchMedia('(max-width: 900px)').matches) {
    panel.style.removeProperty('top');
    // 窄屏两个入口贴着面板上沿（位置交给样式表的 media query），这里别再写内联 top
    if (entries) entries.style.removeProperty('top');
    return;
  }
  // 筛选条高度会随 chip 换行变，两个都得跟着走 —— 同一个来源量，别各量各的
  const below = Math.round(bar.getBoundingClientRect().bottom + 10) + 'px';
  panel.style.top = below;
  if (entries) entries.style.top = below;
}
window.addEventListener('resize', layoutPanel);

/* --------------------------- 过滤与渲染 --------------------------- */
function matchDist(km, band) {
  if (band === 's') return km <= 8;
  if (band === 'm') return km > 8 && km <= 15;
  if (band === 'l') return km > 15;
  return true;
}

function matches(r, opts) {
  const o = opts || {};
  if (!o.skipRegion && state.regions.size && !state.regions.has(r.region)) return false;
  if (!o.skipDiff && state.diffs.size && !state.diffs.has(r.difficulty)) return false;
  if (!o.skipDist && !matchDist(r.distance_km, state.dist)) return false;
  if (!o.skipFamily && state.family && r.family !== true) return false;
  if (!o.skipWater && state.water && r.has_water !== true) return false;
  const q = (state.q || '').trim().toLowerCase();
  if (q) {
    const hay = [r.name, r.description, r.region, (r.tags || []).join(' '),
      (r.annotations || []).map(a => a.name + ' ' + a.desc).join(' ')]
      .join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function filtered() {
  // 打卡点入口页不放路线 —— 这一页的主角是点位，列表由 spotHits() 供
  if (IS_SPOTS) return [];
  const list = routes.filter(r => matches(r));
  const s = state.sort;
  list.sort((a, b) => s === 'name' ? a.name.localeCompare(b.name, 'zh')
    : s === 'ascent' ? b.ascent_m - a.ascent_m
      : a.distance_km - b.distance_km);
  return list;
}

/* 搜索也能搜到点位（2026-09 用户提的）。三条界线，写在这儿免得日后糊涂：

   1. **只认搜索框里的关键词**，不认区域/难度/距离那几个 chip —— 那几把尺子是量路线的
      （里程、爬升），点位没有这些，硬套只会得出莫名其妙的结果。
   2. **「点位」那个开关关着时不出结果**。开关是显式的，关了就是「不看点位」，
      搜索结果不该比地图多出用户明说不想看的东西（点开一个地图上根本没画出来的点，更怪）。
   3. **没输关键词就不列点位**。这个列表的本义是「路线列表」，点位是搜出来的，不是铺出来的 ——
      六十条路线底下再挂三个点，那个「60 / 60 条路线」的头也就没法读了。 */
function spotMatches(s, q) {
  return [s.name, s.kind, s.region, s.intro, (s.tags || []).join(' ')]
    .join(' ').toLowerCase().includes(q);
}

function querySpots() {
  const q = (state.q || '').trim().toLowerCase();
  return q ? spots.filter(s => spotMatches(s, q)) : [];
}

function spotHits() {
  // 打卡点入口页：点位就是内容本身，全部铺出来（搜索框仍能筛）。
  // 这里**不看** state.spotsOn —— 那一页的「点位」开关已经藏了，
  // 开关关着却找不到地方打开，是最糟的一种状态。
  if (IS_SPOTS) {
    const q = (state.q || '').trim().toLowerCase();
    return q ? spots.filter(s => spotMatches(s, q)) : spots;
  }
  return state.spotsOn ? querySpots() : [];
}

function boundsOf(r) {
  const b = new maplibregl.LngLatBounds();
  r.geometry.coordinates.forEach(c => b.extend([c[0], c[1]]));
  return b;
}

/* 筛选后「补视野但不抢镜头」：
   只有当当前视野里**一条结果都看不见**时，才把地图移到结果集上。
   只要视野里已经有结果，就绝不动用户的地图 —— 用户拖到哪儿就是哪儿。

   为什么用 bbox 相交而不是 queryRenderedFeatures：后者依赖瓦片渲染完成，
   而 setData 是异步进 worker 的，刚设完就读会得到 0，会误判成「看不见」。
   isMoving() 那道 guard 是防跟镜头动画抢：select() 里 fitBounds 带动画，
   动画途中 getBounds() 返回的是中途状态，不拦的话会误判。 */
function ensureVisible(list, hits) {
  const sp = hits || [];
  if (!map || map.isMoving()) return;
  if (!list.length && !sp.length) return;
  const v = map.getBounds();
  const w = v.getWest(), e = v.getEast(), s = v.getSouth(), n = v.getNorth();
  for (const r of list) {
    const b = boundsOf(r);
    if (!(b.getEast() < w || b.getWest() > e || b.getNorth() < s || b.getSouth() > n)) return;
  }
  // 点位也算「看得见的结果」：搜索只命中点位时（比如「比耶」），别抢镜头
  for (const p of sp) {
    if (p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n) return;
  }
  // 有路线就按路线摆（跟以前一样）；只剩点位时才把镜头给点位。
  // 点位是一个个孤点，maxZoom 卡在 14 —— 跟 fitToSpot 一个尺度，别一路顶到最大。
  const all = new maplibregl.LngLatBounds();
  if (list.length) {
    list.forEach(r => all.extend(boundsOf(r)));
    map.fitBounds(all, { padding: fitPadding(), duration: 700 });
  } else {
    sp.forEach(p => all.extend([p.lon, p.lat]));
    map.fitBounds(all, { padding: fitPadding(), maxZoom: 14, duration: 700 });
  }
}

// 平移目标区域时给顶部筛选条和右侧/底部面板让位，别把结果藏到面板底下
function fitPadding() {
  const H = window.innerHeight, W = window.innerWidth;
  const bar = document.querySelector('.bar');
  const top = (bar ? Math.round(bar.getBoundingClientRect().height) : 40) + 20;
  let p;
  if (window.matchMedia('(max-width: 900px)').matches) {
    // 窄屏：面板贴在下方，而且是可收起的 —— 按它实际占了多高来留白，
    // 别写死 50% 视口，否则收起之后留白还照旧，等于白收。
    const panel = document.getElementById('panel');
    const bottom = panel
      ? Math.round(H - panel.getBoundingClientRect().top + 16)
      : Math.round(H * 0.5);
    p = { top, bottom, left: 24, right: 24 };
  } else {
    const panel = document.getElementById('panel');
    p = {
      top, bottom: 40, left: 40,
      right: panel ? Math.round(W - panel.getBoundingClientRect().left + 16) : 40,
    };
  }
  // 窄屏下筛选条展开能有 330+ px 高，加上面板占半屏，上下留白会把可视区挤到几乎没有，
  // fitBounds 拿不到可用高度会算出荒唐的缩放。按比例压回去，至少留 30% 视野。
  const vLimit = Math.round(H * 0.7), hLimit = Math.round(W * 0.7);
  if (p.top + p.bottom > vLimit) {
    const k = vLimit / (p.top + p.bottom);
    p.top = Math.round(p.top * k); p.bottom = Math.round(p.bottom * k);
  }
  if (p.left + p.right > hLimit) {
    const k = hLimit / (p.left + p.right);
    p.left = Math.round(p.left * k); p.right = Math.round(p.right * k);
  }
  return p;
}

// 把镜头对准某条路线。留白一律走 fitPadding()，别再出现写死的数字。
// maxZoom 只是防退化的护栏（bbox 缩成一个点之类）；实测真实路线选中时缩放落在 13.9~16.5。
function fitToRoute(r, duration) {
  if (!map) return;
  map.fitBounds(boundsOf(r), { padding: fitPadding(), maxZoom: 17, duration: duration || 900 });
}

// 点位是个点，fitBounds 对它没意义，直接飞过去。留白同样走 fitPadding()。
function fitToSpot(s, duration) {
  if (!map || !s) return;
  map.flyTo({ center: [s.lon, s.lat], zoom: 14, padding: fitPadding(), duration: duration || 800 });
}

/* 打卡点入口页开场用：把镜头摆到**全部**点位的范围上（一个点用 fitToSpot，一批用它）。
   一个点都没有时什么都不做 —— 别 fit 到一个空 bbox 上去。 */
function fitAllSpots(duration) {
  if (!map || !spots.length) return;
  const b = new maplibregl.LngLatBounds();
  spots.forEach(s => b.extend([s.lon, s.lat]));
  map.fitBounds(b, { padding: fitPadding(), maxZoom: 15, duration: duration || 0 });
}

/* 窄屏：把面板收成一条，给地图腾地方。
   收起来之后必须按新的可视区把已选路线重新摆一次 —— 否则路线还缩在上半屏，
   底下空一大块，「腾地方」就白腾了。 */
let collapseTimer = null;
function setPanelCollapsed(collapsed) {
  const panel = document.getElementById('panel');
  if (panel.classList.contains('collapsed') === collapsed) return;
  panel.classList.toggle('collapsed', collapsed);
  const btn = document.getElementById('btn-collapse');
  btn.textContent = collapsed ? '展开' : '收起';
  btn.title = collapsed ? '展开面板' : '收起面板';
  btn.setAttribute('aria-expanded', String(!collapsed));
  const r = state.selected ? routes.find(x => x.id === state.selected) : null;
  const sp = state.spotSel ? spots.find(x => x.id === state.spotSel) : null;
  if (r || sp) {
    // 等高度过渡走完再量 fitPadding —— 量到中途尺寸会算歪
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => { if (r) fitToRoute(r, 500); else fitToSpot(sp, 500); }, 260);
  }
}
document.getElementById('btn-collapse').onclick = () => {
  setPanelCollapsed(!document.getElementById('panel').classList.contains('collapsed'));
};

function refresh() {
  const list = filtered();
  const hits = spotHits();

  if (mapReady) {
    map.getSource('routes').setData({
      type: 'FeatureCollection',
      features: list.map(r => ({
        type: 'Feature', id: r.id,
        properties: {
          id: r.id, name: r.name, difficulty: r.difficulty, region: r.region,
          distance_km: r.distance_km, ascent_m: r.ascent_m,
        },
        geometry: r.geometry,
      })),
    });

    map.getSource('ends').setData({
      type: 'FeatureCollection',
      features: list.flatMap(r => [
        { type: 'Feature', id: r.id + '_s', properties: { id: r.id + '_s', route_id: r.id, role: 'start', name: r.name }, geometry: { type: 'Point', coordinates: [r.start.lon, r.start.lat] } },
        { type: 'Feature', id: r.id + '_e', properties: { id: r.id + '_e', route_id: r.id, role: 'end', name: r.name }, geometry: { type: 'Point', coordinates: [r.end.lon, r.end.lat] } },
      ]),
    });

    const annoFeats = [];
    list.forEach(r => (r.annotations || []).forEach((a, i) => annoFeats.push({
      type: 'Feature', id: r.id + '_a' + i,
      properties: { id: r.id + '_a' + i, route_id: r.id, name: a.name || '标注点', ele: a.ele, time: a.time },
      geometry: { type: 'Point', coordinates: [a.lon, a.lat] },
    })));
    map.getSource('annos').setData({ type: 'FeatureCollection', features: annoFeats });

    map.setLayoutProperty('anno-dot', 'visibility', state.wpt ? 'visible' : 'none');
    map.setFilter('anno-dot', state.wpt && state.selected
      ? ['==', ['get', 'route_id'], state.selected]
      : ['==', ['get', 'id'], '__none__']);

    // 点位：只受自己那个开关控制，路线怎么筛都不影响它
    map.setLayoutProperty('spot-dot', 'visibility', state.spotsOn ? 'visible' : 'none');
    map.setLayoutProperty('spot-label', 'visibility', state.spotsOn ? 'visible' : 'none');
    if (!state.spotsOn) map.setLayoutProperty('spot-halo', 'visibility', 'none');
    else map.setLayoutProperty('spot-halo', 'visibility', 'visible');
    map.getSource('spots').setData({
      type: 'FeatureCollection',
      features: state.spotsOn ? spots.map(s => ({
        type: 'Feature', id: s.id,
        properties: {
          id: s.id, name: s.name, kind: s.kind,
          color: KIND_COLOR[s.kind] || SPOT_COLOR,
          season: seasonText(s),
          // 气泡要用它：非季节性点的「四季皆宜」这类话，存在数据里，不是算出来的
          best_note: s.best_note || null,
        },
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      })) : [],
    });
  }

  renderList(list, hits);
  document.getElementById('cnt-hit').textContent = IS_SPOTS ? hits.length : list.length;
  document.getElementById('cnt-all').textContent = IS_SPOTS
    ? '/ ' + spots.length + ' 个点位'
    : '/ ' + routes.length + ' 条路线' + (hits.length ? ' · ' + hits.length + ' 个点位' : '');

  // 数据集里出现新区域时 chip 要跟着重建，否则新区域没法筛
  const sig = uniq('region').sort().join('|');
  if (sig !== lastRegionSig) { lastRegionSig = sig; buildFilterChips(); }
  updateChips();

  // 窄屏收起时，生效的筛选数写在「筛选」按钮上——筛选状态不能被折叠藏起来
  const nAct = state.regions.size + state.diffs.size + (state.dist !== 'all' ? 1 : 0)
    + (state.family ? 1 : 0) + (state.water ? 1 : 0);
  const fcEl = document.getElementById('filter-count');
  if (fcEl) fcEl.textContent = nAct ? String(nAct) : '';

  // 结果被筛到视野外了才补镜头（视野里已经有结果就不动，见 ensureVisible）
  ensureVisible(list, hits);

  // 收尾再量一次条高。chip 是上面 buildFilterChips() 刚建的，筛选条因此变高 ——
  // 而 layoutPanel() 在模块初始化时（chip 还没建）已经量过一次，量少了十几像素，
  // 面板和两个入口都会顶进筛选条里（面板这个老毛病一直在，只是不容易看出来）。
  layoutPanel();
}

/* --------------------------- 列表卡片 --------------------------- */
function routeCardHTML(r) {
  const tags = [];
  if (r.family === true) tags.push(`<span class="tag t-family">亲子可走</span>`);
  if (r.has_water === true) tags.push(`<span class="tag t-water">涉水 / 瀑布</span>`);
  const nAnno = r.anno_count != null ? r.anno_count : (r.annotations || []).length;
  if (nAnno) tags.push(`<span class="tag t-anno">${nAnno} 个标注点</span>`);
  if (r.imported) tags.push(`<span class="tag">刚导入</span>`);
  return `<div class="card ${state.selected === r.id ? 'on' : ''}" data-id="${r.id}">
      <h3>${esc(r.name)}<span class="badge ${r.difficulty}">${r.difficulty}</span></h3>
      <div class="meta">
        <span><b>${r.distance_km}</b> km</span>
        <span>爬升 <b>${r.ascent_m}</b> m</span>
        <span>${r.hours ? '<b>' + r.hours + '</b> h' : '用时未知'}</span>
        <span>${esc(r.region || '区域未知')}</span>
      </div>
      <div class="tags">${tags.join('')}</div>
    </div>`;
}

/* 点位卡片。那颗小圆点跟地图上那颗同色（KIND_COLOR），一眼对得上；
   类目名也做成徽章 —— 点位没有难度，「难度」那个位置留给类目。 */
function spotCardHTML(s) {
  const c = KIND_COLOR[s.kind] || SPOT_COLOR;
  const tags = [];
  const np = (s.photos || []).length;
  if (np) tags.push(`<span class="tag">${np} 张图</span>`);
  const season = seasonText(s);
  if (season) tags.push(`<span class="tag t-season">${esc(season)}</span>`);
  return `<div class="card spot ${state.spotSel === s.id ? 'on' : ''}" data-spot="${esc(s.id)}">
      <h3><i class="kdot" style="background:${c}"></i>${esc(s.name)}<span class="badge" style="background:${c}">${esc(s.kind)}</span>${isNew(s) ? '<span class="badge new">NEW</span>' : ''}</h3>
      <div class="meta">
        <span>${esc(s.region || '区域未知')}</span>
        <span>本站实地打点</span>
      </div>
      <div class="tags">${tags.join('')}</div>
    </div>`;
}

/* 关键词能搜到点位、但「点位」开关关着时，说一声 —— 否则「搜了没反应」查不出原因 */
function spotHiddenHint() {
  const n = querySpots().length;
  if (!n || state.spotsOn) return '';
  return `<br><br>点位里有 <b>${n}</b> 个匹配「${esc((state.q || '').trim())}」，
    但右上角的「点位」开关关着。`;
}

function renderList(list, hits) {
  const box = document.getElementById('list');
  const sp = hits || [];
  const out = [];
  if (sp.length) {
    out.push(`<div class="sec-label">点位<span class="n">${sp.length}</span></div>`);
    out.push(...sp.map(spotCardHTML));
  }
  if (list.length) {
    // 两段都出现时给路线也加个标签，否则「上面三个点、下面六十条线」看着没头没脑
    if (sp.length) out.push(`<div class="sec-label">路线<span class="n">${list.length}</span></div>`);
    out.push(...list.map(routeCardHTML));
  } else if (!IS_SPOTS) {
    // 打卡点那一页 list 恒为空，但「没有匹配的路线」在那儿是句胡话
    // （页面上根本没有路线），所以这一整段对它跳过。
    out.push(`<div class="empty">没有匹配的路线。${sp.length ? ''
      : `<br><br>当前数据集共 <b>${routes.length}</b> 条，全部来自两步路用户上传的轨迹。`
        + spotHiddenHint()}</div>`);
  }
  // 点位也没有：给一句人话，别留一屏空白（数据是人工维护的，这一天可能真会来）
  if (!out.length) out.push(`<div class="empty">站上还没有点位。</div>`);
  box.innerHTML = out.join('');
  box.querySelectorAll('.card[data-id]').forEach(el => {
    el.onclick = () => select(el.dataset.id);
  });
  box.querySelectorAll('.card[data-spot]').forEach(el => {
    el.onclick = () => selectSpot(el.dataset.spot);
  });
}

/* --------------------------- 详情 --------------------------- */
function select(id) {
  const r = routes.find(x => x.id === id);
  if (!r) return;
  state.selected = id;
  // 详情面板只有一块 378px 的地方，路线和点位两个选中必须互斥
  state.spotSel = null;
  paintSelection();
  // 留白必须按屏幕实际算，别写死：原来这里是 { top:200, right:430, bottom:70, left:70 }，
  // 那是给桌面右侧面板配的，窄屏下把可用宽度压成负的，地图干脆不动。见 fitToRoute()。
  // 窄屏收起状态下点中一条：得先把面板放出来，否则详情渲染在一个 48px 的横条里，
  // 用户以为点了没反应。展开本身会触发一次按新可视区的重摆，那就别再自己 fit 一遍。
  const wasCollapsed = document.getElementById('panel').classList.contains('collapsed');
  if (wasCollapsed) setPanelCollapsed(false);
  if (map && !wasCollapsed) fitToRoute(r, 900);
  renderDetail(r);
  track('路线', '点开', r.name);
  refresh();
  syncHash();   // 地址栏跟着走，浏览器自带的「复制链接」也就能用了
  if (mapReady && state.wpt) {
    map.setFilter('anno-dot', ['==', ['get', 'route_id'], id]);
    map.setLayoutProperty('anno-dot', 'visibility', 'visible');
  }
}

function backToList() {
  state.selected = null;
  state.spotSel = null;
  // 收起状态下点「返回列表」得先把面板放出来，否则列表是隐藏的，用户对着一条空条发呆
  setPanelCollapsed(false);
  paintSelection();
  document.getElementById('detail').hidden = true;
  document.getElementById('list').hidden = false;
  document.getElementById('btn-back').hidden = true;
  refresh();
  syncHash();   // 回到列表就把 hash 摘掉，别把已关闭的详情留在地址栏里
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function navRow(k, v) {
  return v || v === 0 ? `<div class="kv"><span>${k}</span><span>${v}</span></div>` : '';
}

/* 涉水是三态，别用一个词糊过去（2026-10-17 体检发现 F-01 的修法）：
     true  = 描述或标注点里命中了涉水关键词
     false = **有文字可看**（描述或标注点非空），但里面没提到水
     null  = 描述和标注点都空 —— 真的无从判断
   false 那句必须写「没提到」，不能写「没有」：上传者没写，山上的瀑布不会自己消失。
   与之相对，null 是「这条轨迹连文字都没有」，跟「看了文字没找到」是两回事。 */
function waterRow(r) {
  if (r.has_water === true) return esc(r.water_reason || '轨迹描述或标注点提到涉水关键词');
  if (r.has_water === false) return '描述与标注点里都没提到涉水 —— 是「没提到」，不等于现场没有';
  return '这条轨迹既无文字描述、也无标注点，无从判断';
}

function renderDetail(r) {
  const s = r.source || {};
  const anno = r.annotations || [];
  const d = new Date(Number(s.begin_time) || 0);
  const exported = s.begin_time && !isNaN(d.getTime())
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;

  // 两条地图链接：桌面开网页版，手机调起 app（见 mapAppUrl / baiduAppUrl 那两段注释）。
  // 文案写「打开起点」而不是「导航」—— 手机上是调出 app 标好起点、由你在 app 里点
  // 导航；桌面上就是个标点页。说什么就得是什么，上一版写「导航」是我们自己的错。
  const amapApp = mapAppUrl(r, r.name + ' 起点');
  const bmapApp = baiduAppUrl(r, r.name + ' 起点');
  const g = r.nav_gcj || r.start;
  const amapWeb = `https://uri.amap.com/navigation?to=${g.lon},${g.lat},`
    + `${encodeURIComponent(r.name + ' 起点')}&mode=car&callnative=1&src=jinhua-hike-demo`;
  const bmapWeb = `https://api.map.baidu.com/marker?location=${r.start.lat},${r.start.lon}`
    + `&title=${encodeURIComponent(r.name)}&content=轨迹起点&coord_type=wgs84`
    + `&output=html&src=webapp.jinhua.hike`;

  const nav = [
    // 高德网页版接口没变（= 桌面走的那条）。它自带的 callnative=1 只在部分浏览器好使，
    // 官方备注写明「例如微信、QQ」调不起来 —— 手机上真正的调起靠 data-app 里的 scheme。
    // 坐标取构建期转好的 nav_gcj：这个接口按 GCJ-02 理解坐标，给 WGS-84 会原样透传、
    // 落点偏约 560 m。老数据没这字段时退回 start，至少不会拼出个 undefined 的链接。
    `<a href="${amapWeb}"${amapApp ? ` data-app="${esc(amapApp)}"` : ''} target="_blank" rel="noopener">高德导航到起点</a>`,
    // 百度那条**只在触摸设备出现**。它唯一有用的形态是「调起 app → 在 app 里点一下导航」；
    // 桌面上的 api.map.baidu.com/marker 只能标个点，而百度网页端的路径规划要 origin 给地名
    // 或坐标、没有「我的位置」（实测 origin=我的位置 被丢进搜索页），给不出「从当前位置过去」。
    // 摆在那儿就是个名不副实的入口 —— 那是这一版要撤掉的东西。
    // 高德反过来：网页版直接落路径规划页，桌面照样能用，所以它两边都留。
    bmapApp ? `<a href="${bmapWeb}" data-app="${esc(bmapApp)}" target="_blank" rel="noopener">百度地图打开起点</a>` : null,
    `<button data-copy="${r.start.lat},${r.start.lon}">复制 WGS-84 坐标</button>`,
    `<button data-locate="${r.id}">地图上定位起点</button>`,
    `<button data-share="1">分享链接</button>`,
  ].filter(Boolean);
  // filter(Boolean)：上面百度那条在桌面上求值成 null，而这一组是用 nav.join('') 拼的 ——
  // 不滤掉的话，页面上会多出一个孤零零的「null」。
  // 「下载原始 GPX」按钮已移除：原始 GPX 是两步路用户上传的作品，本站只做整理展示，
  // 主动分发文件是越界的那一步 —— 是否分发是上传者的处置权，不是本站的。别加回来。

  const generic = [
    '山里信号差，出发前把轨迹离线存到手机（两步路/户外助手均可离线）。',
    '带够水：一般按 500ml/小时估，夏季加量；沿途水源不保证可直饮。',
    '留足白天时间，按「预计用时 × 1.5」倒推出发时刻，别卡日落。',
    '告知同伴行程与预计返回时间；独行风险高。',
    '雨后石阶、泥坡极滑；雷雨、大风、大雾天不上山。',
    '蛇虫、蜂、蚂蟥季节性强，长裤＋高帮鞋。',
    '垃圾全部带走。',
  ];

  document.getElementById('detail').innerHTML = `
    <h2>${esc(r.name)}</h2>
    <div class="sub">${esc(r.region || '区域未知')} · ${esc(r.difficulty)} · 数据来自两步路用户上传</div>

    <div class="grid">
      <div><span>距离</span><b>${r.distance_km} km</b></div>
      <div><span>累计爬升</span><b>${r.ascent_m} m</b></div>
      <div><span>累计下降</span><b>${r.descent_m} m</b></div>
      <div><span>最高点</span><b>${r.ele_max == null ? '—' : r.ele_max + ' m'}</b></div>
      <div><span>最低点</span><b>${r.ele_min == null ? '—' : r.ele_min + ' m'}</b></div>
      <div><span>总用时</span><b>${r.hours ? r.hours + ' h' : '—'}</b></div>
    </div>

    ${profileSVG(r)}

    <h4>这条路线是什么样的</h4>
    <p>${r.description ? esc(r.description) : '<span style="color:#94a3b8">上传者没有写路线说明。</span>'}</p>
    <div class="note">${r.geometry_from === 'rte'
      ? `这是两步路的<b>路线</b>（计划轨迹），不是实际走过的记录：共 ${r.track_points} 个路线点、`
        + `${anno.length} 个标注点。没有录制时间，所以用时一栏是空的。`
      : `轨迹共 ${r.track_points} 个记录点，${anno.length} 个上传者标注点。用时含休息`
        + `${r.pause_hours ? '（其中停留 ' + r.pause_hours + ' h）' : ''}。`}</div>

    <h4>沿途标注（上传者留的记号）</h4>
    ${anno.length ? anno.map((a, i) => `<div class="anno">
        <span class="i">◆</span>
        <span style="flex:1">${esc(a.name || a.desc) || '未命名'}
          ${a.ele ? `<span style="color:#94a3b8"> · ${Math.round(a.ele)} m</span>` : ''}</span>
        <button data-goto="${r.id}:${i}">定位</button>
      </div>`).join('')
      : '<p style="color:#94a3b8">这条轨迹没有标注点。</p>'}

    <h4>注意事项</h4>
    ${r.description && /走错|注意|危险|塌方|封路|禁止/.test(r.description)
      ? `<p><b>上传者原话：</b>${esc(r.description)}</p>` : ''}
    <div class="warn">
      <b>通用提示</b>（针对「金华一带的山」的常规经验，不是这条路线专属的勘察结论）
      <ul>${generic.map(x => `<li>${x}</li>`).join('')}</ul>
    </div>

    <h4>怎么去</h4>
    <div class="grid" style="grid-template-columns:1fr 1fr">
      <div><span>起点坐标 WGS-84（纬度, 经度）</span><b style="font-size:12px">${r.start.lat.toFixed(5)}, ${r.start.lon.toFixed(5)}</b></div>
      <div><span>终点坐标 WGS-84（纬度, 经度）</span><b style="font-size:12px">${r.end.lat.toFixed(5)}, ${r.end.lon.toFixed(5)}</b></div>
    </div>
    <div class="links">${nav.join('')}</div>
    <div class="note">轨迹起点就是这份 GPX 的第一个记录点，未必是正规登山口或可停车的位置。
      山上坐标系是 WGS-84，国内导航 app 用火星坐标（GCJ-02），上面两个链接已经带上转换参数。</div>

    <h4>路线档案 / 数据来源</h4>
    ${navRow('数据来源', esc(s.provider || '—'))}
    ${navRow('上传者', esc(s.creator || '—'))}
    <!-- 「两步路路线编号」这一行：2026-09-30 装过一次又撤了，别再加回来。
         装的时候用的是根级 <extensions> 里的 <TrackId>（本条是 79714293），
         **在两步路 App 里根本搜不到**；站主报的真实编号（洪武古道 38422774）
         在这份导出文件里压根不存在 —— 64 个 GPX 的根级字段全扫过，Id 类只有
         TrackId / TrackTypeId / StartDistrictId / EndDistrictId / CreaterId /
         OriginCreaterId / ThumbnailId 七个，没有一个是面向用户的公开编号。
         也就是说：**这个导出格式不带编号，别再从文件里找它。**
         现在的做法是让人去搜**路线名** —— 名字取自上传者自己写的 <name>，
         就是 App 里那条轨迹的名字，而 App 的使用说明写着搜索栏可以
         「搜索轨迹编号、名称或描述」。若将来能拿到每条的公开编号（只能从 App 里
         人工抄），再开一张显式的对照表来显示，别拿 TrackId 冒充。
         仍然不显示的两项：「上传者 ID」「GPX 文件」（理由见 README）。
         TrackId 仍是线路主键（id = tb_<TrackId>），动它会让已分享的链接全废。 -->
    ${navRow('录制 App 版本', esc(s.app_version || '—'))}
    ${navRow('轨迹录制日期', exported || '—')}
    ${navRow('难度判定依据', esc(r.difficulty_reason || '—'))}
    ${navRow('亲子判定依据', r.family === true ? esc(r.family_reason || '—') : '未判定为亲子')}
    ${navRow('涉水判定依据', waterRow(r))}
    ${navRow('爬升估算口径', '3 m 滞回阈值滤 GPS 高程抖动，仍属估算')}

    <p class="tid-hint">这条轨迹的原始 GPX 在两步路 App 里：首页 →「轨迹」→ 搜索栏搜这条路线的名字
      <button type="button" class="tid-copy" data-copy="${esc(r.name)}">复制路线名</button>，找到后点下载。</p>

    <div class="note" style="margin-top:14px">
      轨迹版权归上传者所有，本页仅作展示演示；出行前请以现场路况、天气和景区公告为准。<br>
      如果你是这条轨迹的上传者、不希望它出现在这里，发邮件到
      <a href="mailto:ijinhua2026@163.com?subject=%E8%AF%B7%E6%B1%82%E6%92%A4%E4%B8%8B%E8%BD%A8%E8%BF%B9">ijinhua2026@163.com</a>
      写明路线名即可，我们撤下 —— 面板底部那行也是这个入口，不必翻到这里。
    </div>
  `;
  document.getElementById('detail').querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = () => copy(b.dataset.copy);
  });
  document.getElementById('detail').querySelectorAll('[data-locate]').forEach(b => {
    b.onclick = () => {
      const rr = routes.find(x => x.id === b.dataset.locate);
      if (rr && map) map.flyTo({ center: [rr.start.lon, rr.start.lat], zoom: 15 });
    };
  });
  document.getElementById('detail').querySelectorAll('[data-goto]').forEach(b => {
    b.onclick = () => {
      const [rid, idx] = b.dataset.goto.split(':');
      const rr = routes.find(x => x.id === rid);
      const a = (rr.annotations || [])[Number(idx)];
      if (!a || !map) return;
      map.flyTo({ center: [a.lon, a.lat], zoom: 16 });
      new maplibregl.Popup().setLngLat([a.lon, a.lat])
        .setHTML(`<b>${esc(a.name || '标注点')}</b>${a.ele ? '<br>' + Math.round(a.ele) + ' m' : ''}`)
        .addTo(map);
    };
  });

  document.getElementById('detail').hidden = false;
  document.getElementById('list').hidden = true;
  document.getElementById('btn-back').hidden = false;
}

/* --------------------------- 访问统计 ---------------------------
   百度统计的脚本是**延迟注入**的（见 index.html），所以这里只管往 _hmt 队列里 push；
   脚本到位后百度统计会把队列补发。没装统计、或脚本被拦下来时，这两行静默无反应 ——
   统计绝不能连累页面本身。 */
function track(cat, action, label) {
  try {
    (window._hmt = window._hmt || []).push(
      ['_trackEvent', String(cat), String(action), String(label == null ? '' : label)]);
  } catch (_) { /* 统计坏了不能影响页面 */ }
}

/* --------------------------- 调起地图 app（高德 / 百度） ---------------------------
   网页里点一个链接去调起手机上的地图 app，scheme 全是分平台的，两家文档都写死了：

     高德  Android → androidamap://navi?...     iOS → iosamap://navi?...
     百度  Android → bdapp://map/...            iOS → baidumap://map/...
                    （百度文档原话：native 是 baidumap，web 是 bdapp）

   高德那条为什么必须换成 scheme：官方对 uri.amap.com 的 callnative=1 自己写了备注
   「部分第三方平台内置浏览器无法成功调起，例如微信、QQ」。用户就是在手机上点了没反应。

   高德 scheme 用 /navi（不是 /path）：文档定义是「输入终点，以用户当前位置为起点开始
   路线导航」，正是「导航到起点」要的东西。lat/lon 分开传、**先纬度后经度**，
   跟 uri.amap.com 那条的 lon,lat 是反的。dev=0 = 坐标已加密（我们给的是构建期转好
   的 GCJ-02），dev=1 会让客户端再加密一次、落点偏出去。
   百动用 /map/marker 打点：direction 的起点得靠「我的位置」这个魔法字符串，各家客户端
   容错不一（iOS 文档专门写「7.1 版本才加了容错」）。进了 app 点一下「导航」就到。

   两家都复用同一份 nav_gcj，不另养转换。 */
function mapAppUrl(o, label) {
  if (!isTouchDevice()) return null;          // 桌面没有 app 可言，走网页版
  const g = o.nav_gcj || o;
  const ua = navigator.userAgent;
  const name = label || o.name || '';
  if (/Android/i.test(ua)) {
    return 'androidamap://navi?sourceApplication=jinhua-hike'
      + '&poiname=' + encodeURIComponent(name) + '&lat=' + g.lat + '&lon=' + g.lon
      + '&dev=0&style=2';
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'iosamap://navi?sourceApplication=jinhua-hike'
      + '&poiname=' + encodeURIComponent(name) + '&lat=' + g.lat + '&lon=' + g.lon
      + '&dev=0&style=2';
  }
  return null;
}

function baiduAppUrl(o, label) {
  if (!isTouchDevice()) return null;
  const g = o.nav_gcj || o;
  const q = 'location=' + g.lat + ',' + g.lon
    + '&title=' + encodeURIComponent(label || ((o.name || '') + ' 起点'))
    + '&content=' + encodeURIComponent('金华徒步路线起点 · ijinhua.com')
    + '&coord_type=gcj02';
  // src 是必选，格式文档写死为 <平台>.<公司>.<应用>；不传（或传成网页那套 webapp.）
  // 「不保证服务」。平台前缀按 scheme 走，Android 配 andr、iOS 配 ios。
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'bdapp://map/marker?' + q + '&src=andr.jinhua.hike';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'baidumap://map/marker?' + q + '&src=ios.jinhua.hike';
  return null;
}

/* 调 app 这件事没法「试探」：没装 app 的时候浏览器什么都不做，页面静悄悄留在原地
   —— 又一个「点了没反应」。所以给 1.6 秒的时限：页面还醒着、还握着焦点，就当没装
   app，转去网页版。
   判「页面还醒着」要看两样：document.hidden（标准切换）+ document.hasFocus()。
   只认前者会漏掉一类 WebView（微信里的就是）—— 它们把 app 调到前台时不发
   visibilitychange，但焦点一定是丢了。判漏的后果是把人从地图 app 里拽出来。 */
function openNavApp(href, scheme) {
  let done = false;
  const give = () => { if (!done) { done = true; location.href = href; } };
  const t = setTimeout(() => { if (!document.hidden && document.hasFocus()) give(); }, 1600);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { done = true; clearTimeout(t); }
  }, { once: true });
  try { location.href = scheme; } catch (_) { clearTimeout(t); give(); }
}

/* 带 data-app 的链接（高德 / 百度各一条）：桌面照旧走 href（网页版），手机改调 app。
   href 留着不删，正常链接该有的行为（右键、长按、无 JS）都还在。 */
document.addEventListener('click', e => {
  const a = e.target && e.target.closest ? e.target.closest('[data-app]') : null;
  if (!a || !a.dataset.app) return;
  e.preventDefault();
  openNavApp(a.href, a.dataset.app);
});

/* --------------------------- 点位 ---------------------------
   数据来自 spots/spots.json（人工打点，见 tools/build_spots.py）。
   和路线分开走：路线是「一条线」，点位是「一个点」，谁也不参与对方的筛选。
   唯一共用的是那块详情面板，所以两者选中要互斥。 */

/* 「11-中」-> 从 1 月起算的旬序号（1 月上旬 = 0）。构建期已经算好 best_i_*，
   前端不重算一遍，免得同一个字段出现两套口径。 */
/* 这条点位算不算「最近添加」。算不出来（没有 added_at）就当不是新的 ——
   宁可少一枚标记，也不要给一条半年前的点位挂个 NEW。 */
function isNew(s) {
  if (!s || !s.added_at) return false;
  const t = Date.parse(s.added_at + 'T00:00:00');
  if (!isFinite(t)) return false;
  /* 按「日历天」比，不按毫秒比：算毫秒的话，昨天零点前加的点位到今晚 20 点已经
     超过 30×24 小时，第 30 天当天就不亮了 —— 人说的「30 天」不是那个意思。 */
  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  return Math.round((d0 - t) / 86400000) <= NEW_DAYS;
}

function todaySeg(d) {
  return d.getMonth() * 3 + (d.getDate() <= 10 ? 0 : d.getDate() <= 20 ? 1 : 2);
}

function segText(i) {
  return i == null ? null : (Math.floor(i / 3) + 1) + '月' + SEG_LABEL[i % 3];
}

function bestRange(s) {
  return (s.best_i_from == null || s.best_i_to == null)
    ? null : segText(s.best_i_from) + ' ~ ' + segText(s.best_i_to);
}

/* 非季节性点位的「观赏时节」是**在数据里写明**的，不是从「没填旬」推出来的。
   草坪、球场、路边的树，四季都是一个样 —— 那就在 spots.json 里写 best_note。
   真没填的点仍然显示「未填」：让「不适用」和「忘了填」在页面上分得开。 */
function bestNote(s) {
  return (s && s.best_note) || null;
}

/* 当季文案 —— 赏秋图的价值全落在这一句上。
   十月打开和十二月打开，看到的应该是不同的答案；否则这张图就只是一堆钉子。
   刻度用「旬」：再细没人维护得起，再粗（按月）就不够用。 */
function seasonText(s) {
  const f = s.best_i_from, t = s.best_i_to;
  if (f == null || t == null) return null;
  const now = todaySeg(new Date());
  if (now >= f && now <= t) return '正在最佳观赏期（' + bestRange(s) + '）';
  if (now < f) {
    const d = f - now;
    return d <= 18 ? '还要等约 ' + (d * 10) + ' 天（' + bestRange(s) + '）'
      : '还没到季节（最佳期 ' + bestRange(s) + '）';
  }
  const d = now - t;
  return d <= 6 ? '刚过最佳期（' + bestRange(s) + '）' : '今年这季已过（最佳期 ' + bestRange(s) + '）';
}

function selectSpot(id) {
  const s = spots.find(x => x.id === id);
  if (!s) return;
  state.spotSel = id;
  state.selected = null;
  paintSelection();
  // 同一个理由：窄屏收起时点它，先把面板放出来再飞（见 select()）
  const wasCollapsed = document.getElementById('panel').classList.contains('collapsed');
  if (wasCollapsed) setPanelCollapsed(false);
  else fitToSpot(s, 800);
  renderSpotDetail(s);
  track('点位', '点开', s.name);
  syncHash();
}

/* 每张图底下必须有一行来源。credit 为 null 是约定：本站自己拍的。
   别人的图则必须带 credit（授权人）+ license，这是 build_spots.py 卡死的规矩。 */
function photoBlock(s) {
  const ps = s.photos || [];
  if (!ps.length) return '<p style="color:#94a3b8">这个点还没有图。</p>';
  return ps.map(p => `
    <figure class="shot">
      <a href="${esc(sitePath(p.src))}" target="_blank" rel="noopener">
        <img src="${esc(sitePath(p.src))}" alt="${esc(p.caption || s.name)}" loading="lazy">
      </a>
      ${(p.caption || p.shot_at) ? `<figcaption>${esc(p.caption || '')}${
        p.shot_at ? `<span class="date">${esc(p.shot_at)}</span>` : ''}</figcaption>` : ''}
      <div class="credit">${p.credit
        ? '摄影：' + (p.credit_url
          ? `<a href="${esc(p.credit_url)}" target="_blank" rel="noopener">${esc(p.credit)}</a>`
          : esc(p.credit)) + (p.license ? ' · ' + esc(p.license) : '')
        : '本站自摄'}</div>
    </figure>`).join('');
}

function renderSpotDetail(s) {
  const season = seasonText(s);
  const nav = [
    // 同上：桌面走网页版 /navigation，手机靠 data-app 里的 scheme 调起高德 app。
    // 坐标必须是构建期转好的 GCJ-02（nav_gcj）。
    (() => {
      const g = s.nav_gcj || s;
      const app = mapAppUrl(s);
      const web = `https://uri.amap.com/navigation?to=${g.lon},${g.lat},`
        + `${encodeURIComponent(s.name)}&mode=car&callnative=1&src=jinhua-hike-map`;
      return `<a href="${web}"${app ? ` data-app="${esc(app)}"` : ''} target="_blank" rel="noopener">高德导航到这个点</a>`;
    })(),
    `<button data-copy="${s.lat},${s.lon}">复制 WGS-84 坐标</button>`,
    `<button data-locate="${s.id}">地图上定位</button>`,
    `<button data-share="1">分享链接</button>`,
  ];
  document.getElementById('detail').innerHTML = `
    <h2>${esc(s.name)}${isNew(s) ? '<span class="badge new" title="最近 ' + NEW_DAYS + ' 天内新增">NEW</span>' : ''}${s.example ? '<span class="badge ex">示例</span>' : ''}</h2>
    <div class="sub">${esc(s.kind)} · ${esc(s.region || '区域未知')} · 本站实地打点</div>

    ${season ? `<div class="season">${esc(season)}</div>` : ''}

    ${photoBlock(s)}

    <h4>这里是什么样</h4>
    <p>${esc(s.intro)}</p>

    <h4>什么时候来看</h4>
    <div class="grid">
      <div><span>最佳观赏期</span><b style="font-size:13px">${bestRange(s) || bestNote(s) || '未填'}</b></div>
      <div><span>最后一次确认</span><b style="font-size:13px">${s.verified_at || '未填'}</b></div>
      <div><span>坐标精度</span><b style="font-size:13px">${s.coord_acc_m != null ? '±' + s.coord_acc_m + ' m' : '未填'}</b></div>
    </div>
    ${s.season_note ? `<div class="note">今年的实际情况：${esc(s.season_note)}</div>` : ''}

    <h4>怎么去</h4>
    <p>${s.access ? esc(s.access) : '<span style="color:#94a3b8">没写到达方式。</span>'}</p>
    <div class="grid" style="grid-template-columns:1fr 1fr">
      <div><span>坐标 WGS-84（纬度, 经度）</span><b style="font-size:12px">${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}</b></div>
      <div><span>坐标来源</span><b style="font-size:12px">${esc(s.coord_src || '—')}</b></div>
    </div>
    <div class="links">${nav.join('')}</div>

    <div class="note" style="margin-top:14px">
      这个点是本站自己实地打的位置，拍摄时间见每张图下方。时节来得早晚年年不同
      —— 水大水小、叶黄叶红都一样 —— 出发前再看一眼本周的实际情况。
      坐标精度一栏写的是打点时的定位误差，不是景物的分布范围。
    </div>
  `;
  document.getElementById('detail').querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = () => copy(b.dataset.copy);
  });
  document.getElementById('detail').querySelectorAll('[data-locate]').forEach(b => {
    b.onclick = () => {
      const ss = spots.find(x => x.id === b.dataset.locate);
      if (ss && map) map.flyTo({ center: [ss.lon, ss.lat], zoom: 14, padding: fitPadding() });
    };
  });
  document.getElementById('detail').hidden = false;
  document.getElementById('list').hidden = true;
  document.getElementById('btn-back').hidden = false;
}

/* 复制链接。三道兜底，任何一条走到头都得在屏幕上留下点东西 ——
   「点了没反应」是不可接受的：① clipboard API（要安全上下文 + 权限）
   ② execCommand 老办法 ③ 都不行就把链接摆出来让用户自己选、自己复制。
   注意别写成 `navigator.clipboard?.writeText(t).then(...)`：剪贴板 API 不在时
   那个可选链求值成 undefined，再 .then 直接 TypeError，连失败提示都弹不出来。 */
function copy(t) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(
      () => toast('已复制：' + t),
      () => { if (legacyCopy(t)) toast('已复制：' + t); else copyBox(t); });
    return;
  }
  if (legacyCopy(t)) toast('已复制：' + t);
  else copyBox(t);
}

/* 老办法：临时插一个 textarea、选中、execCommand。没有权限也能成。 */
function legacyCopy(t) {
  const ta = document.createElement('textarea');
  ta.value = t;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;left:0;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  ta.remove();
  return ok;
}

/* 复制不成，就把链接摆出来让人手动选 —— file:// 或没有剪贴板权限时，这是最后一条路。
   摆出来也复制不了，那就至少把链接印在提示条上，总之不能静默。 */
function copyBox(t) {
  const box = document.getElementById('copybox');
  const inp = document.getElementById('copybox-input');
  if (!box || !inp) { toast(t); return; }
  inp.value = t;
  box.hidden = false;
  setTimeout(() => { inp.focus(); inp.select(); }, 0);
}
function hideCopyBox() {
  const box = document.getElementById('copybox');
  if (box) box.hidden = true;
}
/* 点别处 / 按 ESC 关掉链接框。注意要放过刚才那次点击本身（它的 target 就是
   [data-share] / [data-copy]），否则框会在同一轮事件里被自己关掉。 */
document.addEventListener('click', e => {
  const box = document.getElementById('copybox');
  if (!box || box.hidden || !e.target || !e.target.closest) return;
  if (e.target.closest('#copybox') || e.target.closest('[data-share]') || e.target.closest('[data-copy]')) return;
  hideCopyBox();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideCopyBox(); });


/* 海拔剖面：不再单独存一份高程，直接从 geometry 坐标的第三位 [lng,lat,ele] 现算。
   两个口径上的讲究，都是为了让图上的数字跟上方网格对得上：

   1) 横轴按 r.distance_km / 几何总长 的比例拉回真值。几何是 RDP 抽稀过的
      （真实轨迹 ~1100 点 -> ~280 点），逐段累加会短 0.8~1.8%（实测：洪武古道
      12.17 -> 11.96 km）。不拉的话，图右上角写「12.0 km」而网格里写「12.18 km」，
      同一屏两个数，用户会以为哪个是错的。
   2) 纵轴的峰值靠 tools/build_routes.py 抽稀时强制保留最高/最低点来保证，
      否则图上的峰顶会低于 ele_max 一两米。 */
function profileFromGeometry(r) {
  const c = (r.geometry && r.geometry.coordinates) || [];
  if (c.length < 3) return null;
  const out = [];
  let d = 0;
  for (let i = 0; i < c.length; i++) {
    if (i) d += hav({ lon: c[i - 1][0], lat: c[i - 1][1] }, { lon: c[i][0], lat: c[i][1] });
    if (c[i].length > 2 && c[i][2] != null) out.push([d, c[i][2]]);
  }
  if (out.length < 3) return null;
  const total = out[out.length - 1][0];
  const k = total > 1e-6 && r.distance_km ? r.distance_km / total : 1;
  return k === 1 ? out : out.map(x => [x[0] * k, x[1]]);
}

function profileSVG(r) {
  const p = profileFromGeometry(r);
  if (!p || p.length < 3) return '';
  // 画布高度 96 -> 110、顶部内边距 10 -> 24：绘图区高度仍是 110-24-16 = 70，剖面形状
  // 一个像素都不变，多出来的 14px 是给最高点那个红字标签的 —— 原来标签写 sy-6，
  // 最高点几乎顶到绘图区上沿，跑到 viewBox 外面去了（1077m 的「1077」被裁掉上半截）。
  const W = 344, H = 110, PL = 34, PR = 8, PT = 24, PB = 16;
  const xs = p.map(d => d[0]), ys = p.map(d => d[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.floor(Math.min(...ys) / 50) * 50, y1 = Math.ceil(Math.max(...ys) / 50) * 50;
  const sx = v => PL + (v - x0) / Math.max(1e-9, x1 - x0) * (W - PL - PR);
  const sy = v => H - PB - (v - y0) / Math.max(1e-9, y1 - y0) * (H - PT - PB);
  const line = p.map((d, i) => (i ? 'L' : 'M') + sx(d[0]).toFixed(1) + ' ' + sy(d[1]).toFixed(1)).join(' ');
  const area = `${line} L ${sx(x1).toFixed(1)} ${H - PB} L ${sx(x0).toFixed(1)} ${H - PB} Z`;
  const hi = p.reduce((a, b) => (b[1] > a[1] ? b : a), p[0]);
  // 峰值标签也要防左右出框：那条最高点落在路线最左/最右时，text-anchor=middle 会写出去
  const hiX = Math.min(W - PR - 16, Math.max(PL + 16, sx(hi[0])));
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;margin-top:6px">
    <defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#059669" stop-opacity=".45"/>
      <stop offset="1" stop-color="#059669" stop-opacity=".04"/></linearGradient></defs>
    <path d="${area}" fill="url(#pg)"/>
    <path d="${line}" fill="none" stroke="#047857" stroke-width="1.6"/>
    <line x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}" stroke="#e2e8f0"/>
    <circle cx="${sx(hi[0]).toFixed(1)}" cy="${sy(hi[1]).toFixed(1)}" r="3" fill="#b91c1c"/>
    <text x="${hiX.toFixed(1)}" y="${(sy(hi[1]) - 6).toFixed(1)}" font-size="10" text-anchor="middle" fill="#b91c1c">${Math.round(hi[1])}m</text>
    <text x="${PL - 4}" y="${PT + 8}" font-size="10" text-anchor="end" fill="#94a3b8">${y1}</text>
    <text x="${PL - 4}" y="${H - PB}" font-size="10" text-anchor="end" fill="#94a3b8">${y0}</text>
    <text x="${PL}" y="${H - 4}" font-size="10" fill="#94a3b8">0 km</text>
    <text x="${W - PR}" y="${H - 4}" font-size="10" text-anchor="end" fill="#94a3b8">${x1.toFixed(1)} km</text>
  </svg>`;
}

/* --------------------------- 筛选条 UI --------------------------- */
function uniq(key) {
  return [...new Set(routes.map(r => r[key]).filter(Boolean))];
}

function countFor(group, value) {
  const skip = { region: 'skipRegion', difficulty: 'skipDiff' }[group];
  return routes.filter(r => matches(r, { [skip]: true })
    && (group === 'region' ? r.region === value : r.difficulty === value)).length;
}

function buildFilterChips() {
  document.querySelectorAll('.chips').forEach(box => {
    const g = box.dataset.group;
    const vals = g === 'difficulty' ? ['休闲', '中等', '困难'] : uniq('region');
    box.innerHTML = vals.map(v =>
      `<button class="chip" data-group="${g}" data-val="${esc(v)}">${esc(v)}<span class="n"></span></button>`).join('');
    box.querySelectorAll('.chip').forEach(c => {
      c.onclick = () => {
        const set = g === 'region' ? state.regions : state.diffs;
        const v = c.dataset.val;
        set.has(v) ? set.delete(v) : set.add(v);
        refresh();
      };
    });
  });
}

function updateChips() {
  document.querySelectorAll('.chip').forEach(c => {
    const g = c.dataset.group, v = c.dataset.val;
    const set = g === 'region' ? state.regions : state.diffs;
    c.classList.toggle('on', set.has(v));
    const n = countFor(g, v);
    c.querySelector('.n').textContent = n ? n : '';
    c.style.opacity = n ? 1 : .45;
  });
}

document.getElementById('f-dist').onchange = e => { state.dist = e.target.value; refresh(); };
document.getElementById('f-family').onchange = e => { state.family = e.target.checked; refresh(); };
document.getElementById('f-water').onchange = e => { state.water = e.target.checked; refresh(); };
document.getElementById('f-wpt').onchange = e => { state.wpt = e.target.checked; refresh(); };
document.getElementById('f-sort').onchange = e => { state.sort = e.target.value; refresh(); };
let qt = null;
document.getElementById('f-q').oninput = e => {
  clearTimeout(qt);
  qt = setTimeout(() => {
    state.q = e.target.value; refresh();
    if (state.q.trim()) track('搜索', '关键词', state.q.trim());
  }, 180);
};
document.getElementById('btn-reset').onclick = () => {
  state.regions.clear(); state.diffs.clear();
  state.family = state.water = false; state.dist = 'all'; state.q = '';
  state.sort = 'distance'; state.selected = null;
  document.getElementById('f-dist').value = 'all';
  document.getElementById('f-family').checked = false;
  document.getElementById('f-water').checked = false;
  document.getElementById('f-sort').value = 'distance';
  document.getElementById('f-q').value = '';
  if (mapReady) map.getSource('sel').setData(emptyFC);
  backToList();
  if (map) map.fitBounds(JINHUA.bounds, { padding: 40, duration: 700 });
};
document.getElementById('btn-back').onclick = backToList;

/* 窄屏折叠：筛选条件默认收成一行，点「筛选」展开（宽屏这个按钮不出现） */
const barEl = document.getElementById('bar');
const filterToggle = document.getElementById('btn-filter-toggle');
function setFiltersOpen(open) {
  barEl.classList.toggle('open', open);
  filterToggle.setAttribute('aria-expanded', String(open));
}
filterToggle.onclick = () => setFiltersOpen(!barEl.classList.contains('open'));
// 窄屏搜索框只有一百多像素宽，长占位文案会被切掉半句，换成短的
const qInput = document.getElementById('f-q');
const Q_LONG = qInput.placeholder;
const Q_SHORT = IS_SPOTS ? '搜索点位' : '搜索路线 / 标注点';
function syncPlaceholder() {
  qInput.placeholder = window.matchMedia('(max-width: 900px)').matches ? Q_SHORT : Q_LONG;
}
syncPlaceholder();
// 拖到宽屏就把折叠状态丢掉，免得缩回来时莫名其妙是展开的
window.addEventListener('resize', () => {
  if (!window.matchMedia('(max-width: 900px)').matches) setFiltersOpen(false);
  syncPlaceholder();
});

document.querySelectorAll('#base-switch button').forEach(b => {
  b.onclick = () => { state.base = b.dataset.base; applyBase(); track('底图', '切换', state.base); };
});

// 点位那个复选框已下架（2026-09-26）。理由是它和「两个入口」长得像、做的事却不同
// （一个切列表、一个开关图层），并排摆着没人分得清；而且窄屏下 .map-tools 整块是
// display:none，手机上本来就够不到它。现在地图上点线**永远同屏**，
// state.spotsOn 恒为 true —— 别把这个字段删了，将来真要做「隐藏点位」时它还在。
// 一个点都还没有时，图例那行照旧藏起来。
/* 图例那行「点位」跟着数据里的类目走：图上是什么颜色，图例就得是什么颜色。
   原先写死一颗橙点（#c2410c）—— 那是在只有一个类目、也就它一种颜色的年代。
   加了「瀑布」这个深青色之后，图例就在说谎：图上是深青，图例里找不着。 */
const legendSpot = document.getElementById('legend-spot');
if (legendSpot && spots.length) {
  const kinds = [...new Set(spots.map(s => s.kind))];
  legendSpot.innerHTML = '<span>点位</span>' + kinds.map(k =>
    `<span class="kind"><i style="background:${KIND_COLOR[k] || SPOT_COLOR}"></i>${esc(k)}</span>`).join('');
}

/* 两个入口上的数量由数据填，别写死在 HTML 里（路线和点位天天在长）。
   首页两者都加载；/spots/ 那边也加载 routes.index.js（gzip 10KB）就是为了这个数字
   不撒谎 —— 真正的省是不加载 routes.geom.js（gzip 133KB），那一份照旧不加载。 */
const entryCntHike = document.getElementById('entry-cnt-hike');
const entryCntSpot = document.getElementById('entry-cnt-spot');
if (entryCntHike && routes.length) entryCntHike.textContent = routes.length;
if (entryCntSpot && spots.length) entryCntSpot.textContent = spots.length;

const spotsChk = document.getElementById('f-spots');
if (!spots.length) {
  if (spotsChk && spotsChk.parentElement) spotsChk.parentElement.hidden = true;
  const legendSpot = document.getElementById('legend-spot');
  if (legendSpot) legendSpot.hidden = true;
  state.spotsOn = false;
}
if (spotsChk) {
  spotsChk.checked = state.spotsOn;
  spotsChk.onchange = e => { state.spotsOn = e.target.checked; refresh(); };
}

/* --------------------------- 地图交互 --------------------------- */
function bindMapEvents() {
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
  const ROUTE_LAYERS = ['route-line'];

  map.on('mousemove', e => {
    // 点位压在路线上面，命中它就不再管路线，免得两个气泡打架
    const sp = state.spotsOn ? map.queryRenderedFeatures(e.point, { layers: ['spot-dot'] })[0] : null;
    const f = sp ? null : map.queryRenderedFeatures(e.point, { layers: ROUTE_LAYERS })[0];
    map.getCanvas().style.cursor = (sp || f) ? 'pointer' : '';
    map.setFilter('route-hover', ['==', ['get', 'id'], f ? f.properties.id : '__none__']);
    if (sp) {
      // 气泡里只放两样：是什么树、现在是不是时候。
      // 「时节」那句：有旬就按旬算相对时间；非季节性的点读数据里写明的 best_note；
      // 两样都没有就不出这一行 —— 「未填」不该被当成默认值糊在气泡里。
      const when = sp.properties.season || bestNote(sp.properties);
      popup.setLngLat(e.lngLat).setHTML(
        `<b>${esc(sp.properties.name)}</b><br>${esc(sp.properties.kind)}` +
        (when ? `<br><span style="color:#64748b">${esc(when)}</span>` : '')).addTo(map);
    } else if (f) {
      popup.setLngLat(e.lngLat).setHTML(
        `<b>${esc(f.properties.name)}</b><br>${f.properties.distance_km} km · 爬升 ${f.properties.ascent_m} m<br>
         <span style="color:#64748b">${esc(f.properties.region || '')} · ${f.properties.difficulty}</span>`).addTo(map);
    } else popup.remove();
  });
  map.on('mouseleave', () => { popup.remove(); map.setFilter('route-hover', ['==', ['get', 'id'], '__none__']); });
  map.on('click', 'route-line', e => {
    if (e.features[0]) select(e.features[0].properties.id);
  });
  map.on('click', 'spot-dot', e => {
    if (e.features[0]) selectSpot(e.features[0].properties.id);
  });

  map.on('click', 'anno-dot', e => {
    const p = e.features[0].properties;
    new maplibregl.Popup().setLngLat(e.lngLat)
      .setHTML(`<b>${esc(p.name)}</b>${p.ele ? '<br>' + Math.round(p.ele) + ' m' : ''}`).addTo(map);
    map.getCanvas().style.cursor = '';
  });
  map.on('mouseenter', 'anno-dot', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'anno-dot', () => { map.getCanvas().style.cursor = ''; });
}

/* 拖放：只拦默认行为，不再接受文件。不拦的话，用户往页面里拖个 GPX，
   浏览器会直接跳走打开那个文件，地图就没了 —— 这纯是防御动作，跟「导入」无关。 */
window.addEventListener('dragenter', e => { e.preventDefault(); });
window.addEventListener('dragover', e => { e.preventDefault(); });
window.addEventListener('drop', e => { e.preventDefault(); });

async function importFiles(files) {
  if (!files.length) return toast('没读到 .gpx 文件');
  let ok = 0, bad = [];
  for (const f of files) {
    try {
      const r = parseGpxText(await f.text(), f.name);
      // 双保险：id 相同，或两步路 TrackId 相同，都算已存在
      const dup = routes.find(x => x.id === r.id
        || (r.source.track_id && x.source && x.source.track_id === r.source.track_id));
      if (dup) { bad.push(f.name + '（已存在：' + dup.name + '）'); continue; }
      routes.push(r); ok++;
    } catch (err) { bad.push(f.name + '（' + err.message + '）'); }
  }
  refresh();
  toast(`导入 ${ok} 条${bad.length ? '，跳过 ' + bad.length + ' 条：' + bad.join('、') : ''}`);
}

/* 客户端解析两步路 GPX：与 tools/build_routes.py 同一套口径 */
function parseGpxText(text, filename) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const ns = n => [...doc.getElementsByTagNameNS('*', n)];
  const txt = (el, n) => { const x = el.getElementsByTagNameNS('*', n)[0]; return x ? (x.textContent || '').trim() : null; };

  const readPts = tag => ns(tag).map(p => ({
    lat: +p.getAttribute('lat'), lon: +p.getAttribute('lon'),
    ele: txt(p, 'ele') ? +txt(p, 'ele') : null, time: txt(p, 'time'),
  })).filter(p => isFinite(p.lat) && isFinite(p.lon));

  // 两步路有时导出「路线」（<rte>/<rtept>，计划轨迹，没有录制时间）而不是「轨迹」。
  // 与 build_routes.py 同口径：没有 trkpt 时退回 rtept，其余算法完全一致。
  let trkpts = readPts('trkpt');
  let geometryFrom = 'trk';
  if (trkpts.length < 2) {
    trkpts = readPts('rtept');
    geometryFrom = 'rte';
    if (trkpts.length < 2) throw new Error('没有轨迹点');
  }

  const wpts = ns('wpt').map(p => ({
    lat: +p.getAttribute('lat'), lon: +p.getAttribute('lon'),
    name: txt(p, 'name') || '', desc: txt(p, 'desc') || '',
    ele: txt(p, 'ele') ? +txt(p, 'ele') : null, time: txt(p, 'time'),
  }));

  const ext = {};
  const extEl = [...doc.documentElement.children].find(c => c.localName === 'extensions');
  if (extEl) [...extEl.children].forEach(c => { ext[c.localName] = (c.textContent || '').trim(); });

  let dist = 0, asc = 0, des = 0, ref = null;
  for (let i = 0; i < trkpts.length; i++) {
    if (i) dist += hav(trkpts[i - 1], trkpts[i]);
    const p = trkpts[i];
    if (p.ele == null) continue;
    if (ref == null) { ref = p.ele; continue; }
    const d = p.ele - ref;
    if (d >= 3) { asc += d; ref = p.ele; } else if (d <= -3) { des -= d; ref = p.ele; }
  }
  const eles = trkpts.filter(p => p.ele != null).map(p => p.ele);
  const times = trkpts.map(p => p.time).filter(Boolean);
  let hours = null;
  if (times.length > 1) {
    const a = Date.parse(times[0]), b = Date.parse(times[times.length - 1]);
    if (isFinite(a) && isFinite(b)) hours = +(((b - a) / 3600000).toFixed(2));
  } else if (ext.TimeUsed && +ext.TimeUsed > 0) hours = +(ext.TimeUsed / 3600000).toFixed(2);

  // 与 build_routes.py 同口径：显示名一律取文件名。GPX 里的 <name> 指望不上
  // （可能是录制时刻、可能是「时刻 + 真名」、也可能跟文件对不上），文件名才是
  // 审核过、与文件一一对得上的那一个。原始 <name> 仍存进 source.gpx_name 备查。
  const name = filename.replace(/\.gpx$/i, '');
  const desc = ext.description || '';
  const tags = (ext.TrackTags || '').split(/[,，、\s]+/).filter(Boolean);
  // 与 build_routes.py 同口径的第一步：PosStartName 里含且仅含一个县名才认。
  // 它是自由文本（「金华市义乌市上溪镇五星社村岩下村1号」），不能整串比对。
  // 这里不做行政边界判定（那要 77 KB 边界数据，只用于构建期）—— 认不出来就留空，不猜。
  const COUNTIES = ['婺城区', '金东区', '兰溪市', '义乌市', '东阳市', '永康市', '武义县', '浦江县', '磐安县'];
  const psHits = COUNTIES.filter(c => (ext.PosStartName || '').includes(c));
  const region = psHits.length === 1 ? psHits[0] : null;
  const distKm = +dist.toFixed(2), ascM = Math.round(asc);
  const difficulty = (distKm <= 8 && ascM <= 400) ? '休闲' : (distKm <= 15 && ascM <= 900) ? '中等' : '困难';
  // 与 tools/build_routes.py 同口径（两处口径不一致是这条的老毛病）：
  //   检索面 blob = 描述 + 标注点(名+描述) + tags   —— 含 tags
  //   可判断性 judgeable = 描述 + 标注点(名+描述)    —— **不含 tags**
  // tags 里是「徒步 / 爬山 / 外部导入」这类分类词，条条都有几个，拿它当「有文字可看」
  // 的依据等于没有依据，false/null 就永远分不开。
  const WKEYS = ['瀑布', '溪', '涧', '水潭', '深潭', '水源', '涉水'];
  const blob = desc + ' ' + wpts.map(w => w.name + w.desc).join(' ') + ' ' + tags.join(' ');
  const judgeable = (desc + ' ' + wpts.map(w => w.name + ' ' + w.desc).join(' ')).trim();
  const water = WKEYS.some(k => blob.includes(k));

  // 抽稀（约 4m 容差）。坐标必须写成 [lon,lat,ele] 三元组 —— 海拔要在几何里，
  // 否则前端画不出剖面（这里原先只存了 [lon,lat]，与 build_routes.py 口径不一致）。
  // 最高/最低点强制保留，保证剖面峰值等于 ele_max。
  const forced = [];
  let hi = -1, lo = -1;
  trkpts.forEach((p, i) => {
    if (p.ele == null) return;
    if (hi < 0 || p.ele > trkpts[hi].ele) hi = i;
    if (lo < 0 || p.ele < trkpts[lo].ele) lo = i;
  });
  if (hi >= 0) forced.push(hi);
  if (lo >= 0) forced.push(lo);
  const coords = rdp(trkpts.map(p => (p.ele == null ? [p.lon, p.lat] : [p.lon, p.lat, p.ele])),
    0.00004, forced);
  // id 规则必须和 tools/build_routes.py 一致，否则同一份 GPX 导两次会变成两条
  const id = 'tb_' + (ext.TrackId || name.replace(/[^\p{L}\p{N}_]+/gu, '_'));

  return {
    id, name, region, region_source: '两步路 PosStartName',
    difficulty, difficulty_reason: difficulty === '休闲' ? '≤8km 且爬升≤400m' : difficulty === '中等' ? '≤15km 且爬升≤900m' : '距离>15km 或爬升>900m',
    family: (distKm <= 8 && ascM <= 400 && (hours == null || hours <= 5)) ? true : null,
    family_reason: '距离≤8km、爬升≤400m、用时≤5h（系统判定）',
    has_water: water ? true : (judgeable ? false : null),
    water_reason: water ? '轨迹描述或标注点提到：' + WKEYS.filter(k => blob.includes(k)).join('、') : null,
    distance_km: distKm, ascent_m: ascM, descent_m: Math.round(des),
    ele_min: eles.length ? Math.round(Math.min(...eles)) : null,
    ele_max: eles.length ? Math.round(Math.max(...eles)) : null,
    hours, pause_hours: ext.PauseTime ? +(ext.PauseTime / 3600000).toFixed(2) : null,
    track_points: trkpts.length, waypoints: wpts.length,
    geometry_from: geometryFrom,
    start: { lon: trkpts[0].lon, lat: trkpts[0].lat },
    end: { lon: trkpts[trkpts.length - 1].lon, lat: trkpts[trkpts.length - 1].lat },
    tags, description: desc,
    annotations: wpts.filter(w => w.name || w.desc),
    source: {
      provider: '两步路(2bulu) · 本地导入', track_id: ext.TrackId || null,
      creator: ext.CreaterName || null,
      app_version: ext.ProductVersion || null, begin_time: ext.BeginTime || null, file: filename,
      // 上传者在 GPX 里写的名字（可能带录制时刻、也可能与文件名不同）。只备查，不显示。
      gpx_name: ext.name || null,
    },
    geometry: { type: 'LineString', coordinates: coords },
    imported: true,
  };
}

function hav(a, b) {
  const R = 6371.0088, r = Math.PI / 180;
  const dp = (b.lat - a.lat) * r, dl = (b.lon - a.lon) * r;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function rdp(points, eps, mustKeep) {
  if (points.length < 3) return points;
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  // mustKeep：必须保留的点下标（用来锁住最高/最低点，与 build_routes.py 同口径）
  if (mustKeep) for (const i of mustKeep) if (i >= 0 && i < points.length) keep[i] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    if (i1 <= i0 + 1) continue;
    const [x0, y0] = points[i0], [x1, y1] = points[i1];
    const dx = x1 - x0, dy = y1 - y0, seg = Math.hypot(dx, dy) || 1e-12;
    let best = -1, bi = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + x1 * y0 - y1 * x0) / seg;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = true; stack.push([i0, bi], [bi, i1]); }
  }
  return points.filter((_, i) => keep[i]);
}

/* --------------------------- 小工具 --------------------------- */
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => { el.hidden = true; }, 3600);
}
// map 得用 getter：这个对象是脚本末尾求值的，那时 map 还是 null，写死就永远是 null
/* isNew / NEW_DAYS 也挂出来：验「新」标记只能靠自测（真等 30 天不现实），
   探针要能在页面里直接调它，顺便能核对阈值。 */
window.__hike = { state, get routes() { return routes; }, get spots() { return spots; },
  filtered, select, selectSpot, isNew, NEW_DAYS, get map() { return map; } };
