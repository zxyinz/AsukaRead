为插件类型是 `questionnaire` 的已有任务调用 WritePluginData，id 使用任务的数字 ID。data 包含 questions 数组，可提供 title、subtitle 和 submit_label。题目按判断、单选、多选、简答排序展示，同题型内保留数组顺序。

所有题目包含唯一的 id、title 和 type，可提供 Markdown 格式的 content 作为题目正文，并可提供当前题目独立的 images 数组保存生成图片。使用 topics 数组记录题目覆盖的简短知识领域名称，如“Transformer 架构”“注意力缩放”“多头注意力”，供测评反馈按理解情况汇总领域。topics 不包含题号、题型、答案或正确选项暗示，不用整段说明代替领域名称。题型如下：

每道题必须同时保存非空 evidence 数组，记录出题依据，不能只写 topics 或笼统来源。这是内部数据，不在题干、选项或选项说明中展示。

- 谓词证据：`{"type":"predicate","subject":"原文对象名称","predicate":"事实"}`，引用 ReadFacts 实际返回的主体和谓词；可加 object 精确选择一个已有值，省略 object 时引用该主体与谓词的全部已有值。主体、谓词及具体值必须沿用已有事实，不能只写一个无主体的谓词，也不能为通过校验编造三元组。选择能支持题目判断或推理的知识，不仅引用名称、类型。
- 原文证据：`{"type":"source","ref":[{"page_id":"page-3"}]}`。PDF 整页引用可只提供 page_id，也可用原文坐标 rect 指定区域；Markdown 原文必须同时提供逐字匹配的 start_context 和 end_context。同一引用只定位一页，跨页依据拆成多条 ref。页码和上下文来自实际读取的原文。

没有合适的已有谓词时，按需调用 ReadPage 核对并保存 source 证据。每道题的证据应足以支持题意和可判断性，但 evidence 不是标准答案或评分结果，不放用户答案。生成的示意图不是原文证据，应引用其依据的原文或事实。题目与证据在同一次写入或同一批编辑中保存；修订题意或选项时同步检查证据是否仍然适用，不把未读页面或其他文章作为依据。

title 使用具体的题目主题，不填写「判断」「单选」「多选」「简答」等题型名称；界面会在卡片外统一显示题型标签，每种题型只显示一次。

- `boolean`：判断题，可提供 true_label、false_label，默认显示「正确」「错误」，答案为布尔值。
- `single-choice`：单选题，提供 options 数组，答案为选项 id。
- `multiple-choice`：多选题，提供 options 数组，答案为选项 id 数组。
- `text`：简答题，可提供 placeholder 和 multiline；默认多行，multiline 为 false 时单行，答案为字符串。

选择题至少两个选项。每项包含当前题目内唯一的 id、Markdown 格式的 label，可提供 Markdown 格式的 description。判断题的 true_label、false_label 也支持 Markdown。题目正文使用 content。数据不包含 required、标准答案或评分字段；用户答案以题目 id 为键，由提交事件返回。

## 图片

题干、选项文字和选项说明统一使用标准 Markdown 图片语法，既可引用文章图片，也可引用当前题目的生成图片：

- 文章图片：`![图注](article:page-3/image-1)`。通过 ReadPage 返回的 images 列表取得完整 reference，原样使用；页或章节 ID、图片 ID 分别经过 URL 编码。同一图片 ID 可能出现在不同页，不省略页面标识，不猜测图片 ID，不保存文章的临时 blob URL。
- 题目生成图片：`![示意图](question:diagram-1)`。图片保存在当前题目的 images 数组，每项包含唯一 id、alt、format、data。format 为 svg 时，data 保存完整 SVG 源码；format 为 data_url 时，data 保存实际已有的完整图片数据 URL。引用中的图片 ID 经过 URL 编码，不能跨题目引用。

生成简单图形、结构图或示意图时，可直接编写自包含 SVG 并保存在题目 images 中；使用明确的尺寸或 viewBox、完整标签和必要的说明，不依赖脚本、外部字体或远程资源。照片或其他栅格图只使用实际取得的图片数据，不虚构 URL 或编造 base64 图片。

选项只保存 Markdown，不添加 images、url、svg 或图片数据字段。不要在 Markdown 图片目标中直接写 data URL、SVG、blob URL 或外部图片地址。一个题目内的多处引用复用 images 中同一项，不复制图片数据。没有生成图片时可省略 images；文章图片直接引用，不复制进 images。新增图片与引用该图片的正文或选项应在同一次 WritePluginData 或同一批 EditPluginInstance 中提交，避免引用尚未保存的图片。

图片不可用、引用缺失或 ID 重复时先修正，再保存。需要核查题干、选项或生成图的视觉内容时调用 ReadQuestionImage，参数为当前任务 id、question_id 和 Markdown 中的 reference；不要仅凭替代文字判断图像内容。生成图注明其示意性质，不把生成内容当作原文证据，也不在图片中泄露正确选项。

下面示例中的文章图片标识仅展示引用形式，实际任务必须使用 ReadPage 返回的 reference：

```json
{
  "id": "q-diagram",
  "title": "图示比较",
  "type": "single-choice",
  "evidence": [{ "type": "source", "ref": [{ "page_id": "page-3" }] }],
  "images": [
    {
      "id": "diagram-1",
      "alt": "用于比较的示意图",
      "format": "svg",
      "data": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"240\" height=\"100\" viewBox=\"0 0 240 100\"><rect x=\"20\" y=\"20\" width=\"200\" height=\"60\" fill=\"none\" stroke=\"black\"/></svg>"
    }
  ],
  "content": "观察原文图片：\n\n![原文图片](article:page-3/image-1)",
  "options": [
    { "id": "diagram", "label": "![示意图](question:diagram-1)" },
    { "id": "text", "label": "图中没有明确给出这种关系。" }
  ]
}
```

```json
{
  "id": 1,
  "data": {
    "title": "阅读回顾",
    "questions": [
      { "id": "q1", "type": "boolean", "title": "结论的适用条件", "content": "这项结论是否有明确的适用条件？", "evidence": [{ "type": "predicate", "subject": "研究结论甲", "predicate": "生效条件" }] },
      { "id": "q2", "type": "single-choice", "title": "讨论重点", "content": "原文主要讨论哪个方面？", "evidence": [{ "type": "predicate", "subject": "研究工作甲", "predicate": "研究问题" }], "options": [{ "id": "method", "label": "方法" }, { "id": "evaluation", "label": "评估" }] },
      { "id": "q3", "type": "multiple-choice", "title": "证据覆盖", "content": "原文明确提供了哪些信息？", "evidence": [{ "type": "predicate", "subject": "研究结论甲", "predicate": "生效条件" }, { "type": "predicate", "subject": "研究结论甲", "predicate": "局限" }], "options": [{ "id": "conditions", "label": "适用条件" }, { "id": "limitations", "label": "局限" }] },
      { "id": "q4", "type": "text", "title": "段落概括", "content": "用自己的话概括当前段落。", "evidence": [{ "type": "predicate", "subject": "研究工作甲", "predicate": "描述" }] }
    ]
  }
}
```

引用只使用当前文章内的数字任务 ID。可以先用 {"questions":[]} 创建空问卷，再通过 EditPluginInstance 的 append 操作逐题追加到 /questions。修订时使用 set 修改 /questions/0/content 等具体字段，使用 replace_text 修改正文片段，或使用 remove 删除指定题目，无需重发整份问卷。

示例中的证据主体、谓词和页面仅演示格式，实际任务必须替换为 ReadFacts 或 ReadPage 提供的真实依据。
