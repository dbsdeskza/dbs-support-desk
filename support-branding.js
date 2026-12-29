'use strict';

function validOptionalUrl(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > 200 || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

function createSupportBranding({ loadDevice, postJson }) {
  let generation = 0;

  function clear() { generation += 1; }

  async function get() {
    const operation = ++generation;
    const device = loadDevice();
    if (!device || typeof device.deviceId !== 'string' || !device.deviceId ||
        typeof device.deviceKey !== 'string' || !device.deviceKey) {
      throw new Error('Device is not linked.');
    }
    const result = await postJson('deviceSupportBranding', {
      deviceId: device.deviceId, deviceKey: device.deviceKey
    });
    const current = loadDevice();
    if (operation !== generation || !current || current.deviceId !== device.deviceId ||
        current.deviceKey !== device.deviceKey) throw new Error('Device link changed.');
    const branding = result && result.branding;
    const website = branding ? validOptionalUrl(branding.website) : null;
    const contactUrl = branding ? validOptionalUrl(branding.contactUrl) : null;
    const aboutUrl = branding ? validOptionalUrl(branding.aboutUrl) : null;
    if (result?.ok !== true || !branding || typeof branding.displayName !== 'string' ||
        !branding.displayName.trim() || branding.displayName.length > 80 ||
        typeof branding.tagline !== 'string' || branding.tagline.length > 120 ||
        /[\u0000-\u001f\u007f]/.test(branding.displayName + branding.tagline) ||
        (branding.accent !== undefined && !['blue', 'teal', 'violet', 'amber', 'emerald', 'indigo', 'cyan', 'rose', 'orange', 'slate'].includes(branding.accent)) ||
        website === null || contactUrl === null || aboutUrl === null) {
      throw new Error('Invalid support branding response.');
    }
    const out = branding.accent === undefined
      ? { displayName: branding.displayName, tagline: branding.tagline }
      : { displayName: branding.displayName, tagline: branding.tagline, accent: branding.accent };
    if (website) out.website = website;
    if (contactUrl) out.contactUrl = contactUrl;
    if (aboutUrl) out.aboutUrl = aboutUrl;
    return out;
  }

  return { get, clear };
}

module.exports = { createSupportBranding };
