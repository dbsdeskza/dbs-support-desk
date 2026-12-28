'use strict';

function createSupportLinksUi({ document, invoke, demo = true }) {
  const section = document.getElementById('agent-support-links');
  const load = document.getElementById('support-links-load');
  const status = document.getElementById('support-links-status');
  const list = document.getElementById('support-links-list');
  let epoch = 0;
  let timer = null;
  let enrolled = false;

  function reset() {
    epoch += 1;
    if (timer) clearTimeout(timer);
    timer = null;
    list.replaceChildren();
    status.textContent = '';
    load.disabled = false;
  }

  function clear() {
    reset();
    invoke('agent-support-links-clear').catch(error => {
      console.error('Unable to clear support options:', error);
    });
  }

  function setEnrolled(value) {
    if (!value && enrolled) clear();
    enrolled = !!value;
    section.hidden = !enrolled;
  }

  async function open(sessionId, index) {
    reset();
    const operation = epoch;
    load.disabled = true;
    status.textContent = 'Checking this support option...';
    try {
      const result = await invoke('agent-support-links-open', sessionId, index);
      if (operation !== epoch) return;
      status.textContent = result && result.success ? 'Support website opened.' :
        (result && result.error) || 'Could not open this support option.';
    } catch (error) {
      if (operation === epoch) status.textContent = `Could not open this support option: ${error.message}`;
    } finally {
      if (operation === epoch) load.disabled = false;
    }
  }

  load.addEventListener('click', async () => {
    reset();
    const operation = epoch;
    load.disabled = true;
    status.textContent = 'Loading support options...';
    try {
      const result = await invoke('agent-support-links-list');
      if (operation !== epoch) return;
      if (!result || !result.success || !Array.isArray(result.options)) {
        throw new Error((result && result.error) || 'Could not load support options.');
      }
      if (!result.options.length) {
        status.textContent = 'No other support options have been shared with this device.';
        return;
      }
      status.textContent = demo
        ? 'These links open support websites, not a connected session. Opening links is disabled in this local beta.'
        : 'These links open support websites, not a connected session.';
      for (const option of result.options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-sm btn-outline-secondary';
        button.textContent = option.name;
        button.addEventListener('click', () => open(result.sessionId, option.index));
        list.appendChild(button);
      }
      const delay = Math.max(0, Math.min(30000, result.expiresAt - Date.now()));
      timer = setTimeout(() => {
        clear();
        status.textContent = 'Support options expired. Refresh to view them again.';
      }, delay);
    } catch (error) {
      if (operation === epoch) status.textContent = `Could not load support options: ${error.message}`;
    } finally {
      if (operation === epoch) load.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
  });

  return { setEnrolled, clear };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createSupportLinksUi };
else window.demoSupportLinksUi = { createSupportLinksUi };
