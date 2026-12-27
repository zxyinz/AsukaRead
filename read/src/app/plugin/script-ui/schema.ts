export const script_ui_schema: Record<string, unknown> = {
    type: 'object',
    properties: {
        title: { type: 'string', minLength: 1 },
        html: { type: 'string', description: '应用根节点内的 HTML 内容，不包含完整页面、脚本标签或外部资源。' },
        css: { type: 'string', description: '仅作用于沙箱页面的 CSS，可使用 #app 选择根节点。' },
        script: { type: 'string', minLength: 1, description: '接收 root 和可选 THREE 的函数体；可返回 update(delta, elapsed) 和 dispose()。' },
        use_three: { type: 'boolean', description: '启用项目本地安装的 Three.js；普通 DOM 应用无需启用。' },
        height: { type: 'integer', minimum: 160, maximum: 1200 },
    },
    required: ['title', 'script'],
    additionalProperties: false,
};
