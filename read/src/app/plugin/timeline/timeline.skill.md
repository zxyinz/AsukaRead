为插件类型 `timeline` 的已有任务生成实体随时间变化的数据。`title` 为卡片标题，可用 `description` 交代时间线主题，`time_unit` 说明统一数值单位。

`entities` 中每个实体包含当前插件内唯一的 `id`、`name` 和 `events`，可用 `type`、`description` 说明人物、国家、组织等稳定身份信息。描述不提前泄露某一时刻之后才成立的状态。

默认沿主线排列。需要独立分支时，用 `branch_from` 指向分出的实体 ID。仅在有明确合并依据时填写 `merge_into`，指向末条事件后汇入的实体 ID，省略时分支独立结束。同年发生的事件不自动分叉。

每个事件包含实体内唯一的 `id`、数值 `time`、可读 `time_label` 和 `title`，可加 `description` 说明经过。所有实体共享同一数值时间轴；同一 `time` 使用一致的时间标签。`time` 用于排序，不依赖 JavaScript 日期解析，公元前年份可使用负数，也可用按原文顺序递增的阶段数。不能把无法确定先后的时间标签擅自转换成精确日期；使用阶段数时明确其含义，保留原文时间的不确定性。

事件的 `changes` 保存该时刻起已经有原文依据的状态，每项为 `{"property":"属性名","value":"状态值"}`。界面在事件下方展示本次变化。对没有记录的前期状态，不将其推断为实体不存在，不通过后期状态倒推早期状态。状态终止或失效应在相应事件中明确更新该属性，例如原文明示的“已结束”，不要用空值代替未知事实。

```json
{
  "id": 1,
  "data": {
    "title": "两个国家的政体变化",
    "description": "示例结构；实际事件、时间及状态应以任务提供的原文为准。",
    "time_unit": "年",
    "entities": [
      {
        "id": "country-a",
        "name": "甲国",
        "type": "国家",
        "events": [
          {"id":"a-1","time":-200,"time_label":"公元前200年","title":"建立初始政体","changes":[{"property":"政体","value":"制度甲"}]},
          {"id":"a-2","time":-150,"time_label":"公元前150年","title":"实施制度改革","changes":[{"property":"政体","value":"制度乙"}]}
        ]
      },
      {
        "id": "country-b",
        "name": "乙国",
        "type": "国家",
        "events": [
          {"id":"b-1","time":-150,"time_label":"公元前150年","title":"建立组织体系","changes":[{"property":"组织形式","value":"结构丙"}]}
        ]
      }
    ]
  }
}
```

使用任务给出的数字 ID 调用 WritePluginData。修改时使用 EditPluginInstance 对 `/entities`、`/entities/0/events`、事件字段或 `/title` 增量编辑，保留稳定的实体和事件 ID。只整理已有材料，不虚构历史、人物经历、国家沿革或没有依据的状态变化。
