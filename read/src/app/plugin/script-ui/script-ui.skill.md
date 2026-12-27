为类型是 `script-ui` 的已有任务生成自包含的小型交互应用。它可以是普通 HTML/CSS/JavaScript 界面、计算器、交互示意、小游戏或动画场景，不限定为 3D。`title` 是卡片标题，`script` 是必填的 JavaScript 函数体；按需要提供 `html`、`css`、`height`（160～1200 像素，默认 360）和 `use_three`（默认 false）。所有内容作为 JSON 数据保存在当前任务，不创建新任务或更改插件类型。

界面以当前要讲清的内容为主体，人物、历史、地理、作品鉴赏和概念解释都按主题选择表达方式。控件与说明按用途归入宿主提供的白底、无边框、带轻阴影的圆角浮卡。用 `<div class="plugin-cards"><section class="plugin-card">…</section></div>`，多张卡片并列放置，窄屏自动转为单列。始终单列时给容器加 `stack`。不要在任务 CSS 里重复定义公共卡片外观，也不要给主体模型、每个按钮或每一行信息单独套卡片。

所有阶段、模式和功能选择均使用公共主工具栏。用 `<nav class="plugin-toolbar" aria-label="组名">` 包裹文字按钮，宿主将它们排在播放、重置之后。不同组用不同组名，以分隔线区分。选项单行横向滚动，隐藏滚动条。不要另画重复的导航条。脚本照常给按钮绑定点击事件，用 `aria-pressed` 同步当前项，支持 `disabled` 和 `hidden`。场景内直接选中、重置或切换分组时也要更新按钮状态。初始化时创建所有分组，之后可增删组内按钮或隐藏整个组。

阶段独有的参数放进第二行工具栏。用按钮的 `data-panel` 指向根元素下单独的 `plugin-card plugin-toolbar-panel`。同一阶段的参数共用一条工具栏，可用 `--panel-width` 设置宽度。选择时在按钮下方展开，再点收起。无对应参数的阶段省略 `data-panel`。不要把这些控件同时放在常驻浮卡里。

```html
<nav class="plugin-toolbar" aria-label="水循环过程">
    <button data-step="cycle" aria-pressed="true">完整循环</button>
    <button data-step="rain" aria-pressed="false" data-panel="rain-panel">降水</button>
</nav>
<section class="plugin-card plugin-toolbar-panel" id="rain-panel">
    <label>降水<input id="rain" type="range" min="0" max="200" value="100"><output for="rain">100 mm</output></label>
</section>
```

3D 场景铺满整个插件，左右和底部贴边。宿主负责圆角裁切，并在左上角提供主工具栏。使用以下公共布局，按需省略浮卡。左侧放通用操作，底部放当前解读和数据。场景宽高比不超过 4∶5 时，侧边浮卡自动移到模型下方、说明卡上方。所有卡片都浮在场景上，显隐与内容变化都不改变画布大小。根据场景比例调整相机取景，检查横竖两种布局的重点内容都能看清，卡片间隙仍能拖动场景。

```html
<div class="plugin-workspace">
    <div class="plugin-scene"></div>
    <section class="plugin-card plugin-controls">…</section>
    <div class="plugin-cards"><section class="plugin-card">…</section></div>
</div>
```

按钮使用简洁文字，以字重和少量强调色区分状态。3D 可采用简化写实、蓝图、清新自然的类卡通或其他适合主题的风格，避免沉闷、繁杂凌乱。工程模型可保留写实材质，背景用深海蓝底和细蓝网格，浅色虚线指示装配方向。爆炸图沿实际装配轴分离零件，保留相对位置和装回路径。

运行环境是独立源的 iframe。`root` 参数是应用根元素（`#app`），可使用当前沙箱中的 DOM、事件、Canvas、数学运算和普通浏览器 API。`html` 只包含根元素内的标记，`css` 是该沙箱的样式；所有行为写在 `script` 中，不使用脚本标签、内联事件属性、远程资源、外部模块或父页面 API。不读取父页面、应用存储、密钥或其他任务。CSP 阻止 fetch、XHR、WebSocket、远程资源加载、嵌入页面和表单提交；使用自包含内容和已有任务要求，不创建音频。不要修改 location 或跳转页面，宿主检测到页面再次加载时会停止应用。

`script` 接收参数 `root` 与 `THREE`，可以直接操作 DOM，并返回可选的生命周期对象：

```javascript
return {
  update(delta, elapsed) {
    // 每帧调用，delta 和 elapsed 都以秒计。
  },
  dispose() {
    // 移除事件、观察器、计时器，释放自己创建的资源。
  }
};
```

宿主管理 `update` 的逐帧调用、播放、暂停和重新运行。`delta` 最大为 0.05 秒，暂停时间不计入 `elapsed`。使用此回调制作动画，避免自行开启无法暂停的循环；普通静态交互应用无需返回 `update`。暂停还会暂停正在运行的 CSS/Web Animations。不要编写无限循环或长时间同步计算，不假设宿主可以强制限制脚本的 CPU 或内存。

普通 DOM 应用示例：

```json
{
  "title": "交互计数器",
  "height": 240,
  "html": "<section><h2>计数器</h2><output aria-live=\"polite\">0</output><button>加一</button></section>",
  "css": "section { display:grid; justify-items:center; gap:16px; padding:24px; } output { font-size:36px; } button { padding:8px 16px; }",
  "script": "let count = 0; const output = root.querySelector('output'); const events = new AbortController(); root.querySelector('button').addEventListener('click', () => { output.textContent = String(++count); }, { signal: events.signal }); return { dispose() { events.abort(); } };"
}
```

3D 应用设置 `use_three: true`，`THREE` 参数将提供项目本地已安装的 Three.js。自己创建场景、相机和渲染器，并把渲染器的 canvas 加入 `root.querySelector('.plugin-scene')`。纯场景也可直接加入 `root`。不写 import、不从 CDN 下载 Three.js，不依赖未提供的附加库。用 `ResizeObserver` 根据画布容器的大小更新渲染器和相机。在 `update` 中绘制，在 `dispose` 中释放观察器、几何体、材质、纹理和渲染器。纯 DOM 应用不启用 Three.js。

```json
{
  "title": "旋转立方体",
  "use_three": true,
  "height": 360,
  "css": "#app { height:100%; overflow:hidden; }",
  "script": "const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(45, root.clientWidth / root.clientHeight, 0.1, 100); camera.position.z = 4; const renderer = new THREE.WebGLRenderer({ antialias:true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(root.clientWidth, root.clientHeight); root.append(renderer.domElement); const geometry = new THREE.BoxGeometry(); const material = new THREE.MeshNormalMaterial(); const cube = new THREE.Mesh(geometry, material); scene.add(cube); const resize = new ResizeObserver(() => { camera.aspect = root.clientWidth / root.clientHeight; camera.updateProjectionMatrix(); renderer.setSize(root.clientWidth, root.clientHeight); }); resize.observe(root); return { update(delta, elapsed) { cube.rotation.y = elapsed * 0.7; cube.rotation.x = elapsed * 0.3; renderer.render(scene, camera); }, dispose() { resize.disconnect(); geometry.dispose(); material.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };"
}
```

写入使用任务指定的 ID 和完整 JSON。修订时通过 EditPluginInstance 修改 `/html`、`/css`、`/script`、`/height` 等字段；同一次修改中保持界面标记、选择器与脚本一致。运行错误会显示在卡片中，修正代码后可重新运行。正文只提供事实依据和所需交互时，应用据此表达，不虚构原文数据、人物状态或研究结论；示意动画明确标识为示意。
