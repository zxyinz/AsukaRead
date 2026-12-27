使用 ReadDecorations({"type":"{{decoration_type}}"}) 查询已有方案。使用 {{write_tool}}({"decorations":[...]}) 提交新方案，每项包含 title、analysis、metadata、ranges。

analysis 简述正文依据及设计理由。ranges 为非空范围列表，每项为 {"start":{"section_id":1,"paragraph_id":1},"end":{"section_id":1,"paragraph_id":2}}，编号从 1 开始，包含首尾段落。范围必须来自当前阶段提供的正文或全书概览中标明的坐标。

同一方案适用于多处时放在同一项 ranges 中。没有合适建议时提交 {"decorations":[]}。
