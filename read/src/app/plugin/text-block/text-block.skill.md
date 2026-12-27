为插件类型是 `text-block` 的已有任务调用 WritePluginData，id 使用任务的数字 ID，data 包含必填的 `title` 和 `text` 字符串。title 是简短、明确的纯文本标题，直接显示在卡片标题栏，不使用“文本块”或任务 ID 作为标题。text 是正文，使用 Markdown，可包含分节标题、列表、链接、代码块、表格和数学公式；不在正文开头重复卡片标题。正文由文本插件独立解析和排版，不写 HTML 页面或组件代码。

```json
{
  "id": 1,
  "data": { "title": "方法要点", "text": "- 保留适用条件。\n- 区分结论与假设。" }
}
```

实例只使用当前文章内的数字 ID。也可先用 {"title":"方法要点","text":""} 创建空文本块，再逐段追加。后续使用 EditPluginInstance 增量修改：set 到 /title 可修改卡片标题；append 到 /text 可追加 Markdown；replace_text 可只替换唯一匹配的片段，无需重发完整文本。

```json
{
  "id": 1,
  "edits": [{ "op": "append", "path": "/text", "value": "\n\n### 局限\n\n仅在原文明示条件下成立。" }]
}
```

多张相关图片用 `<image-gallery>` 组成一组，每个 `<image>` 内第一行写图片地址，第二行可写 Markdown 出处链接。出处显示在对应图片底部，鉴赏说明写在组下方。

```markdown
<image-gallery>
<image>https://example.org/a.jpg
[作者 · 年代](https://example.org/source-a)</image>
<image>https://example.org/b.jpg
[作品 · 馆藏](https://example.org/source-b)</image>
</image-gallery>
```

正文内嵌地图时，在 `<map>` 内直接写地图插件的 data JSON，包含 title、center、zoom、locations，可选 paths。图库和地图各自独立成段。

```markdown
<map>
{"title":"成都","center":{"lat":30.66,"lng":104.06},"zoom":10,"locations":[{"id":"chengdu","label":"成都","position":{"lat":30.66,"lng":104.06}}]}
</map>
```
