// ========================================
// UI Rendering & Event Handling (Firefox)
// ========================================

import { TabManager } from './tabs.js';
import { SessionManager, WorkspaceManager } from './sessions.js';
import { Pomodoro } from './pomodoro.js';
import { RulesManager } from './rules.js';
import { Storage } from './storage.js';
import { Updater } from './updater.js';

export const UI = {
  currentView: 'tabs',
  currentSort: 'position',
  searchTerm: '',
  selectedTabs: new Set(),
  draggedTabId: null,
  pomodoroInterval: null,

  async init() {
    await this.applyTheme();
    this.bindNavigation();
    this.bindSearch();
    this.bindGlobalActions();
    await this.showView('tabs');
    await this.updateStats();
    this.startPomodoroTick();
    this.listenForTabChanges();
    this.checkForUpdates();
  },

  // --- Update checker ---
  async checkForUpdates() {
    try {
      const update = await Updater.checkIfNeeded();
      if (update && !(await Updater.isDismissed(update.remoteVersion))) {
        this.showUpdateBanner(update);
      }
    } catch (e) { /* silently fail */ }
  },

  showUpdateBanner(update) {
    const existing = document.querySelector('.update-banner');
    if (existing) existing.remove();
    const banner = document.createElement('div');
    banner.className = 'update-banner';
    banner.innerHTML = `
      <span>Mise a jour disponible : <strong>v${update.remoteVersion}</strong></span>
      <div class="update-actions">
        <a href="${update.downloadUrl}" target="_blank" class="btn btn-sm btn-primary">Telecharger</a>
        <button class="btn btn-sm btn-dismiss-update">Ignorer</button>
      </div>
    `;
    const header = document.querySelector('.app-header');
    if (header) header.after(banner);
    banner.querySelector('.btn-dismiss-update')?.addEventListener('click', async () => {
      await Updater.dismissUpdate(update.remoteVersion);
      banner.remove();
    });
  },

  // --- Auto-refresh ---
  listenForTabChanges() {
    let refreshTimer = null;
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        this.showView(this.currentView);
        this.updateStats();
      }, 300);
    };
    chrome.tabs.onCreated.addListener(scheduleRefresh);
    chrome.tabs.onRemoved.addListener(scheduleRefresh);
    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (changeInfo.status === 'complete' || changeInfo.title) scheduleRefresh();
    });
    chrome.tabs.onMoved.addListener(scheduleRefresh);
    chrome.tabs.onActivated.addListener(scheduleRefresh);
  },

  // --- Theme ---
  async applyTheme() {
    const settings = await Storage.getSettings();
    const theme = settings.theme || 'auto';
    if (theme === 'auto') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
  },

  bindNavigation() {
    document.querySelectorAll('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => this.showView(btn.dataset.view));
    });
  },

  async showView(viewName) {
    this.currentView = viewName;
    document.querySelectorAll('[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    const content = document.getElementById('content');
    switch (viewName) {
      case 'tabs': await this.renderTabsView(content); break;
      case 'groups': await this.renderGroupsView(content); break;
      case 'sessions': await this.renderSessionsView(content); break;
      case 'workspaces': await this.renderWorkspacesView(content); break;
      case 'focus': await this.renderFocusView(content); break;
      case 'settings': await this.renderSettingsView(content); break;
    }
  },

  bindSearch() {
    const searchInput = document.getElementById('search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchTerm = e.target.value;
        if (this.currentView === 'tabs') this.showView('tabs');
      });
    }
  },

  bindGlobalActions() {
    const sidebarBtn = document.getElementById('btn-sidebar');
    if (sidebarBtn) {
      sidebarBtn.addEventListener('click', async () => {
        chrome.runtime.sendMessage({ action: 'openSidebar' });
        setTimeout(() => window.close(), 300);
      });
    }
  },

  // ========================================
  // TABS VIEW
  // ========================================
  async renderTabsView(container) {
    const settings = await Storage.getSettings();
    const autoSortEnabled = settings.autoSortByDomain || false;
    let tabs = await TabManager.getAllTabs();
    tabs = TabManager.filterTabs(tabs, this.searchTerm);
    tabs = TabManager.sortTabs(tabs, this.currentSort);
    const duplicates = TabManager.findDuplicates(tabs);
    const dupUrls = new Set(duplicates.map(t => t.url.replace(/\/$/, '')));
    const notes = await Storage.getTabNotes();

    container.innerHTML = `
      <div class="toolbar">
        <div class="sort-group">
          <label>Trier :</label>
          <select id="sort-select">
            <option value="position" ${this.currentSort === 'position' ? 'selected' : ''}>Position</option>
            <option value="title" ${this.currentSort === 'title' ? 'selected' : ''}>Titre</option>
            <option value="url" ${this.currentSort === 'url' ? 'selected' : ''}>URL</option>
            <option value="domain" ${this.currentSort === 'domain' ? 'selected' : ''}>Domaine</option>
          </select>
          <button id="btn-apply-sort" class="btn btn-sm btn-primary" title="Appliquer le tri dans Firefox">Appliquer</button>
        </div>
        <div class="action-group">
          <label class="auto-sort-toggle" title="Tri automatique par domaine">
            <input type="checkbox" id="auto-sort-toggle" ${autoSortEnabled ? 'checked' : ''}>
            <span class="auto-sort-label">Auto</span>
          </label>
          <button id="btn-select-all" class="btn btn-sm" title="Tout selectionner">Tout</button>
          <button id="btn-close-duplicates" class="btn btn-sm btn-warning" title="Fermer les doublons">
            Doublons (${duplicates.length})
          </button>
          <button id="btn-close-selected" class="btn btn-sm btn-danger" title="Fermer la selection" disabled>
            Fermer
          </button>
          <button id="btn-group-domain" class="btn btn-sm btn-primary" title="Grouper par domaine">
            Grouper
          </button>
        </div>
      </div>
      <div class="tab-list" id="tab-list">
        ${tabs.map(tab => this.renderTabItem(tab, dupUrls.has(tab.url.replace(/\/$/, '')), notes[tab.url])).join('')}
      </div>
    `;
    this.bindTabsEvents(tabs);
  },

  renderTabItem(tab, isDuplicate, note) {
    const domain = TabManager.getDomain(tab.url);
    const favicon = tab.favIconUrl
      ? `<img src="${this.escapeHtml(tab.favIconUrl)}" class="tab-favicon" alt="" onerror="this.style.display='none'">`
      : '<span class="tab-favicon-placeholder"></span>';
    return `
      <div class="tab-item ${isDuplicate ? 'duplicate' : ''} ${tab.active ? 'active-tab' : ''}"
           data-tab-id="${tab.id}" draggable="true">
        <input type="checkbox" class="tab-checkbox" data-tab-id="${tab.id}">
        ${favicon}
        <div class="tab-info" data-tab-id="${tab.id}">
          <div class="tab-title" title="${this.escapeHtml(tab.title)}">${this.escapeHtml(tab.title)}</div>
          <div class="tab-url" title="${this.escapeHtml(tab.url)}">${this.escapeHtml(domain)}</div>
          ${note ? `<div class="tab-note">${this.escapeHtml(note)}</div>` : ''}
        </div>
        <div class="tab-actions">
          <button class="btn-icon btn-note" data-url="${this.escapeHtml(tab.url)}" title="Note">
            ${note ? '\u270F' : '\u2710'}
          </button>
          <button class="btn-icon btn-close-tab" data-tab-id="${tab.id}" title="Fermer">\u2715</button>
        </div>
      </div>
    `;
  },

  bindTabsEvents(tabs) {
    document.getElementById('sort-select')?.addEventListener('change', (e) => {
      this.currentSort = e.target.value;
      this.showView('tabs');
    });
    document.getElementById('btn-apply-sort')?.addEventListener('click', async () => {
      await TabManager.applySortInBrowser(this.currentSort);
      this.currentSort = 'position';
      this.showView('tabs');
      this.showToast('Onglets tries');
    });
    document.getElementById('auto-sort-toggle')?.addEventListener('change', async (e) => {
      const settings = await Storage.getSettings();
      settings.autoSortByDomain = e.target.checked;
      await Storage.saveSettings(settings);
      await Storage.set({ autoSortByDomain: e.target.checked });
      if (e.target.checked) {
        await TabManager.applySortInBrowser('domain');
        this.currentSort = 'position';
        this.showView('tabs');
        this.showToast('Tri automatique par domaine active');
      } else {
        this.showToast('Tri automatique desactive');
      }
    });
    document.querySelectorAll('.tab-info').forEach(el => {
      el.addEventListener('click', () => TabManager.activateTab(parseInt(el.dataset.tabId)));
    });
    document.querySelectorAll('.btn-close-tab').forEach(btn => {
      btn.addEventListener('click', async () => {
        await TabManager.closeTabs([parseInt(btn.dataset.tabId)]);
        this.showView('tabs');
        this.updateStats();
      });
    });
    document.getElementById('btn-select-all')?.addEventListener('click', () => {
      const checkboxes = document.querySelectorAll('.tab-checkbox');
      const allChecked = Array.from(checkboxes).every(cb => cb.checked);
      checkboxes.forEach(cb => { cb.checked = !allChecked; });
      this.updateSelectionState();
    });
    document.querySelectorAll('.tab-checkbox').forEach(cb => {
      cb.addEventListener('change', () => this.updateSelectionState());
    });
    document.getElementById('btn-close-duplicates')?.addEventListener('click', async () => {
      const count = await TabManager.closeDuplicates();
      this.showView('tabs');
      this.updateStats();
      this.showToast(`${count} doublon(s) ferme(s)`);
    });
    document.getElementById('btn-close-selected')?.addEventListener('click', async () => {
      const selected = this.getSelectedTabIds();
      if (selected.length > 0) {
        await TabManager.closeTabs(selected);
        this.showView('tabs');
        this.updateStats();
      }
    });
    document.getElementById('btn-group-domain')?.addEventListener('click', async () => {
      await TabManager.autoGroupByDomain();
      this.showView('tabs');
      this.showToast('Onglets groupes par domaine (virtuel)');
    });
    document.querySelectorAll('.btn-note').forEach(btn => {
      btn.addEventListener('click', async () => {
        const url = btn.dataset.url;
        const notes = await Storage.getTabNotes();
        const currentNote = notes[url] || '';
        const note = prompt('Note pour cet onglet :', currentNote);
        if (note !== null) {
          await Storage.setTabNote(url, note);
          this.showView('tabs');
        }
      });
    });
    this.bindDragDrop();
  },

  updateSelectionState() {
    const selected = this.getSelectedTabIds();
    const closeBtn = document.getElementById('btn-close-selected');
    if (closeBtn) {
      closeBtn.disabled = selected.length === 0;
      closeBtn.textContent = selected.length > 0 ? `Fermer (${selected.length})` : 'Fermer';
    }
  },

  getSelectedTabIds() {
    return Array.from(document.querySelectorAll('.tab-checkbox:checked')).map(cb => parseInt(cb.dataset.tabId));
  },

  bindDragDrop() {
    const tabList = document.getElementById('tab-list');
    if (!tabList) return;
    tabList.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.tab-item');
      if (item) { this.draggedTabId = parseInt(item.dataset.tabId); item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; }
    });
    tabList.addEventListener('dragend', (e) => {
      const item = e.target.closest('.tab-item');
      if (item) item.classList.remove('dragging');
      document.querySelectorAll('.tab-item').forEach(el => el.classList.remove('drag-over'));
    });
    tabList.addEventListener('dragover', (e) => {
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const item = e.target.closest('.tab-item');
      if (item && parseInt(item.dataset.tabId) !== this.draggedTabId) {
        document.querySelectorAll('.tab-item').forEach(el => el.classList.remove('drag-over'));
        item.classList.add('drag-over');
      }
    });
    tabList.addEventListener('drop', async (e) => {
      e.preventDefault();
      const targetItem = e.target.closest('.tab-item');
      if (targetItem && this.draggedTabId) {
        const targetTab = await chrome.tabs.get(parseInt(targetItem.dataset.tabId));
        await TabManager.moveTab(this.draggedTabId, targetTab.index);
        this.showView('tabs');
      }
      this.draggedTabId = null;
    });
  },

  // ========================================
  // GROUPS VIEW (Virtual groups for Firefox)
  // ========================================
  async renderGroupsView(container) {
    const groups = await TabManager.getVirtualGroups();
    const allTabs = await TabManager.getAllTabs();
    const groupedTabIds = new Set(groups.flatMap(g => g.tabIds));
    const ungroupedTabs = allTabs.filter(t => !groupedTabIds.has(t.id));

    container.innerHTML = `
      <div class="toolbar">
        <button id="btn-create-group" class="btn btn-sm btn-primary">+ Nouveau groupe</button>
        <button id="btn-apply-rules" class="btn btn-sm">Appliquer les regles</button>
        ${groups.length > 0 ? '<button id="btn-ungroup-all" class="btn btn-sm btn-danger">Degrouper tout</button>' : ''}
      </div>
      <p class="help-text">Les groupes sont virtuels dans Firefox (pas de groupes natifs).</p>
      <div class="group-list">
        ${groups.map(group => {
          const groupTabs = allTabs.filter(t => group.tabIds.includes(t.id));
          return this.renderGroupItem(group, groupTabs);
        }).join('')}
        ${ungroupedTabs.length > 0 ? `
          <div class="group-section">
            <div class="group-header ungrouped-header">
              <span class="group-title">Non groupes (${ungroupedTabs.length})</span>
            </div>
            <div class="group-tabs">
              ${ungroupedTabs.map(tab => `
                <div class="group-tab-item" data-tab-id="${tab.id}">
                  <span class="tab-title">${this.escapeHtml(tab.title)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
    this.bindGroupsEvents(groups);
  },

  renderGroupItem(group, tabs) {
    return `
      <div class="group-section" data-group-id="${group.id}">
        <div class="group-header">
          <span class="group-color-dot color-${group.color}"></span>
          <span class="group-title">${this.escapeHtml(group.title || 'Sans titre')}</span>
          <span class="group-count">${tabs.length}</span>
          <div class="group-actions">
            <button class="btn-icon btn-collapse-group" data-group-id="${group.id}" title="${group.collapsed ? 'Deplier' : 'Replier'}">
              ${group.collapsed ? '\u25B6' : '\u25BC'}
            </button>
            <button class="btn-icon btn-edit-group" data-group-id="${group.id}" title="Modifier">\u270F</button>
            <button class="btn-icon btn-ungroup" data-group-id="${group.id}" title="Dissoudre">\u2716</button>
          </div>
        </div>
        ${!group.collapsed ? `
          <div class="group-tabs">
            ${tabs.map(tab => `
              <div class="group-tab-item" data-tab-id="${tab.id}">
                <span class="tab-title">${this.escapeHtml(tab.title)}</span>
                <button class="btn-icon btn-remove-from-group" data-tab-id="${tab.id}" title="Retirer">\u2190</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  },

  bindGroupsEvents(groups) {
    document.getElementById('btn-create-group')?.addEventListener('click', async () => {
      const title = prompt('Nom du groupe :');
      if (!title) return;
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab) {
        await TabManager.createGroup([activeTab.id], title, ['blue','red','yellow','green','pink','purple','cyan','orange'][Math.floor(Math.random()*8)]);
        this.showView('groups');
      }
    });
    document.getElementById('btn-apply-rules')?.addEventListener('click', async () => {
      const count = await RulesManager.applyAllRules();
      this.showView('groups');
      this.showToast(`${count} regle(s) appliquee(s)`);
    });
    document.getElementById('btn-ungroup-all')?.addEventListener('click', async () => {
      const count = await TabManager.ungroupEverything();
      this.showView('groups');
      this.showToast(`${count} onglet(s) degroupe(s)`);
    });
    document.querySelectorAll('.btn-collapse-group').forEach(btn => {
      btn.addEventListener('click', async () => {
        const gid = parseInt(btn.dataset.groupId);
        const group = groups.find(g => g.id === gid);
        if (group) { await TabManager.collapseGroup(gid, !group.collapsed); this.showView('groups'); }
      });
    });
    document.querySelectorAll('.btn-edit-group').forEach(btn => {
      btn.addEventListener('click', async () => {
        const gid = parseInt(btn.dataset.groupId);
        const group = groups.find(g => g.id === gid);
        if (!group) return;
        const title = prompt('Nom du groupe :', group.title);
        if (title !== null) { await TabManager.updateGroup(gid, { title }); this.showView('groups'); }
      });
    });
    document.querySelectorAll('.btn-ungroup').forEach(btn => {
      btn.addEventListener('click', async () => {
        await TabManager.ungroupAll(parseInt(btn.dataset.groupId));
        this.showView('groups');
      });
    });
    document.querySelectorAll('.btn-remove-from-group').forEach(btn => {
      btn.addEventListener('click', async () => {
        await TabManager.removeFromGroup([parseInt(btn.dataset.tabId)]);
        this.showView('groups');
      });
    });
    document.querySelectorAll('.group-tab-item').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('.btn-icon')) return;
        TabManager.activateTab(parseInt(el.dataset.tabId));
      });
    });
  },

  // ========================================
  // SESSIONS VIEW
  // ========================================
  async renderSessionsView(container) {
    const sessions = await SessionManager.getSessions();
    const closedHistory = await Storage.getClosedHistory();
    container.innerHTML = `
      <div class="toolbar">
        <button id="btn-save-session" class="btn btn-sm btn-primary">Sauvegarder la session</button>
        <button id="btn-import-session" class="btn btn-sm">Importer</button>
        <button id="btn-export-all" class="btn btn-sm">Exporter tout</button>
      </div>
      <div class="section-title">Sessions sauvegardees</div>
      <div class="session-list">
        ${sessions.length === 0 ? '<div class="empty-state">Aucune session sauvegardee</div>' : ''}
        ${sessions.map((session, index) => `
          <div class="session-item">
            <div class="session-info">
              <div class="session-name">${this.escapeHtml(session.name)}</div>
              <div class="session-meta">${session.tabCount || session.tabs.length} onglets - ${new Date(session.createdAt).toLocaleString('fr-FR')}</div>
            </div>
            <div class="session-actions">
              <button class="btn-icon btn-restore-session" data-index="${index}" title="Restaurer">\u21BB</button>
              <button class="btn-icon btn-restore-new" data-index="${index}" title="Nouvelle fenetre">\u2750</button>
              <button class="btn-icon btn-export-session" data-index="${index}" title="Exporter">\u2913</button>
              <button class="btn-icon btn-rename-session" data-index="${index}" title="Renommer">\u270F</button>
              <button class="btn-icon btn-delete-session" data-index="${index}" title="Supprimer">\u2716</button>
            </div>
          </div>
        `).join('')}
      </div>
      <div class="section-title">Historique des onglets fermes</div>
      <div class="closed-list">
        ${closedHistory.length === 0 ? '<div class="empty-state">Aucun onglet ferme recemment</div>' : ''}
        ${closedHistory.slice(0, 20).map(tab => `
          <div class="closed-item" data-url="${this.escapeHtml(tab.url)}">
            <div class="tab-title">${this.escapeHtml(tab.title)}</div>
            <div class="tab-url">${this.escapeHtml(TabManager.getDomain(tab.url))}</div>
            <div class="closed-time">${this.timeAgo(tab.closedAt)}</div>
          </div>
        `).join('')}
        ${closedHistory.length > 0 ? '<button id="btn-clear-history" class="btn btn-sm btn-link">Effacer l\'historique</button>' : ''}
      </div>
    `;
    this.bindSessionsEvents();
  },

  bindSessionsEvents() {
    document.getElementById('btn-save-session')?.addEventListener('click', async () => {
      const name = prompt('Nom de la session :', `Session ${new Date().toLocaleString('fr-FR')}`);
      if (name !== null) { await SessionManager.saveCurrentSession(name); this.showView('sessions'); this.showToast('Session sauvegardee'); }
    });
    document.querySelectorAll('.btn-restore-session').forEach(btn => {
      btn.addEventListener('click', async () => { await SessionManager.restoreSession(parseInt(btn.dataset.index)); this.showToast('Session restauree'); });
    });
    document.querySelectorAll('.btn-restore-new').forEach(btn => {
      btn.addEventListener('click', async () => { await SessionManager.restoreSession(parseInt(btn.dataset.index), true); this.showToast('Session ouverte dans une nouvelle fenetre'); });
    });
    document.querySelectorAll('.btn-export-session').forEach(btn => {
      btn.addEventListener('click', async () => { const json = await SessionManager.exportSession(parseInt(btn.dataset.index)); if (json) this.downloadJSON(json, 'session.json'); });
    });
    document.querySelectorAll('.btn-rename-session').forEach(btn => {
      btn.addEventListener('click', async () => {
        const sessions = await SessionManager.getSessions();
        const name = prompt('Nouveau nom :', sessions[parseInt(btn.dataset.index)]?.name);
        if (name !== null) { await SessionManager.renameSession(parseInt(btn.dataset.index), name); this.showView('sessions'); }
      });
    });
    document.querySelectorAll('.btn-delete-session').forEach(btn => {
      btn.addEventListener('click', async () => { if (confirm('Supprimer cette session ?')) { await SessionManager.deleteSession(parseInt(btn.dataset.index)); this.showView('sessions'); } });
    });
    document.getElementById('btn-import-session')?.addEventListener('click', () => {
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.json';
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (file) { try { await SessionManager.importSession(await file.text()); this.showView('sessions'); this.showToast('Session importee'); } catch (err) { this.showToast(err.message, 'error'); } }
      };
      input.click();
    });
    document.getElementById('btn-export-all')?.addEventListener('click', async () => {
      const data = await Storage.exportAll();
      this.downloadJSON(JSON.stringify(data, null, 2), 'tab-organizer-backup.json');
    });
    document.querySelectorAll('.closed-item').forEach(el => {
      el.addEventListener('click', () => chrome.tabs.create({ url: el.dataset.url }));
    });
    document.getElementById('btn-clear-history')?.addEventListener('click', async () => { await Storage.clearClosedHistory(); this.showView('sessions'); });
  },

  // ========================================
  // WORKSPACES VIEW
  // ========================================
  async renderWorkspacesView(container) {
    const workspaces = await WorkspaceManager.getWorkspaces();
    const activeWs = await Storage.getActiveWorkspace();
    container.innerHTML = `
      <div class="toolbar">
        <button id="btn-create-workspace" class="btn btn-sm btn-primary">+ Nouvel espace</button>
        <button id="btn-update-workspace" class="btn btn-sm" ${!activeWs ? 'disabled' : ''}>Mettre a jour</button>
      </div>
      ${activeWs ? `<div class="active-workspace-banner">Espace actif : <strong>${this.escapeHtml(activeWs)}</strong></div>` : ''}
      <div class="workspace-list">
        ${workspaces.length === 0 ? '<div class="empty-state">Aucun espace de travail</div>' : ''}
        ${workspaces.map((ws, index) => `
          <div class="workspace-item ${ws.name === activeWs ? 'active-workspace' : ''}">
            <div class="workspace-info">
              <div class="workspace-name"><span class="workspace-color-dot color-${ws.color || 'blue'}"></span>${this.escapeHtml(ws.name)}</div>
              <div class="workspace-meta">${ws.tabs.length} onglets - ${new Date(ws.createdAt).toLocaleString('fr-FR')}</div>
            </div>
            <div class="workspace-actions">
              <button class="btn btn-sm btn-primary btn-switch-workspace" data-index="${index}">${ws.name === activeWs ? 'Actif' : 'Basculer'}</button>
              <button class="btn-icon btn-rename-workspace" data-index="${index}" title="Renommer">\u270F</button>
              <button class="btn-icon btn-delete-workspace" data-index="${index}" title="Supprimer">\u2716</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
    this.bindWorkspacesEvents();
  },

  bindWorkspacesEvents() {
    document.getElementById('btn-create-workspace')?.addEventListener('click', async () => {
      const name = prompt('Nom de l\'espace de travail :'); if (!name) return;
      const color = ['blue','red','yellow','green','pink','purple','cyan','orange'][Math.floor(Math.random()*8)];
      await WorkspaceManager.createWorkspace(name, color);
      await Storage.setActiveWorkspace(name);
      this.showView('workspaces'); this.showToast('Espace de travail cree');
    });
    document.querySelectorAll('.btn-switch-workspace').forEach(btn => {
      btn.addEventListener('click', async () => { if (confirm('Basculer vers cet espace ?')) { await WorkspaceManager.switchToWorkspace(parseInt(btn.dataset.index)); this.showToast('Espace active'); } });
    });
    document.getElementById('btn-update-workspace')?.addEventListener('click', async () => { await WorkspaceManager.updateCurrentWorkspace(); this.showView('workspaces'); this.showToast('Espace mis a jour'); });
    document.querySelectorAll('.btn-rename-workspace').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ws = await WorkspaceManager.getWorkspaces();
        const name = prompt('Nouveau nom :', ws[parseInt(btn.dataset.index)]?.name);
        if (name !== null) { await WorkspaceManager.renameWorkspace(parseInt(btn.dataset.index), name); this.showView('workspaces'); }
      });
    });
    document.querySelectorAll('.btn-delete-workspace').forEach(btn => {
      btn.addEventListener('click', async () => { if (confirm('Supprimer ?')) { await WorkspaceManager.deleteWorkspace(parseInt(btn.dataset.index)); this.showView('workspaces'); } });
    });
  },

  // ========================================
  // FOCUS / POMODORO VIEW
  // ========================================
  async renderFocusView(container) {
    const state = await Pomodoro.getState();
    const remaining = Pomodoro.getRemainingTime(state);
    const formattedTime = Pomodoro.formatTime(remaining);
    const progress = state.running ? ((Date.now() - state.startedAt) / (state.duration * 60 * 1000)) * 100 : 0;
    container.innerHTML = `
      <div class="focus-container">
        <div class="timer-display">
          <div class="timer-circle" style="--progress: ${Math.min(progress, 100)}%">
            <span class="timer-text" id="timer-text">${formattedTime}</span>
            <span class="timer-label">${state.isBreak ? 'Pause' : 'Focus'}</span>
          </div>
        </div>
        <div class="timer-controls">
          ${!state.running ? `<button id="btn-start-pomodoro" class="btn btn-primary">${state.remainingMs ? 'Reprendre' : 'Demarrer'}</button>` : `<button id="btn-pause-pomodoro" class="btn btn-warning">Pause</button>`}
          <button id="btn-stop-pomodoro" class="btn btn-danger" ${!state.running && !state.remainingMs ? 'disabled' : ''}>Arreter</button>
          <button id="btn-reset-pomodoro" class="btn btn-sm">Reset</button>
        </div>
        <div class="timer-settings">
          <div class="setting-row"><label>Travail :</label><input type="number" id="work-duration" value="${state.workDuration}" min="1" max="120" class="input-sm"> min</div>
          <div class="setting-row"><label>Pause :</label><input type="number" id="break-duration" value="${state.breakDuration}" min="1" max="60" class="input-sm"> min</div>
        </div>
        <div class="pomodoro-stats">Sessions completees : <strong>${state.sessionsCompleted || 0}</strong></div>
      </div>
    `;
    this.bindFocusEvents(state);
  },

  bindFocusEvents(state) {
    document.getElementById('btn-start-pomodoro')?.addEventListener('click', async () => {
      const work = parseInt(document.getElementById('work-duration').value) || 25;
      const brk = parseInt(document.getElementById('break-duration').value) || 5;
      if (state.remainingMs) await Pomodoro.resume(); else await Pomodoro.start(work, brk);
      this.showView('focus');
    });
    document.getElementById('btn-pause-pomodoro')?.addEventListener('click', async () => { await Pomodoro.pause(); this.showView('focus'); });
    document.getElementById('btn-stop-pomodoro')?.addEventListener('click', async () => { await Pomodoro.stop(); this.showView('focus'); });
    document.getElementById('btn-reset-pomodoro')?.addEventListener('click', async () => { await Pomodoro.reset(); this.showView('focus'); });
  },

  startPomodoroTick() {
    this.pomodoroInterval = setInterval(async () => {
      if (this.currentView !== 'focus') return;
      const state = await Pomodoro.getState();
      if (!state.running) return;
      const remaining = Pomodoro.getRemainingTime(state);
      const timerText = document.getElementById('timer-text');
      if (timerText) timerText.textContent = Pomodoro.formatTime(remaining);
      const progress = ((Date.now() - state.startedAt) / (state.duration * 60 * 1000)) * 100;
      const circle = document.querySelector('.timer-circle');
      if (circle) circle.style.setProperty('--progress', `${Math.min(progress, 100)}%`);
    }, 1000);
  },

  // ========================================
  // SETTINGS VIEW
  // ========================================
  async renderSettingsView(container) {
    const settings = await Storage.getSettings();
    const rules = await RulesManager.getRules();
    const suggestedRules = RulesManager.getSuggestedRules();
    container.innerHTML = `
      <div class="settings-container">
        <div class="section-title">Apparence</div>
        <div class="setting-row">
          <label>Theme :</label>
          <select id="setting-theme">
            <option value="auto" ${settings.theme === 'auto' ? 'selected' : ''}>Auto</option>
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Clair</option>
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Sombre</option>
          </select>
        </div>
        <div class="section-title">Suspension automatique</div>
        <div class="setting-row"><label><input type="checkbox" id="setting-suspension" ${settings.suspensionEnabled ? 'checked' : ''}> Suspendre les onglets inactifs</label></div>
        <div class="setting-row"><label>Apres :</label><input type="number" id="setting-timeout" value="${settings.suspensionTimeout}" min="5" max="240" class="input-sm"> minutes</div>
        <div class="section-title">Regles automatiques</div>
        <div class="rules-list">
          ${rules.map((rule, i) => `<div class="rule-item"><label class="rule-toggle"><input type="checkbox" class="rule-enabled" data-index="${i}" ${rule.enabled ? 'checked' : ''}></label><span class="rule-pattern">${this.escapeHtml(rule.pattern)}</span><span class="rule-arrow">\u2192</span><span class="rule-group color-${rule.color}">${this.escapeHtml(rule.groupName)}</span><button class="btn-icon btn-delete-rule" data-index="${i}">\u2716</button></div>`).join('')}
          ${rules.length === 0 ? '<div class="empty-state">Aucune regle</div>' : ''}
        </div>
        <div class="add-rule-form">
          <input type="text" id="rule-pattern" placeholder="Motif (ex: github.com)" class="input-sm">
          <input type="text" id="rule-group-name" placeholder="Nom du groupe" class="input-sm">
          <select id="rule-color" class="input-sm">
            <option value="blue">Bleu</option><option value="red">Rouge</option><option value="yellow">Jaune</option><option value="green">Vert</option>
            <option value="pink">Rose</option><option value="purple">Violet</option><option value="cyan">Cyan</option><option value="orange">Orange</option><option value="grey">Gris</option>
          </select>
          <button id="btn-add-rule" class="btn btn-sm btn-primary">Ajouter</button>
        </div>
        <div class="section-title">Regles suggerees</div>
        <div class="suggested-rules">
          ${suggestedRules.map(rule => `<button class="btn btn-sm btn-suggested-rule" data-pattern="${this.escapeHtml(rule.pattern)}" data-group="${this.escapeHtml(rule.groupName)}" data-color="${rule.color}">${this.escapeHtml(rule.pattern)} \u2192 ${this.escapeHtml(rule.groupName)}</button>`).join('')}
        </div>
        <div class="section-title">Donnees</div>
        <div class="setting-row">
          <button id="btn-import-data" class="btn btn-sm">Importer</button>
          <button id="btn-export-data" class="btn btn-sm">Exporter</button>
        </div>
        <div class="section-title">Raccourcis clavier</div>
        <div class="shortcuts-list">
          <div class="shortcut-item"><kbd>Ctrl+Shift+F</kbd> Rechercher</div>
          <div class="shortcut-item"><kbd>Ctrl+Shift+S</kbd> Sauvegarder session</div>
          <div class="shortcut-item"><kbd>Ctrl+Shift+D</kbd> Fermer doublons</div>
          <div class="shortcut-item"><kbd>Ctrl+Shift+P</kbd> Mode Focus</div>
        </div>
      </div>
    `;
    this.bindSettingsEvents(settings);
  },

  bindSettingsEvents(settings) {
    document.getElementById('setting-theme')?.addEventListener('change', async (e) => { settings.theme = e.target.value; await Storage.saveSettings(settings); this.applyTheme(); });
    document.getElementById('setting-suspension')?.addEventListener('change', async (e) => { settings.suspensionEnabled = e.target.checked; await Storage.saveSettings(settings); });
    document.getElementById('setting-timeout')?.addEventListener('change', async (e) => { settings.suspensionTimeout = parseInt(e.target.value) || 30; await Storage.saveSettings(settings); });
    document.getElementById('btn-add-rule')?.addEventListener('click', async () => {
      const pattern = document.getElementById('rule-pattern').value.trim();
      const groupName = document.getElementById('rule-group-name').value.trim();
      const color = document.getElementById('rule-color').value;
      if (pattern && groupName) { await RulesManager.addRule(pattern, groupName, color); this.showView('settings'); this.showToast('Regle ajoutee'); }
    });
    document.querySelectorAll('.btn-delete-rule').forEach(btn => {
      btn.addEventListener('click', async () => { await RulesManager.deleteRule(parseInt(btn.dataset.index)); this.showView('settings'); });
    });
    document.querySelectorAll('.rule-enabled').forEach(cb => {
      cb.addEventListener('change', async () => { await RulesManager.toggleRule(parseInt(cb.dataset.index)); });
    });
    document.querySelectorAll('.btn-suggested-rule').forEach(btn => {
      btn.addEventListener('click', async () => { await RulesManager.addRule(btn.dataset.pattern, btn.dataset.group, btn.dataset.color); this.showView('settings'); this.showToast('Regle ajoutee'); });
    });
    document.getElementById('btn-import-data')?.addEventListener('click', () => {
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.json';
      input.onchange = async (e) => { try { await Storage.importAll(JSON.parse(await e.target.files[0].text())); this.showView('settings'); this.showToast('Donnees importees'); } catch { this.showToast('Fichier invalide', 'error'); } };
      input.click();
    });
    document.getElementById('btn-export-data')?.addEventListener('click', async () => { this.downloadJSON(JSON.stringify(await Storage.exportAll(), null, 2), 'tab-organizer-backup.json'); });
  },

  // ========================================
  // STATS & UTILITIES
  // ========================================
  async updateStats() {
    const stats = await TabManager.getStats();
    const statsBar = document.getElementById('stats-bar');
    if (statsBar) {
      statsBar.innerHTML = `<span>\uD83D\uDCC4 ${stats.totalTabs}</span><span>\uD83D\uDDA5 ${stats.totalWindows}</span><span>\uD83D\uDCC1 ${stats.totalGroups}</span><span>\uD83D\uDD04 ${stats.duplicates}</span>`;
    }
  },

  escapeHtml(str) { if (!str) return ''; const div = document.createElement('div'); div.textContent = str; return div.innerHTML; },

  showToast(message, type = 'success') {
    const existing = document.querySelector('.toast'); if (existing) existing.remove();
    const toast = document.createElement('div'); toast.className = `toast toast-${type}`; toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 2500);
  },

  timeAgo(timestamp) {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return 'A l\'instant';
    const minutes = Math.floor(seconds / 60); if (minutes < 60) return `Il y a ${minutes}min`;
    const hours = Math.floor(minutes / 60); if (hours < 24) return `Il y a ${hours}h`;
    return `Il y a ${Math.floor(hours / 24)}j`;
  },

  downloadJSON(content, filename) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }
};
