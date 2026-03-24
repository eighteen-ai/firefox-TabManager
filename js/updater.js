// Auto-update checker from GitHub (Firefox version)
const GITHUB_REPO = 'eighteen-ai/firefox-TabManager';
const GITHUB_RAW = `https://raw.githubusercontent.com/${GITHUB_REPO}/main`;
const GITHUB_RELEASES = `https://github.com/${GITHUB_REPO}/releases`;

export const Updater = {
  async getCurrentVersion() { return chrome.runtime.getManifest().version; },
  async checkForUpdate() {
    try {
      const response = await fetch(`${GITHUB_RAW}/manifest.json?t=${Date.now()}`);
      if (!response.ok) return null;
      const remote = await response.json();
      const current = await this.getCurrentVersion();
      if (this.isNewerVersion(remote.version, current)) {
        return { currentVersion: current, remoteVersion: remote.version, downloadUrl: `${GITHUB_RELEASES}/latest`, repoUrl: `https://github.com/${GITHUB_REPO}` };
      }
      return null;
    } catch { return null; }
  },
  isNewerVersion(remote, current) {
    const r = remote.split('.').map(Number), c = current.split('.').map(Number);
    for (let i = 0; i < Math.max(r.length, c.length); i++) { if ((r[i]||0) > (c[i]||0)) return true; if ((r[i]||0) < (c[i]||0)) return false; }
    return false;
  },
  async checkIfNeeded() {
    const { lastUpdateCheck } = await chrome.storage.local.get('lastUpdateCheck');
    if (Date.now() - (lastUpdateCheck || 0) < 6*60*60*1000) { const { cachedUpdate } = await chrome.storage.local.get('cachedUpdate'); return cachedUpdate || null; }
    await chrome.storage.local.set({ lastUpdateCheck: Date.now() });
    const update = await this.checkForUpdate();
    await chrome.storage.local.set({ cachedUpdate: update });
    return update;
  },
  async dismissUpdate(version) { await chrome.storage.local.set({ dismissedVersion: version }); },
  async isDismissed(version) { const { dismissedVersion } = await chrome.storage.local.get('dismissedVersion'); return dismissedVersion === version; }
};
