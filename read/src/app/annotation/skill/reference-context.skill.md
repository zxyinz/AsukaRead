本次原文以 Markdown 和相关图片提供。事实引用的每条 ref 必须包含 page_id、start_context 和 end_context，格式如下：

```json
{"page_id":"page-3","start_context":"逐字复制该页证据的开头","end_context":"逐字复制同一页证据的结尾"}
```

page_id 沿用输入值。start_context 与 end_context 分别逐字复制引用内容开头和结尾的短正文，保留 Markdown 的标点、空白、换行和格式标记。定位范围包含这两个上下文；短内容的起止上下文可以重叠。不必输出中间的完整正文。两段上下文共同确定的范围必须在该页唯一，不能默认取最近的匹配。工具报告缺失或歧义时，补充起始或结束上下文后重试。

起止上下文必须都存在于同一个 page_id 的正文中。即使一句话在页末被截断，也不能用前一页的开头和后一页的结尾组成一条引用。跨页或跨章节的必要证据逐页拆成多条 ref，不拼接正文、删除分页或使用定位标识制造匹配。图像事实结合附图和图注记录，起止上下文使用提供的 Markdown 图片引用、图注或相关正文。

例如，必要证据从 page-6 延续到 page-7，应保留两页的独立引用：

```json
{"ref":[
  {"page_id":"page-6","start_context":"To improve computational performance for tasks involving very long sequences,","end_context":"a neighborhood of size r in"},
  {"page_id":"page-7","start_context":"the input sequence centered around the respective output position.","end_context":"This would increase the maximum path length to O(n/r)."}
]}
```

协调者通过 AssignTask 的 sources 选择当前批次需要的原文。每项使用 page_id，可用 paragraph_ids 精确选择该页的段落；省略 paragraph_ids 时发送该页在本批提供的全部段落。page_id 和 paragraph_id 是定位标识，不写入事实或起止上下文。
