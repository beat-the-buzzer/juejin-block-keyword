// popup/popup.js —— 完整版
document.addEventListener('DOMContentLoaded', () => {
  // ========== DOM 引用 ==========
  const keywordInput = document.getElementById('keywordInput');
  const blockBtn = document.getElementById('blockBtn');
  const restoreBtn = document.getElementById('restoreBtn');
  const statusEl = document.getElementById('status');

  // ========== 状态显示工具 ==========
  // type: 'normal' | 'active' | 'error'
  function setStatus(text, type = 'normal') {
    statusEl.className = 'status-area' + (type === 'normal' ? '' : ' ' + type);
    statusEl.textContent = text;
  }

  // ========== 获取当前活动标签页 ==========
  async function getActiveTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab || null;
    } catch (e) {
      console.error('[popup] 获取标签页失败:', e);
      return null;
    }
  }

  // ========== 向 content script 发消息（带自动注入容错）==========
  // 返回 Promise，resolve 为 content script 的响应
  function sendToContent(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          // content script 可能还没注入（比如页面刚打开），动态注入后再试一次
          console.warn('[popup] 消息发送失败，尝试动态注入:', chrome.runtime.lastError.message);
          chrome.scripting.executeScript({
            target: { tabId },
            files: ['content/content.js']
          }).then(() => {
            // 注入后稍等片刻再发消息
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, message, (resp) => {
                if (chrome.runtime.lastError) {
                  resolve(null);
                } else {
                  resolve(resp);
                }
              });
            }, 100);
          }).catch((err) => {
            console.error('[popup] 动态注入失败:', err);
            resolve(null);
          });
          return;
        }
        resolve(response);
      });
    });
  }

  // ========== 初始化：读取当前屏蔽状态 ==========
  async function initStatus() {
    const tab = await getActiveTab();
    if (!tab?.id) return;

    const resp = await sendToContent(tab.id, { action: 'status' });
    if (!resp) return;

    if (resp.keyword) {
      keywordInput.value = resp.keyword;
      setStatus(`已屏蔽「${resp.keyword}」，隐藏 ${resp.hiddenCount} 条`, 'active');
    } else if (!resp.isPins) {
      setStatus('当前不在 /pins/ 页面，请前往掘金 pins 页', 'normal');
    } else {
      setStatus('就绪，请输入关键字', 'normal');
    }
  }

  // ========== 屏蔽逻辑 ==========
  async function sendBlock(keyword) {
    const kw = keyword.trim();
    if (!kw) {
      setStatus('请输入关键字', 'error');
      return;
    }

    const tab = await getActiveTab();
    if (!tab?.id) {
      setStatus('无法获取当前标签页', 'error');
      return;
    }

    // 先检查 URL 是否在 /pins/
    const url = tab.url || '';
    if (!url.includes('/pins/')) {
      setStatus('当前不在 /pins/ 页面，无法屏蔽', 'error');
      return;
    }

    setStatus(`正在屏蔽「${kw}」...`, 'normal');

    const resp = await sendToContent(tab.id, { action: 'block', keyword: kw });
    if (!resp) {
      setStatus('屏蔽失败，请刷新页面后重试', 'error');
      return;
    }

    setStatus(`已屏蔽「${kw}」，隐藏 ${resp.hidden} 条`, 'active');
  }

  // ========== 恢复逻辑 ==========
  async function sendRestore() {
    const tab = await getActiveTab();
    if (!tab?.id) {
      setStatus('无法获取当前标签页', 'error');
      return;
    }

    setStatus('正在恢复...', 'normal');

    const resp = await sendToContent(tab.id, { action: 'restore' });
    if (!resp) {
      setStatus('恢复失败，请刷新页面后重试', 'error');
      return;
    }

    keywordInput.value = '';
    setStatus('已恢复所有隐藏内容', 'normal');
  }

  // ========== 事件绑定 ==========
  blockBtn.addEventListener('click', () => sendBlock(keywordInput.value));

  keywordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendBlock(keywordInput.value);
    }
  });

  restoreBtn.addEventListener('click', sendRestore);

  // ========== 启动 ==========
  initStatus();
});