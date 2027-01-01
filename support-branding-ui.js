'use strict';

const VALID_ACCENTS = ['blue', 'teal', 'violet', 'amber', 'emerald', 'indigo', 'cyan', 'rose', 'orange', 'slate'];

function createSupportBrandingUi({ document, invoke }) {
  const name = document.getElementById('support-brand-name');
  const tagline = document.getElementById('support-brand-tagline');
  const status = document.getElementById('support-brand-status');
  let enrolled = false;
  let hasBranding = false;
  let epoch = 0;
  let timer = null;

  function cancelPending() {
    epoch += 1;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function reset() {
    cancelPending();
    hasBranding = false;
    name.textContent = 'Support';
    tagline.textContent = '';
    document.title = 'Support';
    document.documentElement.removeAttribute('data-brand-accent');
    try { if (typeof window !== 'undefined') delete window.__supportBrandName; } catch (e) {}
  }

  function clear() {
    reset();
    status.textContent = '';
    invoke('agent-support-branding-clear').catch(error => {
      console.error('Unable to clear support branding:', error);
    });
  }

  function applyBranding(branding) {
    name.textContent = branding.displayName;
    tagline.textContent = branding.tagline;
    document.title = branding.displayName;
    if (typeof window !== 'undefined') window.__supportBrandName = branding.displayName;
    if (VALID_ACCENTS.includes(branding.accent)) {
      document.documentElement.setAttribute('data-brand-accent', branding.accent);
    } else {
      document.documentElement.removeAttribute('data-brand-accent');
    }
    hasBranding = true;
  }

  async function refresh() {
    cancelPending();
    if (!enrolled || document.hidden) {
      reset();
      return;
    }
    const operation = epoch;
    if (!hasBranding) status.textContent = 'Checking support provider...';
    try {
      const result = await invoke('agent-support-branding-get');
      if (operation !== epoch) return;
      if (!result || !result.success || !result.branding) {
        throw new Error((result && result.error) || 'Provider identity unavailable.');
      }
      applyBranding(result.branding);
      status.textContent = '';
    } catch (error) {
      if (operation === epoch) status.textContent = `Support provider unavailable: ${error.message}`;
    } finally {
      if (operation === epoch && enrolled && !document.hidden) timer = setTimeout(refresh, 30000);
    }
  }

  function setEnrolled(value) {
    const next = !!value;
    if (next === enrolled) return;
    enrolled = next;
    if (enrolled) refresh();
    else clear();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
    else if (enrolled) refresh();
  });
  return { setEnrolled, clear };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createSupportBrandingUi };
else window.demoSupportBrandingUi = { createSupportBrandingUi };
