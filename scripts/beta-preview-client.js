'use strict';

const examples = {
  dbs: {
    branding: { displayName: 'DBS360 Support', tagline: 'Complete Visibility. Complete Control.', accent: 'blue' },
    links: ['Example remote portal']
  },
  partner: {
    branding: { displayName: 'Example Partner Support', tagline: 'Your technology support team', accent: 'teal' },
    links: ['Zoho Assist', 'AnyDesk']
  },
  customer: {
    branding: { displayName: 'Example Customer Help', tagline: 'How can we help?', accent: 'violet' },
    links: ['TeamViewer', 'Example support portal']
  }
};

const select = document.getElementById('preview-profile');
let sessionId = 0;
const invoke = async (channel, ...args) => {
  const example = examples[select.value];
  if (!example) throw new Error('Unknown preview organisation.');
  switch (channel) {
    case 'agent-support-branding-get': return { success: true, branding: example.branding };
    case 'agent-support-branding-clear': return undefined;
    case 'agent-support-links-clear': sessionId += 1; return undefined;
    case 'agent-support-links-list':
      sessionId += 1;
      return { success: true, sessionId, expiresAt: Date.now() + 30000,
        options: example.links.map((name, index) => ({ index, name })) };
    case 'agent-support-links-open':
      return { success: false, error: 'Opening support websites is disabled in this visual preview.' };
    default: throw new Error(`Unsupported preview operation: ${channel}`);
  }
};

for (const el of document.querySelectorAll('input, textarea, select, button')) {
  if (!['preview-profile', 'support-links-load', 'theme-toggle', 'remote-support-btn'].includes(el.id)) el.disabled = true;
}
document.getElementById('ticket-form').addEventListener('submit', event => event.preventDefault());
document.getElementById('remote-support-btn').addEventListener('click', () => {
  document.getElementById('remote-support-status').textContent = 'Remote support is disabled in this visual preview.';
});
document.getElementById('agent-link-area').textContent = 'Linked to an example organisation · preview only';
document.getElementById('support-preferences').hidden = false;
document.getElementById('support-readiness').textContent = '(example)';
document.getElementById('support-mode-note').textContent = 'These controls are illustrative and cannot start remote access.';

for (const [id, width, text] of [
  ['disk', '58%', 'Example: 58% used'],
  ['memory', '43%', 'Example: 43% used'],
  ['cpu', '18%', 'Example: 18% used']
]) {
  document.getElementById(`${id}-progress`).style.width = width;
  document.getElementById(`${id}-text`).textContent = text;
}

const branding = window.previewBranding.createSupportBrandingUi({ document, invoke });
const links = window.previewLinks.createSupportLinksUi({ document, invoke });
branding.setEnrolled(true);
links.setEnrolled(true);
select.addEventListener('change', () => {
  links.clear();
  branding.setEnrolled(false);
  branding.setEnrolled(true);
});
document.getElementById('theme-toggle').addEventListener('click', () => {
  const dark = document.documentElement.getAttribute('data-theme') !== 'dark';
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.querySelector('.theme-icon').textContent = dark ? '☀️' : '🌙';
});
