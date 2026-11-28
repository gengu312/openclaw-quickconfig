# OpenClaw Model Manager

<p>
  <a href="./README.md"><img src="https://img.shields.io/badge/Docs-English-64748B?style=flat-square" alt="English" /></a>
  <a href="./README.zh-CN.md"><img src="https://img.shields.io/badge/%E6%96%87%E6%A1%A3-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-2563EB?style=flat-square" alt="简体中文" /></a>
</p>

本地 Web 管理面板，用于可视化管理 OpenClaw 的模型配置。

## 功能特性

- 🔄 **主模型切换**：下拉选择当前使用的主模型
- 📋 **备选链管理**：拖拽排序备选模型优先级
- 🏢 **服务商管理**：添加/编辑/删除自定义模型服务商
- 🔐 **认证状态**：查看 OAuth 和 API Key 状态
- 💾 **预设方案**：保存和切换模型配置预设

## 快速开始

### 开发模式（多文件，修改后即时生效）
```bash
npm run dev                # 本地访问
npm run dev:lan            # 局域网访问
```

### 打包模式（自动合并为单文件 + pkg 生成可执行文件）
```bash
npm run build              # 生成 dist/openclaw-model-manager.js
npm run pkg                # 生成三平台可执行文件
npm run pkg:win            # 仅 Windows
npm run pkg:mac            # 仅 macOS
npm run pkg:linux          # 仅 Linux
```

## 项目结构

```
├── server.js              # 后端服务器（开发用）
├── public/                # 前端文件（开发用）
│   ├── index.html
│   ├── style.css
│   └── app.js
├── scripts/build.js       # 构建脚本（合并为单文件）
├── dist/                  # 构建输出
└── presets.json           # 预设存储
```

## 配置文件自动检测

1. `--config-dir` 命令行参数
2. 当前目录下的 `.openclaw/openclaw.json`
3. 用户目录 `~/.openclaw/openclaw.json`

## 许可证

MIT
