// ==================== 状态 ====================

let config = null;
let authProfiles = null;
let presets = { presets: [] };

// ==================== 工具函数 ====================

function $(selector) { return document.querySelector(selector); }
function $$(selector) { return document.querySelectorAll(selector); }

function showToast(message, type = 'success') {
  const toast = $('#toast');
  toast.textContent = message;
  toast.className = 'toast show ' + type;
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function showModal(content) {
  $('#modal-content').innerHTML = content;
  $('#modal').classList.add('active');
}

function hideModal() {
  $('#modal').classList.remove('active');
}

$('#modal').addEventListener('click', (e) => {
  if (e.target === $('#modal')) hideModal();
});

// ==================== API 调用 ====================

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  return res.json();
}

// ==================== 数据加载 ====================

async function loadData() {
  [config, authProfiles, presets] = await Promise.all([
    api('/config'),
    api('/auth-profiles'),
    api('/presets')
  ]);
  render();
}

// ==================== 渲染界面 ====================

function render() {
  const primary = config.agents?.defaults?.model?.primary || '';
  const fallbacks = config.agents?.defaults?.model?.fallbacks || [];
  const providers = config.models?.providers || {};
  const models = config._availableModels || [];
  
  $('#app').innerHTML = `
    <!-- 当前模型配置 -->
    <div class="card">
      <div class="card-header">当前模型配置</div>
      <div class="model-select">
        <label style="white-space: nowrap;">主模型:</label>
        <select id="primary-model" onchange="setPrimary(this.value)">
          ${models.map(m => `<option value="${m.id}" ${m.id === primary ? 'selected' : ''}>${m.id}</option>`).join('')}
        </select>
      </div>
      
      <div style="margin-top: 16px;">
        <label style="font-size: 13px; color: var(--text-secondary);">备选链 (拖拽排序):</label>
        <ul class="fallback-list" id="fallback-list">
          ${fallbacks.map((fb, i) => `
            <li class="fallback-item" draggable="true" data-index="${i}">
              <span class="drag-handle">≡</span>
              <span class="model-name">${fb}</span>
              <button class="remove-btn" onclick="removeFallback(${i})">×</button>
            </li>
          `).join('')}
        </ul>
        <div class="add-model">
          <select id="add-fallback-select">
            <option value="">选择模型添加到备选链...</option>
            ${models.filter(m => m.id !== primary && !fallbacks.includes(m.id))
              .map(m => `<option value="${m.id}">${m.id}</option>`).join('')}
          </select>
          <button class="btn" onclick="addFallback()">+ 添加</button>
        </div>
      </div>
    </div>
    
    <!-- 预设方案 -->
    <div class="card">
      <div class="card-header">预设方案</div>
      <div class="presets">
        ${presets.presets.map(p => `
          <div class="preset-btn">
            <button class="btn" onclick="applyPreset('${p.name}')">${p.name}</button>
            <span class="delete" onclick="deletePreset('${p.name}')">×</span>
          </div>
        `).join('')}
        <button class="btn btn-primary" onclick="showSavePresetModal()">+ 保存当前</button>
      </div>
    </div>
    
    <!-- 服务商管理 -->
    <div class="card">
      <div class="card-header">服务商管理</div>
      <table class="provider-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>API 类型</th>
            <th>模型数</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(providers).map(([name, p]) => `
            <tr>
              <td class="mono">${name}</td>
              <td>${p.api || 'openai-completions'}</td>
              <td>${(p.models || []).length}</td>
              <td class="actions">
                <button class="btn btn-sm" onclick="editProvider('${name}')">✏️</button>
                <button class="btn btn-sm btn-danger" onclick="deleteProvider('${name}')">🗑️</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div style="margin-top: 12px;">
        <button class="btn" onclick="showAddProviderModal()">+ 添加服务商</button>
      </div>
    </div>
    
    <!-- 认证状态 -->
    <div class="card">
      <div class="card-header">认证状态</div>
      <div class="auth-list">
        ${Object.entries(authProfiles.profiles || {}).map(([key, p]) => {
          const stats = authProfiles.usageStats?.[key] || {};
          const isCooling = stats.cooldownUntil && stats.cooldownUntil > Date.now();
          const statusClass = isCooling ? 'status-warn' : (stats.errorCount > 3 ? 'status-error' : 'status-ok');
          const statusIcon = isCooling ? '⚠️' : (stats.errorCount > 3 ? '❌' : '✅');
          
          return `
            <div class="auth-item">
              <span class="status ${statusClass}">${statusIcon}</span>
              <div class="info">
                <span class="provider-name">${p.provider}</span>
                <span class="type">(${p.type === 'oauth' ? 'OAuth' : 'API Key'})</span>
              </div>
              <span class="detail">
                ${p.type === 'oauth' 
                  ? (p.expiresIn ? '到期: ' + p.expiresIn : (p.email || '')) 
                  : (p.key || '')}
                ${isCooling ? ' | 冷却中' : ''}
              </span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
  
  setupDragDrop();
}

// ==================== 拖拽排序 ====================

function setupDragDrop() {
  const list = $('#fallback-list');
  if (!list) return;
  
  let draggedItem = null;
  
  list.querySelectorAll('.fallback-item').forEach(item => {
    item.addEventListener('dragstart', (e) => {
      draggedItem = item;
      setTimeout(() => item.classList.add('dragging'), 0);
    });
    
    item.addEventListener('dragend', () => {
      item.classList.remove('dragging');
      saveFallbacks();
    });
    
    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      const afterElement = getDragAfterElement(list, e.clientY);
      if (afterElement == null) {
        list.appendChild(draggedItem);
      } else {
        list.insertBefore(draggedItem, afterElement);
      }
    });
  });
}

function getDragAfterElement(container, y) {
  const elements = [...container.querySelectorAll('.fallback-item:not(.dragging)')];
  return elements.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) {
      return { offset, element: child };
    }
    return closest;
  }, { offset: Number.NEGATIVE_INFINITY }).element;
}

// ==================== 模型操作 ====================

async function setPrimary(model) {
  await api('/config/model/primary', { method: 'POST', body: { model } });
  showToast('主模型已更新');
  loadData();
}

async function saveFallbacks() {
  const items = $$('#fallback-list .fallback-item');
  const fallbacks = [...items].map(item => item.querySelector('.model-name').textContent);
  await api('/config/model/fallbacks', { method: 'POST', body: { fallbacks } });
  showToast('备选链已更新');
}

async function removeFallback(index) {
  const fallbacks = config.agents?.defaults?.model?.fallbacks || [];
  fallbacks.splice(index, 1);
  await api('/config/model/fallbacks', { method: 'POST', body: { fallbacks } });
  showToast('已移除');
  loadData();
}

async function addFallback() {
  const select = $('#add-fallback-select');
  const model = select.value;
  if (!model) return;
  
  const fallbacks = config.agents?.defaults?.model?.fallbacks || [];
  fallbacks.push(model);
  await api('/config/model/fallbacks', { method: 'POST', body: { fallbacks } });
  showToast('已添加');
  loadData();
}

// ==================== 预设操作 ====================

function showSavePresetModal() {
  showModal(`
    <h2>保存预设</h2>
    <div class="form-group">
      <label>预设名称</label>
      <input type="text" id="preset-name" placeholder="例如: 省钱模式">
    </div>
    <div class="form-actions">
      <button class="btn" onclick="hideModal()">取消</button>
      <button class="btn btn-primary" onclick="savePreset()">保存</button>
    </div>
  `);
}

async function savePreset() {
  const name = $('#preset-name').value.trim();
  if (!name) return showToast('请输入名称', 'error');
  
  await api('/presets', { method: 'POST', body: { name } });
  hideModal();
  showToast('预设已保存');
  loadData();
}

async function applyPreset(name) {
  await api('/presets/apply', { method: 'POST', body: { name } });
  showToast('已应用预设: ' + name);
  loadData();
}

async function deletePreset(name) {
  if (!confirm('确定删除预设 "' + name + '"?')) return;
  await api('/presets/' + encodeURIComponent(name), { method: 'DELETE' });
  showToast('已删除');
  loadData();
}

// ==================== 服务商操作 ====================

function showAddProviderModal() {
  showModal(`
    <h2>添加服务商</h2>
    <div class="form-group">
      <label>名称</label>
      <input type="text" id="provider-name" placeholder="例如: my-proxy">
    </div>
    <div class="form-group">
      <label>Base URL</label>
      <input type="text" id="provider-url" placeholder="https://api.example.com/v1">
    </div>
    <div class="form-group">
      <label>API Key</label>
      <input type="password" id="provider-key" placeholder="sk-...">
    </div>
    <div class="form-group">
      <label>API 类型</label>
      <select id="provider-api">
        <option value="openai-completions">OpenAI Completions</option>
        <option value="anthropic-messages">Anthropic Messages</option>
      </select>
    </div>
    <div class="form-actions">
      <button class="btn" onclick="hideModal()">取消</button>
      <button class="btn btn-primary" onclick="saveProvider()">保存</button>
    </div>
  `);
}

function editProvider(name) {
  const p = config.models?.providers?.[name] || {};
  showModal(`
    <h2>编辑服务商: ${name}</h2>
    <div class="form-group">
      <label>Base URL</label>
      <input type="text" id="provider-url" value="${p.baseUrl || ''}">
    </div>
    <div class="form-group">
      <label>API Key (留空表示不修改)</label>
      <input type="password" id="provider-key" placeholder="留空不修改">
    </div>
    <div class="form-group">
      <label>API 类型</label>
      <select id="provider-api">
        <option value="openai-completions" ${p.api === 'openai-completions' ? 'selected' : ''}>OpenAI Completions</option>
        <option value="anthropic-messages" ${p.api === 'anthropic-messages' ? 'selected' : ''}>Anthropic Messages</option>
      </select>
    </div>
    <input type="hidden" id="provider-name" value="${name}">
    <input type="hidden" id="provider-edit" value="true">
    <div class="form-actions">
      <button class="btn" onclick="hideModal()">取消</button>
      <button class="btn btn-primary" onclick="saveProvider()">保存</button>
    </div>
  `);
}

async function saveProvider() {
  const name = $('#provider-name').value.trim();
  const isEdit = $('#provider-edit')?.value === 'true';
  
  if (!name) return showToast('请输入名称', 'error');
  
  const existingProvider = config.models?.providers?.[name] || {};
  const providerConfig = {
    baseUrl: $('#provider-url').value.trim(),
    api: $('#provider-api').value,
    models: existingProvider.models || []
  };
  
  const key = $('#provider-key').value.trim();
  if (key) {
    providerConfig.apiKey = key;
  } else if (isEdit && existingProvider.apiKey) {
    const originalConfig = await api('/config');
    providerConfig.apiKey = originalConfig.models?.providers?.[name]?.apiKey;
  }
  
  await api('/config/provider', { method: 'POST', body: { name, config: providerConfig } });
  hideModal();
  showToast('服务商已保存');
  loadData();
}

async function deleteProvider(name) {
  if (!confirm('确定删除服务商 "' + name + '"?')) return;
  await api('/config/provider/' + encodeURIComponent(name), { method: 'DELETE' });
  showToast('已删除');
  loadData();
}

// ==================== 重载网关 ====================

async function reloadGateway() {
  showToast('正在重载网关...');
  const result = await api('/reload', { method: 'POST' });
  if (result.success) {
    showToast('网关已重载');
  } else {
    showToast('重载失败: ' + (result.error || '未知错误'), 'error');
  }
}

// ==================== 初始化 ====================

loadData();
