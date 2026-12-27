为已有 `map` 任务生成 Google Maps 地图插件，使用任务指定的数字 ID 调用 WritePluginData。data 包含 title、center、zoom 和 locations，可包含 paths。title 为简短、明确的标题，显示在插件卡片标题栏。API 密钥由应用系统设置提供，不在插件 JSON、任务要求或回复中填写密钥。

center、location.position 和 path.points 的坐标均使用 `{ "lat": 纬度, "lng": 经度 }`，纬度范围 -90 至 90，经度范围 -180 至 180。zoom 为 0 至 22 的地图缩放级别。locations 是地点列表，每项包含任务内唯一 id、label 和 position，可补充纯文本 description。paths 为按原文顺序连接的路径，每项包含唯一 id、至少两个 points，可提供 label 及六位十六进制 color。

地点图标和 label 显示在同一个白色胶囊中。地点可提供 icon，使用项目 Material Icons 图标名称，例如 museum、school、park；不填写时默认使用定位图钉 location_on。

只标注原文或任务明确提供且可定位的地点与路线。无法确定坐标时保留材料不足，不猜测精确位置，不把示意连线表述为实测边界或实际导航路线。当前地图展示地理位置，不能还原未提供的历史疆界。标签和描述为纯文本，不写 HTML 或 JavaScript。

```json
{
  "id": 4,
  "data": {
    "title": "地理观测点",
    "center": { "lat": 39.9, "lng": 116.4 },
    "zoom": 8,
    "locations": [
      { "id": "north", "label": "北侧观测点", "position": { "lat": 40.1, "lng": 116.4 }, "description": "任务提供的北侧观测点。" },
      { "id": "south", "label": "南侧观测点", "position": { "lat": 39.7, "lng": 116.4 }, "description": "任务提供的南侧观测点。" }
    ],
    "paths": [ { "id": "transect", "label": "观测剖面示意", "points": [ { "lat": 40.1, "lng": 116.4 }, { "lat": 39.7, "lng": 116.4 } ], "color": "#3972b8" } ]
  }
}
```

示例坐标仅说明数据结构，不在未提供相关地点的任务中复用。先写入包含空 locations 数组的完整数据块，再使用 EditPluginInstance 追加 /locations 或 /paths。更新地点时保留既有 id，修改 center 或 zoom 调整地图视野，不必重写整个实例。
