/**
 * OpenClaw Model Manager - 后端服务器
 * 
 * 启动方式: node server.js
 * 访问地址: http://localhost:18790
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

// ==================== 配置 ====================

const PORT = 18790;

// 配置目录优先级：
// 1. 命令行参数 --config-dir=<path>
// 2. 当前目录下的 .openclaw 目录
// 3. 用户 HOME 目录下的 .openclaw 目录
function getOpenClawDir() {
  const args = process.argv.slice(2);
  for (const arg of args) {
    if (arg.startsWith('--config-dir=')) {
      const dir = arg.split('=')[1];
      if (fs.existsSync(dir)) {
        return dir;
      }
    }
  }
  
  const localDir = path.join(__dirname, '.openclaw');
  if (fs.existsSync(localDir) && fs.existsSync(path.join(localDir, 'openclaw.json'))) {
    return localDir;
  }
  
  return path.join(os.homedir(), '.openclaw');
}

const OPENCLAW_DIR = getOpenClawDir();
const CONFIG_PATH = path.join(OPENCLAW_DIR, 'openclaw.json');
const AUTH_PROFILES_PATH = path.join(OPENCLAW_DIR, 'agents', 'main', 'agent', 'auth-profiles.json');
const PRESETS_PATH = path.join(__dirname, 'presets.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ==================== 工具函数 ====================

function readJsonFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(content);
  } catch (err) {
    console.error(`读取文件失败: ${filePath}`, err.message);
    return null;
  }
}

function writeJsonFile(filePath, data) {
  try {
    if (fs.existsSync(filePath)) {
      fs.copyFileSync(filePath, filePath + '.bak');
    }
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch (err) {
    console.error(`写入文件失败: ${filePath}`, err.message);
    return false;
  }
}

function validateConfig(config) {
  const tsMode = config.gateway?.tailscale?.mode;
  if (tsMode === 'serve' || tsMode === 'funnel') {
    if (!config.gateway) config.gateway = {};
    config.gateway.bind = 'loopback';
  }
  return config;
}

function maskApiKey(key) {
  if (!key || key.length < 10) return '***';
  return key.substring(0, 6) + '...' + key.substring(key.length - 4);
}

function formatTimeRemaining(expiresMs) {
  const now = Date.now();
  const diff = expiresMs - now;
  if (diff <= 0) return '已过期';
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d后`;
  if (hours > 0) return `${hours}h后`;
  return '即将过期';
}

function getAllModels(config) {
  const models = [];
  const providers = config.models?.providers || {};
  for (const [providerName, provider] of Object.entries(providers)) {
    for (const model of provider.models || []) {
      models.push({
        id: `${providerName}/${model.id}`,
        name: model.name || model.id,
        provider: providerName,
        api: model.api || provider.api
      });
    }
  }
  const defaultModels = config.agents?.defaults?.models || {};
  for (const modelId of Object.keys(defaultModels)) {
    if (!models.find(m => m.id === modelId)) {
      const [provider] = modelId.split('/');
      models.push({
        id: modelId,
        name: defaultModels[modelId].alias || modelId,
        provider: provider,
        api: 'unknown'
      });
    }
  }
  return models;
}

function reloadGateway() {
  return new Promise((resolve) => {
    const isWindows = os.platform() === 'win32';
    const cmd = isWindows 
      ? 'openclaw gateway restart'
      : 'launchctl unload ~/Library/LaunchAgents/ai.openclaw.gateway.plist && launchctl load ~/Library/LaunchAgents/ai.openclaw.gateway.plist';
    
    exec(cmd, (error) => {
      if (error) {
        console.error('网关重载失败:', error.message);
        resolve({ success: false, error: error.message });
      } else {
        console.log('网关重载成功');
        resolve({ success: true });
      }
    });
  });
}

// ==================== API 处理 ====================

async function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function handleApi(req, res, pathname) {
  const method = req.method;
  
  // GET /api/config
  if (method === 'GET' && pathname === '/api/config') {
    const config = readJsonFile(CONFIG_PATH);
    if (!config) {
      return sendJson(res, { error: '无法读取配置文件' }, 500);
    }
    const safeConfig = JSON.parse(JSON.stringify(config));
    if (safeConfig.models?.providers) {
      for (const provider of Object.values(safeConfig.models.providers)) {
        if (provider.apiKey) {
          provider.apiKey = maskApiKey(provider.apiKey);
        }
      }
    }
    safeConfig._availableModels = getAllModels(config);
    return sendJson(res, safeConfig);
  }
  
  // GET /api/auth-profiles
  if (method === 'GET' && pathname === '/api/auth-profiles') {
    const authProfiles = readJsonFile(AUTH_PROFILES_PATH);
    if (!authProfiles) {
      return sendJson(res, { profiles: {}, usageStats: {} });
    }
    const safeProfiles = { profiles: {}, usageStats: authProfiles.usageStats || {} };
    for (const [key, profile] of Object.entries(authProfiles.profiles || {})) {
      safeProfiles.profiles[key] = {
        type: profile.type,
        provider: profile.provider,
        email: profile.email,
        expires: profile.expires,
        expiresIn: profile.expires ? formatTimeRemaining(profile.expires) : null,
        key: profile.key ? maskApiKey(profile.key) : null
      };
    }
    return sendJson(res, safeProfiles);
  }
  
  // POST /api/config/model/primary
  if (method === 'POST' && pathname === '/api/config/model/primary') {
    const body = await parseBody(req);
    if (!body.model) return sendJson(res, { error: '缺少 model 参数' }, 400);
    
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    if (!config.agents) config.agents = {};
    if (!config.agents.defaults) config.agents.defaults = {};
    if (!config.agents.defaults.model) config.agents.defaults.model = {};
    config.agents.defaults.model.primary = body.model;
    
    if (!config.agents.defaults.models) config.agents.defaults.models = {};
    if (!config.agents.defaults.models[body.model]) {
      config.agents.defaults.models[body.model] = {};
    }
    
    if (!writeJsonFile(CONFIG_PATH, validateConfig(config))) {
      return sendJson(res, { error: '保存配置失败' }, 500);
    }
    return sendJson(res, { success: true, primary: body.model });
  }
  
  // POST /api/config/model/fallbacks
  if (method === 'POST' && pathname === '/api/config/model/fallbacks') {
    const body = await parseBody(req);
    if (!Array.isArray(body.fallbacks)) {
      return sendJson(res, { error: 'fallbacks 必须是数组' }, 400);
    }
    
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    if (!config.agents) config.agents = {};
    if (!config.agents.defaults) config.agents.defaults = {};
    if (!config.agents.defaults.model) config.agents.defaults.model = {};
    config.agents.defaults.model.fallbacks = body.fallbacks;
    
    if (!config.agents.defaults.models) config.agents.defaults.models = {};
    for (const modelId of body.fallbacks) {
      if (!config.agents.defaults.models[modelId]) {
        config.agents.defaults.models[modelId] = {};
      }
    }
    
    if (!writeJsonFile(CONFIG_PATH, validateConfig(config))) {
      return sendJson(res, { error: '保存配置失败' }, 500);
    }
    return sendJson(res, { success: true, fallbacks: body.fallbacks });
  }
  
  // POST /api/config/provider
  if (method === 'POST' && pathname === '/api/config/provider') {
    const body = await parseBody(req);
    if (!body.name || !body.config) {
      return sendJson(res, { error: '缺少 name 或 config 参数' }, 400);
    }
    
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    if (!config.models) config.models = { mode: 'merge', providers: {} };
    if (!config.models.providers) config.models.providers = {};
    config.models.providers[body.name] = body.config;
    
    if (!writeJsonFile(CONFIG_PATH, validateConfig(config))) {
      return sendJson(res, { error: '保存配置失败' }, 500);
    }
    return sendJson(res, { success: true });
  }
  
  // DELETE /api/config/provider/:name
  if (method === 'DELETE' && pathname.startsWith('/api/config/provider/')) {
    const name = decodeURIComponent(pathname.split('/').pop());
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    if (config.models?.providers?.[name]) {
      delete config.models.providers[name];
      if (!writeJsonFile(CONFIG_PATH, validateConfig(config))) {
        return sendJson(res, { error: '保存配置失败' }, 500);
      }
    }
    return sendJson(res, { success: true });
  }
  
  // GET /api/presets
  if (method === 'GET' && pathname === '/api/presets') {
    return sendJson(res, readJsonFile(PRESETS_PATH) || { presets: [] });
  }
  
  // POST /api/presets
  if (method === 'POST' && pathname === '/api/presets') {
    const body = await parseBody(req);
    if (!body.name) return sendJson(res, { error: '缺少 name 参数' }, 400);
    
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    const presets = readJsonFile(PRESETS_PATH) || { presets: [] };
    const newPreset = {
      name: body.name,
      createdAt: new Date().toISOString(),
      primary: config.agents?.defaults?.model?.primary,
      fallbacks: config.agents?.defaults?.model?.fallbacks || []
    };
    
    const idx = presets.presets.findIndex(p => p.name === body.name);
    if (idx >= 0) presets.presets[idx] = newPreset;
    else presets.presets.push(newPreset);
    
    if (!writeJsonFile(PRESETS_PATH, presets)) {
      return sendJson(res, { error: '保存预设失败' }, 500);
    }
    return sendJson(res, { success: true, preset: newPreset });
  }
  
  // POST /api/presets/apply
  if (method === 'POST' && pathname === '/api/presets/apply') {
    const body = await parseBody(req);
    if (!body.name) return sendJson(res, { error: '缺少 name 参数' }, 400);
    
    const presets = readJsonFile(PRESETS_PATH) || { presets: [] };
    const preset = presets.presets.find(p => p.name === body.name);
    if (!preset) return sendJson(res, { error: '预设不存在' }, 404);
    
    const config = readJsonFile(CONFIG_PATH);
    if (!config) return sendJson(res, { error: '无法读取配置文件' }, 500);
    
    if (!config.agents) config.agents = {};
    if (!config.agents.defaults) config.agents.defaults = {};
    if (!config.agents.defaults.model) config.agents.defaults.model = {};
    config.agents.defaults.model.primary = preset.primary;
    config.agents.defaults.model.fallbacks = preset.fallbacks;
    
    if (!writeJsonFile(CONFIG_PATH, validateConfig(config))) {
      return sendJson(res, { error: '保存配置失败' }, 500);
    }
    return sendJson(res, { success: true });
  }
  
  // DELETE /api/presets/:name
  if (method === 'DELETE' && pathname.startsWith('/api/presets/')) {
    const name = decodeURIComponent(pathname.split('/').pop());
    const presets = readJsonFile(PRESETS_PATH) || { presets: [] };
    presets.presets = presets.presets.filter(p => p.name !== name);
    
    if (!writeJsonFile(PRESETS_PATH, presets)) {
      return sendJson(res, { error: '删除预设失败' }, 500);
    }
    return sendJson(res, { success: true });
  }
  
  // POST /api/reload
  if (method === 'POST' && pathname === '/api/reload') {
    const result = await reloadGateway();
    return sendJson(res, result, result.success ? 200 : 500);
  }
  
  return sendJson(res, { error: 'Not found' }, 404);
}

// ==================== 静态文件服务 ====================

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function serveStatic(res, pathname) {
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    return res.end('Not Found');
  }
  
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  
  const content = fs.readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(content);
}

// ==================== HTTP 服务器 ====================

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;
  
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  
  // API 路由
  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname);
  }
  
  // 静态文件
  serveStatic(res, pathname);
});

server.listen(PORT, () => {
  console.log(`\n🦞 OpenClaw Model Manager 已启动`);
  console.log(`   访问地址: http://localhost:${PORT}`);
  console.log(`   配置文件: ${CONFIG_PATH}`);
  console.log(`\n按 Ctrl+C 停止服务器\n`);
});
