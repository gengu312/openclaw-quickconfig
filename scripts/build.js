#!/usr/bin/env node
/**
 * 构建脚本：将多文件版本合并为单文件，用于 pkg 打包
 * 
 * 使用方式：node scripts/build.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const OUTPUT = path.join(ROOT, 'dist', 'openclaw-model-manager.js');

// 读取前端文件
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(PUBLIC, 'style.css'), 'utf8');
const js = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');

// 压缩 CSS（移除注释和多余空白）
function minifyCSS(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .trim();
}

// 构建内嵌 HTML
const embeddedHTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OpenClaw Model Manager</title>
  <style>${minifyCSS(css)}</style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🦞 OpenClaw Model Manager</h1>
      <button class="btn" onclick="reloadGateway()">🔄 重载网关</button>
    </header>
    <div id="app"><div class="loading">加载中...</div></div>
  </div>
  <div class="modal-overlay" id="modal"><div class="modal" id="modal-content"></div></div>
  <div class="toast" id="toast"></div>
  <script>${js}</script>
</body>
</html>`;

// 读取 server.js 模板
const serverCode = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

// 替换静态文件服务为内嵌 HTML
const bundledCode = `#!/usr/bin/env node
/**
 * OpenClaw Model Manager - 跨平台独立可执行文件
 * 自动生成，请勿手动编辑
 * 
 * 使用方式:
 *   ./openclaw-model-manager                    # 默认 localhost:18790
 *   ./openclaw-model-manager --port=8080        # 自定义端口
 *   ./openclaw-model-manager --host=0.0.0.0     # 监听所有网络接口
 *   ./openclaw-model-manager --config-dir=/path # 指定配置目录
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

// ==================== 命令行参数解析 ====================

function parseArgs() {
  const args = { port: 18790, host: 'localhost', configDir: null };
  
  for (const arg of process.argv.slice(2)) {
    if (arg === '--help' || arg === '-h') {
      console.log(\`
🦞 OpenClaw Model Manager

Usage: openclaw-model-manager [options]

Options:
  --port=PORT        监听端口 (默认: 18790)
  --host=HOST        绑定地址 (默认: localhost)
                     使用 0.0.0.0 允许局域网/外网访问
  --config-dir=PATH  指定 OpenClaw 配置目录
  --help, -h         显示帮助信息

示例:
  openclaw-model-manager                           # 本地访问
  openclaw-model-manager --host=0.0.0.0            # 局域网访问
  openclaw-model-manager --port=8080 --host=0.0.0.0  # 自定义端口+局域网
\`);
      process.exit(0);
    }
    if (arg.startsWith('--port=')) args.port = parseInt(arg.split('=')[1]) || 18790;
    if (arg.startsWith('--host=')) args.host = arg.split('=')[1];
    if (arg.startsWith('--config-dir=')) args.configDir = arg.split('=')[1];
  }
  
  return args;
}

const ARGS = parseArgs();

// ==================== 路径配置 ====================

function getOpenClawDir() {
  if (ARGS.configDir && fs.existsSync(ARGS.configDir)) return ARGS.configDir;
  const cwdDir = path.join(process.cwd(), '.openclaw');
  if (fs.existsSync(cwdDir) && fs.existsSync(path.join(cwdDir, 'openclaw.json'))) return cwdDir;
  return path.join(os.homedir(), '.openclaw');
}

const OPENCLAW_DIR = getOpenClawDir();
const CONFIG_PATH = path.join(OPENCLAW_DIR, 'openclaw.json');
const AUTH_PROFILES_PATH = path.join(OPENCLAW_DIR, 'agents', 'main', 'agent', 'auth-profiles.json');
const PRESETS_PATH = path.join(process.cwd(), 'presets.json');

// ==================== 工具函数 ====================

function readJsonFile(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function writeJsonFile(p, d) {
  try {
    if (fs.existsSync(p)) fs.copyFileSync(p, p + '.bak');
    const t = p + '.tmp';
    fs.writeFileSync(t, JSON.stringify(d, null, 2), 'utf8');
    fs.renameSync(t, p);
    return true;
  } catch { return false; }
}
function validateConfig(c) { const m = c.gateway?.tailscale?.mode; if (m === 'serve' || m === 'funnel') { if (!c.gateway) c.gateway = {}; c.gateway.bind = 'loopback'; } return c; }
function maskApiKey(k) { if (!k || k.length < 10) return '***'; return k.substring(0, 6) + '...' + k.substring(k.length - 4); }
function formatTimeRemaining(e) { const d = e - Date.now(); if (d <= 0) return '已过期'; const h = Math.floor(d / 3600000); const dy = Math.floor(h / 24); if (dy > 0) return dy + 'd后'; if (h > 0) return h + 'h后'; return '即将过期'; }
function getAllModels(c) {
  const m = [], p = c.models?.providers || {};
  for (const [n, pv] of Object.entries(p)) for (const md of pv.models || []) m.push({ id: n + '/' + md.id, name: md.name || md.id, provider: n, api: md.api || pv.api });
  const dm = c.agents?.defaults?.models || {};
  for (const id of Object.keys(dm)) if (!m.find(x => x.id === id)) m.push({ id, name: dm[id].alias || id, provider: id.split('/')[0], api: 'unknown' });
  return m;
}
function getNetworkAddresses() {
  const a = [], i = os.networkInterfaces();
  for (const [n, nets] of Object.entries(i)) for (const net of nets || []) if (net.family === 'IPv4' && !net.internal) a.push({ name: n, address: net.address });
  return a;
}
function reloadGateway() {
  return new Promise(r => {
    const p = os.platform();
    const cmd = p === 'win32' ? 'openclaw gateway restart' : p === 'darwin' ? 'launchctl unload ~/Library/LaunchAgents/ai.openclaw.gateway.plist && launchctl load ~/Library/LaunchAgents/ai.openclaw.gateway.plist' : 'systemctl --user restart openclaw-gateway || openclaw gateway restart';
    exec(cmd, e => r(e ? { success: false, error: e.message } : { success: true }));
  });
}

// ==================== API 处理 ====================

async function parseBody(req) { return new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); }); }
function sendJson(res, d, s = 200) { res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(d)); }

async function handleApi(req, res, pathname) {
  const method = req.method;
  if (method === 'GET' && pathname === '/api/config') {
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    const sc = JSON.parse(JSON.stringify(c));
    if (sc.models?.providers) for (const p of Object.values(sc.models.providers)) if (p.apiKey) p.apiKey = maskApiKey(p.apiKey);
    sc._availableModels = getAllModels(c);
    return sendJson(res, sc);
  }
  if (method === 'GET' && pathname === '/api/auth-profiles') {
    const ap = readJsonFile(AUTH_PROFILES_PATH); if (!ap) return sendJson(res, { profiles: {}, usageStats: {} });
    const sp = { profiles: {}, usageStats: ap.usageStats || {} };
    for (const [k, p] of Object.entries(ap.profiles || {})) sp.profiles[k] = { type: p.type, provider: p.provider, email: p.email, expires: p.expires, expiresIn: p.expires ? formatTimeRemaining(p.expires) : null, key: p.key ? maskApiKey(p.key) : null };
    return sendJson(res, sp);
  }
  if (method === 'POST' && pathname === '/api/config/model/primary') {
    const b = await parseBody(req); if (!b.model) return sendJson(res, { error: '缺少 model 参数' }, 400);
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    if (!c.agents) c.agents = {}; if (!c.agents.defaults) c.agents.defaults = {}; if (!c.agents.defaults.model) c.agents.defaults.model = {};
    c.agents.defaults.model.primary = b.model;
    if (!c.agents.defaults.models) c.agents.defaults.models = {}; if (!c.agents.defaults.models[b.model]) c.agents.defaults.models[b.model] = {};
    if (!writeJsonFile(CONFIG_PATH, validateConfig(c))) return sendJson(res, { error: '保存配置失败' }, 500);
    return sendJson(res, { success: true, primary: b.model });
  }
  if (method === 'POST' && pathname === '/api/config/model/fallbacks') {
    const b = await parseBody(req); if (!Array.isArray(b.fallbacks)) return sendJson(res, { error: 'fallbacks 必须是数组' }, 400);
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    if (!c.agents) c.agents = {}; if (!c.agents.defaults) c.agents.defaults = {}; if (!c.agents.defaults.model) c.agents.defaults.model = {};
    c.agents.defaults.model.fallbacks = b.fallbacks;
    if (!c.agents.defaults.models) c.agents.defaults.models = {}; for (const m of b.fallbacks) if (!c.agents.defaults.models[m]) c.agents.defaults.models[m] = {};
    if (!writeJsonFile(CONFIG_PATH, validateConfig(c))) return sendJson(res, { error: '保存配置失败' }, 500);
    return sendJson(res, { success: true, fallbacks: b.fallbacks });
  }
  if (method === 'POST' && pathname === '/api/config/provider') {
    const b = await parseBody(req); if (!b.name || !b.config) return sendJson(res, { error: '缺少参数' }, 400);
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    if (!c.models) c.models = { mode: 'merge', providers: {} }; if (!c.models.providers) c.models.providers = {};
    c.models.providers[b.name] = b.config;
    if (!writeJsonFile(CONFIG_PATH, validateConfig(c))) return sendJson(res, { error: '保存配置失败' }, 500);
    return sendJson(res, { success: true });
  }
  if (method === 'DELETE' && pathname.startsWith('/api/config/provider/')) {
    const n = decodeURIComponent(pathname.split('/').pop());
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    if (c.models?.providers?.[n]) { delete c.models.providers[n]; if (!writeJsonFile(CONFIG_PATH, validateConfig(c))) return sendJson(res, { error: '保存配置失败' }, 500); }
    return sendJson(res, { success: true });
  }
  if (method === 'GET' && pathname === '/api/presets') return sendJson(res, readJsonFile(PRESETS_PATH) || { presets: [] });
  if (method === 'POST' && pathname === '/api/presets') {
    const b = await parseBody(req); if (!b.name) return sendJson(res, { error: '缺少 name 参数' }, 400);
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    const ps = readJsonFile(PRESETS_PATH) || { presets: [] };
    const np = { name: b.name, createdAt: new Date().toISOString(), primary: c.agents?.defaults?.model?.primary, fallbacks: c.agents?.defaults?.model?.fallbacks || [] };
    const i = ps.presets.findIndex(p => p.name === b.name); if (i >= 0) ps.presets[i] = np; else ps.presets.push(np);
    if (!writeJsonFile(PRESETS_PATH, ps)) return sendJson(res, { error: '保存预设失败' }, 500);
    return sendJson(res, { success: true, preset: np });
  }
  if (method === 'POST' && pathname === '/api/presets/apply') {
    const b = await parseBody(req); if (!b.name) return sendJson(res, { error: '缺少 name 参数' }, 400);
    const ps = readJsonFile(PRESETS_PATH) || { presets: [] }; const p = ps.presets.find(x => x.name === b.name); if (!p) return sendJson(res, { error: '预设不存在' }, 404);
    const c = readJsonFile(CONFIG_PATH); if (!c) return sendJson(res, { error: '无法读取配置文件' }, 500);
    if (!c.agents) c.agents = {}; if (!c.agents.defaults) c.agents.defaults = {}; if (!c.agents.defaults.model) c.agents.defaults.model = {};
    c.agents.defaults.model.primary = p.primary; c.agents.defaults.model.fallbacks = p.fallbacks;
    if (!writeJsonFile(CONFIG_PATH, validateConfig(c))) return sendJson(res, { error: '保存配置失败' }, 500);
    return sendJson(res, { success: true });
  }
  if (method === 'DELETE' && pathname.startsWith('/api/presets/')) {
    const n = decodeURIComponent(pathname.split('/').pop());
    const ps = readJsonFile(PRESETS_PATH) || { presets: [] }; ps.presets = ps.presets.filter(p => p.name !== n);
    if (!writeJsonFile(PRESETS_PATH, ps)) return sendJson(res, { error: '删除预设失败' }, 500);
    return sendJson(res, { success: true });
  }
  if (method === 'POST' && pathname === '/api/reload') { const r = await reloadGateway(); return sendJson(res, r, r.success ? 200 : 500); }
  return sendJson(res, { error: 'Not found' }, 404);
}

// ==================== 内嵌 HTML ====================

const HTML = ${JSON.stringify(embeddedHTML)};

// ==================== HTTP 服务器 ====================

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:' + ARGS.port);
  const pathname = url.pathname;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (pathname.startsWith('/api/')) return handleApi(req, res, pathname);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(HTML);
});

server.listen(ARGS.port, ARGS.host, () => {
  console.log('\\n🦞 OpenClaw Model Manager 已启动\\n');
  console.log('   配置文件: ' + CONFIG_PATH);
  console.log('   预设存储: ' + PRESETS_PATH + '\\n');
  if (ARGS.host === '0.0.0.0') {
    console.log('   本地访问: http://localhost:' + ARGS.port);
    const addrs = getNetworkAddresses();
    if (addrs.length > 0) { console.log('   局域网访问:'); for (const { name, address } of addrs) console.log('     - http://' + address + ':' + ARGS.port + '  (' + name + ')'); }
  } else console.log('   访问地址: http://' + ARGS.host + ':' + ARGS.port);
  console.log('\\n按 Ctrl+C 停止服务器\\n');
});
`;

// 确保 dist 目录存在
const distDir = path.join(ROOT, 'dist');
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

// 写入构建结果
fs.writeFileSync(OUTPUT, bundledCode, 'utf8');
console.log(`✅ 构建完成: ${OUTPUT}`);
console.log(`   大小: ${(fs.statSync(OUTPUT).size / 1024).toFixed(1)} KB`);
