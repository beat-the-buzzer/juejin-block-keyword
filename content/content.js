// ========== 状态 ==========
let currentKeyword = '';          // 当前生效的屏蔽关键字
const hiddenLis = new Set();      // 已被我们隐藏的 li
let observer = null;              // MutationObserver 实例

// ========== 工具：判断是否在 /pins/ 页面 ==========
function isPinsPage() {
  return location.href.includes('/pins/');
}

// ========== 核心：处理单个 .pin-content-row ==========
function processRow(row) {
  if (!currentKeyword) return false;
  const text = row.textContent || '';
  if (!text.includes(currentKeyword)) return false;

  const li = row.closest('li');
  if (!li) return false;

  if (li.style.display !== 'none') {
    li.style.display = 'none';
    li.dataset.blockedBy = currentKeyword;
    hiddenLis.add(li);
    return true;
  }
  return false;
}

// ========== 全量扫描（首次进入 / 恢复后 / 关键字变更时用）==========
function scanAll() {
  if (!isPinsPage() || !currentKeyword) return 0;
  let count = 0;
  document.querySelectorAll('.pin-content-row').forEach(row => {
    if (processRow(row)) count++;
  });
  return count;
}

// ========== 处理新增节点（只扫新增子树，性能友好）==========
function handleAddedNodes(nodes) {
  if (!currentKeyword || !isPinsPage()) return;

  nodes.forEach(node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    // 情况 A：新增节点本身就是 .pin-content-row
    if (node.classList.contains('pin-content-row')) {
      processRow(node);
      return;
    }

    // 情况 B：新增节点内部包含 .pin-content-row
    if (node.querySelectorAll) {
      node.querySelectorAll('.pin-content-row').forEach(row => processRow(row));
    }
  });
}

// ========== 启动 MutationObserver ==========
function startObserver() {
  if (observer) return; // 避免重复创建
  observer = new MutationObserver(mutations => {
    if (!currentKeyword || !isPinsPage()) return;

    const addedNodes = [];
    mutations.forEach(m => {
      if (m.addedNodes.length) {
        m.addedNodes.forEach(n => addedNodes.push(n));
      }
    });
    if (addedNodes.length) handleAddedNodes(addedNodes);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
}

// ========== 恢复所有隐藏 ==========
function restoreAll() {
  hiddenLis.forEach(li => {
    li.style.display = '';
    delete li.dataset.blockedBy;
  });
  hiddenLis.clear();
}

// ========== 应用关键字（首次 / 变更时）==========
function applyKeyword(keyword) {
  if (!keyword) return 0;
  currentKeyword = keyword;

  if (!isPinsPage()) return 0;   // 不在 pins 页，仅记住关键字

  const count = scanAll();       // 先把已有 DOM 处理掉
  startObserver();               // 再开启监听处理后续
  return count;
}

// ========== 从 storage 恢复（刷新/路由切换后用）==========
async function restoreFromStorage() {
  try {
    const { blockedKeyword } = await chrome.storage.local.get('blockedKeyword');
    if (blockedKeyword && isPinsPage()) {
      applyKeyword(blockedKeyword);
    }
  } catch (e) {
    console.warn('[block] 读取 storage 失败:', e);
  }
}

// ========== 消息入口 ==========
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'block') {
    const count = applyKeyword(msg.keyword);
    chrome.storage.local.set({ blockedKeyword: msg.keyword });
    sendResponse({ hidden: count, keyword: msg.keyword });
    return true;
  }

  if (msg.action === 'restore') {
    currentKeyword = '';
    restoreAll();
    stopObserver();
    chrome.storage.local.remove('blockedKeyword');
    sendResponse({ restored: true });
    return true;
  }

  if (msg.action === 'status') {
    sendResponse({
      keyword: currentKeyword,
      hiddenCount: hiddenLis.size,
      isPins: isPinsPage()
    });
    return true;
  }
});

// ========== 页面加载时自动恢复 ==========
restoreFromStorage();

// ========== SPA 路由变化监听 ==========
// 掘金用 history.pushState，重写它来感知路由切换
const _pushState = history.pushState;
history.pushState = function (...args) {
  const r = _pushState.apply(this, args);
  // 路由变化后，延迟一点再恢复（等新页面 DOM 渲染）
  setTimeout(() => {
    restoreAll();       // 旧页面隐藏的 li 先还原（元素可能已被替换）
    restoreFromStorage();
  }, 300);
  return r;
};

// 也监听 popstate（浏览器前进后退）
window.addEventListener('popstate', () => {
  setTimeout(() => {
    restoreAll();
    restoreFromStorage();
  }, 300);
});