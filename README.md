# OpenClaw Model Manager

<p>
  <a href="./README.md"><img src="https://img.shields.io/badge/Docs-English-2563EB?style=flat-square" alt="English" /></a>
  <a href="./README.zh-CN.md"><img src="https://img.shields.io/badge/%E6%96%87%E6%A1%A3-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-64748B?style=flat-square" alt="简体中文" /></a>
</p>

A local web management panel for visually configuring and managing OpenClaw model settings.

## Features

- 🔄 **Primary Model Switching**: Select the active primary model from a dropdown menu
- 📋 **Fallback Chain Management**: Drag and drop to reorder fallback model priorities
- 🏢 **Provider Management**: Add, edit, and delete custom model providers
- 🔐 **Authentication Status**: View OAuth and API Key connection status
- 💾 **Configuration Presets**: Save and switch between model configuration presets

## Quick Start

### Development Mode (Multi-file, changes apply immediately)
```bash
npm run dev                # Localhost access
npm run dev:lan            # LAN access
```

### Packaged Mode (Bundled single file + standalone executables via `pkg`)
```bash
npm run build              # Generate dist/openclaw-model-manager.js
npm run pkg                # Generate executables for all 3 platforms
npm run pkg:win            # Windows only
npm run pkg:mac            # macOS only
npm run pkg:linux          # Linux only
```

## Project Structure

```
├── server.js              # Backend server (development)
├── public/                # Frontend files (development)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── scripts/build.js       # Build script (bundles into a single file)
├── dist/                  # Build output
└── presets.json           # Saved presets storage
```

## Automatic Config File Detection

1. `--config-dir` command-line argument
2. `.openclaw/openclaw.json` in the current working directory
3. `~/.openclaw/openclaw.json` in the user home directory

## License

MIT
