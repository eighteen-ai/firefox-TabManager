// ========================================
// Storage utilities
// ========================================

export const Storage = {
  async get(keys) {
    return chrome.storage.local.get(keys);
  },

  async set(data) {
    return chrome.storage.local.set(data);
  },

  async getSync(keys) {
    return chrome.storage.sync.get(keys);
  },

  async setSync(data) {
    return chrome.storage.sync.set(data);
  },

  // --- Sessions ---
  async getSessions() {
    const { sessions } = await this.get('sessions');
    return sessions || [];
  },

  async saveSession(session) {
    const sessions = await this.getSessions();
    sessions.unshift(session);
    await this.set({ sessions });
    return sessions;
  },

  async deleteSession(index) {
    const sessions = await this.getSessions();
    sessions.splice(index, 1);
    await this.set({ sessions });
    return sessions;
  },

  async updateSession(index, session) {
    const sessions = await this.getSessions();
    sessions[index] = session;
    await this.set({ sessions });
    return sessions;
  },

  // --- Workspaces ---
  async getWorkspaces() {
    const { workspaces } = await this.get('workspaces');
    return workspaces || [];
  },

  async saveWorkspace(workspace) {
    const workspaces = await this.getWorkspaces();
    workspaces.push(workspace);
    await this.set({ workspaces });
    return workspaces;
  },

  async deleteWorkspace(index) {
    const workspaces = await this.getWorkspaces();
    workspaces.splice(index, 1);
    await this.set({ workspaces });
    return workspaces;
  },

  async updateWorkspace(index, workspace) {
    const workspaces = await this.getWorkspaces();
    workspaces[index] = workspace;
    await this.set({ workspaces });
    return workspaces;
  },

  async getActiveWorkspace() {
    const { activeWorkspace } = await this.get('activeWorkspace');
    return activeWorkspace || null;
  },

  async setActiveWorkspace(name) {
    await this.set({ activeWorkspace: name });
  },

  // --- Auto Rules ---
  async getRules() {
    const { autoRules } = await this.get('autoRules');
    return autoRules || [];
  },

  async saveRules(rules) {
    await this.set({ autoRules: rules });
  },

  async addRule(rule) {
    const rules = await this.getRules();
    rules.push(rule);
    await this.set({ autoRules: rules });
    return rules;
  },

  async deleteRule(index) {
    const rules = await this.getRules();
    rules.splice(index, 1);
    await this.set({ autoRules: rules });
    return rules;
  },

  // --- Notes ---
  async getTabNotes() {
    const { tabNotes } = await this.get('tabNotes');
    return tabNotes || {};
  },

  async setTabNote(url, note) {
    const notes = await this.getTabNotes();
    if (note) {
      notes[url] = note;
    } else {
      delete notes[url];
    }
    await this.set({ tabNotes: notes });
    return notes;
  },

  // --- Closed tabs history ---
  async getClosedHistory() {
    const { closedTabsHistory } = await this.get('closedTabsHistory');
    return closedTabsHistory || [];
  },

  async clearClosedHistory() {
    await this.set({ closedTabsHistory: [] });
  },

  // --- Pomodoro ---
  async getPomodoroState() {
    const { pomodoroState } = await this.get('pomodoroState');
    return pomodoroState || {
      running: false,
      isBreak: false,
      duration: 25,
      workDuration: 25,
      breakDuration: 5,
      sessionsCompleted: 0,
      startedAt: null
    };
  },

  async setPomodoroState(state) {
    await this.set({ pomodoroState: state });
  },

  // --- Settings ---
  async getSettings() {
    const { settings } = await this.getSync('settings');
    return settings || {
      theme: 'auto',
      suspensionEnabled: false,
      suspensionTimeout: 30,
      defaultSort: 'position',
      language: 'fr'
    };
  },

  async saveSettings(settings) {
    await this.setSync({ settings });
    // Sync suspension settings to local for background access
    await this.set({
      suspensionEnabled: settings.suspensionEnabled,
      suspensionTimeout: settings.suspensionTimeout
    });
  },

  // --- Export/Import ---
  async exportAll() {
    const sessions = await this.getSessions();
    const workspaces = await this.getWorkspaces();
    const rules = await this.getRules();
    const notes = await this.getTabNotes();
    const settings = await this.getSettings();

    return {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      sessions,
      workspaces,
      rules,
      notes,
      settings
    };
  },

  async importAll(data) {
    if (data.sessions) await this.set({ sessions: data.sessions });
    if (data.workspaces) await this.set({ workspaces: data.workspaces });
    if (data.rules) await this.set({ autoRules: data.rules });
    if (data.notes) await this.set({ tabNotes: data.notes });
    if (data.settings) await this.saveSettings(data.settings);
  }
};
