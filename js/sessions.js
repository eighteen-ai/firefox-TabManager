// ========================================
// Session & Workspace Management (Firefox)
// ========================================

import { Storage } from './storage.js';

export const SessionManager = {
  async saveCurrentSession(name) {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const session = {
      name: name || `Session ${new Date().toLocaleString('fr-FR')}`,
      tabs: tabs.map(t => ({
        title: t.title, url: t.url, favicon: t.favIconUrl, pinned: t.pinned
      })),
      createdAt: Date.now(),
      tabCount: tabs.length
    };
    return Storage.saveSession(session);
  },

  async restoreSession(index, newWindow = false) {
    const sessions = await Storage.getSessions();
    const session = sessions[index];
    if (!session) return;

    if (newWindow) {
      const win = await chrome.windows.create();
      const defaultTabs = await chrome.tabs.query({ windowId: win.id });
      for (const tabData of session.tabs) {
        await chrome.tabs.create({ url: tabData.url, pinned: tabData.pinned, windowId: win.id });
      }
      if (defaultTabs.length > 0) await chrome.tabs.remove(defaultTabs[0].id);
    } else {
      for (const tabData of session.tabs) {
        await chrome.tabs.create({ url: tabData.url, pinned: tabData.pinned });
      }
    }
  },

  async deleteSession(index) { return Storage.deleteSession(index); },

  async renameSession(index, newName) {
    const sessions = await Storage.getSessions();
    if (sessions[index]) {
      sessions[index].name = newName;
      await Storage.set({ sessions });
    }
    return sessions;
  },

  async getSessions() { return Storage.getSessions(); },

  async exportSession(index) {
    const sessions = await Storage.getSessions();
    const session = sessions[index];
    if (!session) return null;
    return JSON.stringify(session, null, 2);
  },

  async importSession(jsonStr) {
    try {
      const session = JSON.parse(jsonStr);
      if (!session.tabs || !Array.isArray(session.tabs)) throw new Error('Format invalide');
      session.importedAt = Date.now();
      return Storage.saveSession(session);
    } catch (e) {
      throw new Error('Impossible d\'importer la session: ' + e.message);
    }
  },

  sessionToText(session) {
    let text = `# ${session.name}\n`;
    text += `# ${session.tabs.length} onglets - ${new Date(session.createdAt).toLocaleString('fr-FR')}\n\n`;
    for (const tab of session.tabs) {
      text += `${tab.title}\n${tab.url}\n\n`;
    }
    return text;
  }
};

export const WorkspaceManager = {
  async getWorkspaces() { return Storage.getWorkspaces(); },

  async createWorkspace(name, color = 'blue') {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const workspace = {
      name, color,
      tabs: tabs.map(t => ({ title: t.title, url: t.url, favicon: t.favIconUrl, pinned: t.pinned })),
      groups: [],
      createdAt: Date.now()
    };
    return Storage.saveWorkspace(workspace);
  },

  async switchToWorkspace(index) {
    const workspaces = await Storage.getWorkspaces();
    const workspace = workspaces[index];
    if (!workspace) return;

    const activeWs = await Storage.getActiveWorkspace();
    if (activeWs !== null) {
      const currentTabs = await chrome.tabs.query({ currentWindow: true });
      const wsIndex = workspaces.findIndex(w => w.name === activeWs);
      if (wsIndex !== -1) {
        workspaces[wsIndex].tabs = currentTabs.map(t => ({
          title: t.title, url: t.url, favicon: t.favIconUrl, pinned: t.pinned
        }));
        await Storage.set({ workspaces });
      }
    }

    const currentTabs = await chrome.tabs.query({ currentWindow: true });
    const firstTab = workspace.tabs[0];
    if (firstTab) await chrome.tabs.create({ url: firstTab.url, pinned: firstTab.pinned, active: true });
    for (let i = 1; i < workspace.tabs.length; i++) {
      const t = workspace.tabs[i];
      await chrome.tabs.create({ url: t.url, pinned: t.pinned, active: false });
    }
    const oldIds = currentTabs.map(t => t.id);
    if (oldIds.length > 0) await chrome.tabs.remove(oldIds);
    await Storage.setActiveWorkspace(workspace.name);
  },

  async deleteWorkspace(index) { return Storage.deleteWorkspace(index); },

  async renameWorkspace(index, newName) {
    const workspaces = await Storage.getWorkspaces();
    if (workspaces[index]) {
      workspaces[index].name = newName;
      await Storage.set({ workspaces });
    }
    return workspaces;
  },

  async updateCurrentWorkspace() {
    const activeWs = await Storage.getActiveWorkspace();
    if (!activeWs) return;
    const workspaces = await Storage.getWorkspaces();
    const index = workspaces.findIndex(w => w.name === activeWs);
    if (index === -1) return;
    const tabs = await chrome.tabs.query({ currentWindow: true });
    workspaces[index].tabs = tabs.map(t => ({
      title: t.title, url: t.url, favicon: t.favIconUrl, pinned: t.pinned
    }));
    await Storage.set({ workspaces });
  }
};
