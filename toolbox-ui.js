'use strict';

(function () {
  const bridge = window.localLiveWidget;
  const toggle = document.getElementById('toolbox-toggle');
  const popup = document.getElementById('toolbox-popup');
  if (!toggle || !popup) return;

  if (!bridge || typeof bridge.invoke !== 'function') {
    toggle.style.display = 'none';
    popup.style.display = 'none';
    return;
  }

  const body = popup.querySelector('.toolbox-body');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function show() { popup.style.display = 'block'; }
  function hide() {
    popup.style.display = 'none';
    bridge.invoke('toolbox-lock').catch(() => {});
  }

  function message(text, kind) {
    const note = el('p', 'toolbox-note' + (kind ? ' ' + kind : ''), text);
    body.appendChild(note);
    return note;
  }

  function renderLocked(status, error) {
    body.replaceChildren();
    if (!status.enabled) {
      message(status.disabledBy ? 'The DBS Toolbox is disabled by ' + status.disabledBy + '.' : 'The DBS Toolbox is unavailable.', 'error');
      return;
    }
    if (!status.passwordConfigured) {
      message('No toolbox password has been set for this organisation.', 'error');
      return;
    }
    message('Enter the toolbox password for this organisation.');
    const form = el('form', 'toolbox-password');
    const input = el('input');
    input.type = 'password';
    input.id = 'toolbox-password';
    input.placeholder = 'Password';
    input.setAttribute('aria-label', 'Toolbox password');
    input.autocomplete = 'off';
    input.maxLength = 64;
    const button = el('button', 'btn btn-primary', 'Unlock');
    button.type = 'submit';
    form.append(input, button);
    body.appendChild(form);
    if (error) message(error, 'error');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        const result = await bridge.invoke('toolbox-unlock', { password: input.value });
        input.value = '';
        if (result && result.unlocked) renderTools(result);
        else renderLocked(result || status, (result && result.error) || 'Incorrect toolbox password.');
      } catch (err) {
        renderLocked(status, err.message);
      }
    });
    input.focus();
  }

  let unlockedStatus = null;
  let activeTab = null;

  function renderTools(status) {
    unlockedStatus = status;
    body.replaceChildren();
    const tools = status.tools || [];
    const groups = [];
    for (const tool of tools) {
      if (!groups.includes(tool.group)) groups.push(tool.group);
    }
    if (!activeTab || !groups.includes(activeTab)) activeTab = groups[0] || null;

    const tabs = el('div', 'toolbox-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const group of groups) {
      const tab = el('button', 'toolbox-tab' + (group === activeTab ? ' active' : ''), group);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', group === activeTab ? 'true' : 'false');
      tab.addEventListener('click', () => {
        activeTab = group;
        renderTools(unlockedStatus);
      });
      tabs.appendChild(tab);
    }
    body.appendChild(tabs);

    const meta = el('p', 'toolbox-note', (status.platformLabel || '') + ' tools: ' + tools.length + ' available. Choose a tab, then a tool.');
    body.appendChild(meta);

    const list = el('div', 'toolbox-list');
    const inTab = tools.filter(item => item.group === activeTab);
    for (const tool of inTab) {
      const button = el('button', 'toolbox-row');
      button.type = 'button';
      button.dataset.tool = tool.id;
      const text = el('span', 'toolbox-row-text');
      text.appendChild(el('span', 'toolbox-row-name', tool.name));
      if (tool.description) text.appendChild(el('span', 'toolbox-row-desc', tool.description));
      button.appendChild(text);
      button.appendChild(el('span', 'toolbox-row-go', '\u203A'));
      button.addEventListener('click', () => runTool(tool));
      list.appendChild(button);
    }
    if (!inTab.length) list.appendChild(el('p', 'toolbox-note', 'No tools in this section.'));
    body.appendChild(list);
    body.scrollTop = 0;
  }

  function outputBox(tool) {
    body.replaceChildren();
    const back = el('button', 'toolbox-back', 'Back to tools');
    back.type = 'button';
    back.addEventListener('click', () => {
      if (unlockedStatus) renderTools(unlockedStatus);
    });
    body.appendChild(back);
    if (tool && tool.name) body.appendChild(el('h6', 'toolbox-group', tool.name));
    const output = el('div', 'toolbox-output');
    output.id = 'toolbox-output';
    body.appendChild(output);
    popup.scrollTop = 0;
    body.scrollTop = 0;
    return output;
  }

  async function runTool(tool, extra = {}) {
    const output = outputBox(tool);
    if (tool.confirm && extra.confirmed !== true) {
      output.replaceChildren();
      output.appendChild(el('p', 'toolbox-note', tool.confirm));
      const yes = el('button', 'btn btn-primary', 'Confirm');
      yes.type = 'button';
      yes.addEventListener('click', () => runTool(tool, { confirmed: true }));
      output.appendChild(yes);
      return;
    }
    output.replaceChildren(el('p', 'toolbox-note', tool.id === 'speed-test' ? 'Running the speed test. This can take up to a minute...' : tool.id === 'traceroute' ? 'Tracing the route. This can take up to a minute...' : 'Working...'));
    try {
      const result = await bridge.invoke('toolbox-run', { id: tool.id, confirmed: extra.confirmed === true, serviceName: extra.serviceName || '' });
      if (result && result.locked) {
        const status = await bridge.invoke('toolbox-status');
        renderLocked(status, 'Unlock the toolbox first.');
        return;
      }
      if (result && result.needsConfirm) {
        output.replaceChildren();
        output.appendChild(el('p', 'toolbox-note', result.confirm || 'Confirm this action?'));
        const yes = el('button', 'btn btn-primary', 'Confirm');
        yes.type = 'button';
        yes.addEventListener('click', () => runTool(tool, { confirmed: true, serviceName: extra.serviceName }));
        output.appendChild(yes);
        return;
      }
      output.replaceChildren();
      if (result && Array.isArray(result.wifiProfiles)) {
        output.appendChild(el('p', 'toolbox-note', result.wifiProfiles.length ? 'Choose a saved Wi-Fi network to show its password.' : 'No saved Wi-Fi networks were found on this computer.'));
        for (const name of result.wifiProfiles) {
          const row = el('button', 'toolbox-service', name);
          row.type = 'button';
          row.addEventListener('click', () => runTool(tool, { serviceName: name }));
          output.appendChild(row);
        }
        return;
      }
      if (result && Array.isArray(result.services)) {
        output.appendChild(el('p', 'toolbox-note', result.services.length ? 'Stopped automatic services. Restart asks for confirmation.' : 'No stopped automatic services found.'));
        for (const service of result.services) {
          const row = el('button', 'toolbox-service', service.label + ' (' + service.status + ')');
          row.type = 'button';
          row.addEventListener('click', () => runTool(tool, { serviceName: service.name }));
          output.appendChild(row);
        }
        return;
      }
      if (result && result.text) {
        if (result.copied) output.appendChild(el('p', 'toolbox-note', 'System summary copied to the clipboard.'));
        const pre = el('pre', 'toolbox-report', result.text);
        output.appendChild(pre);
        return;
      }
      output.appendChild(el('p', 'toolbox-note' + (result && result.ok === false ? ' error' : ''), (result && (result.message || result.error)) || 'Done.'));
    } catch (error) {
      output.replaceChildren(el('p', 'toolbox-note error', error.message));
    }
  }

  async function openToolbox() {
    show();
    body.replaceChildren(el('p', 'toolbox-note', 'Loading toolbox...'));
    try {
      const status = await bridge.invoke('toolbox-status');
      if (status && status.unlocked) renderTools(status);
      else renderLocked(status || { enabled: false });
    } catch (error) {
      body.replaceChildren(el('p', 'toolbox-note error', error.message));
    }
  }

  toggle.style.display = '';
  toggle.disabled = false;
  toggle.title = 'DBS Toolbox';
  toggle.addEventListener('click', event => {
    event.stopPropagation();
    if (popup.style.display === 'block') hide();
    else openToolbox();
  });
  const close = document.getElementById('close-toolbox');
  if (close) close.addEventListener('click', event => {
    event.stopPropagation();
    hide();
  });
})();
