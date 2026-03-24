// ========================================
// Tab & Virtual Group Management (Firefox)
// Firefox n'a pas chrome.tabGroups, on utilise des groupes virtuels en storage
// ========================================

export const TabManager = {
  async getAllTabs(windowId = null) {
    const query = windowId ? { windowId } : { currentWindow: true };
    return chrome.tabs.query(query);
  },

  filterTabs(tabs, searchTerm) {
    if (!searchTerm) return tabs;
    const term = searchTerm.toLowerCase();
    return tabs.filter(tab =>
      tab.title.toLowerCase().includes(term) ||
      tab.url.toLowerCase().includes(term)
    );
  },

  sortTabs(tabs, sortBy = 'position') {
    const sorted = [...tabs];
    switch (sortBy) {
      case 'title':
        sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        break;
      case 'url':
        sorted.sort((a, b) => (a.url || '').localeCompare(b.url || ''));
        break;
      case 'domain':
        sorted.sort((a, b) => {
          const da = this.getDomain(a.url);
          const db = this.getDomain(b.url);
          return da.localeCompare(db);
        });
        break;
      case 'position':
      default:
        sorted.sort((a, b) => a.index - b.index);
    }
    return sorted;
  },

  groupByDomain(tabs) {
    const groups = {};
    for (const tab of tabs) {
      const domain = this.getDomain(tab.url);
      if (!groups[domain]) groups[domain] = [];
      groups[domain].push(tab);
    }
    return groups;
  },

  getDomain(url) {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return 'other';
    }
  },

  findDuplicates(tabs) {
    const seen = new Map();
    const duplicates = [];
    for (const tab of tabs) {
      const url = tab.url.replace(/\/$/, '');
      if (seen.has(url)) duplicates.push(tab);
      else seen.set(url, tab);
    }
    return duplicates;
  },

  async closeTabs(tabIds) {
    if (tabIds.length > 0) await chrome.tabs.remove(tabIds);
  },

  async closeDuplicates() {
    const tabs = await this.getAllTabs();
    const duplicates = this.findDuplicates(tabs);
    const ids = duplicates.map(t => t.id);
    await this.closeTabs(ids);
    return ids.length;
  },

  async closeOtherTabs(keepTabId) {
    const tabs = await this.getAllTabs();
    const ids = tabs.filter(t => t.id !== keepTabId && !t.pinned).map(t => t.id);
    await this.closeTabs(ids);
    return ids.length;
  },

  async closeTabsFromDomain(domain) {
    const tabs = await this.getAllTabs();
    const ids = tabs.filter(t => this.getDomain(t.url) === domain).map(t => t.id);
    await this.closeTabs(ids);
    return ids.length;
  },

  async activateTab(tabId) {
    await chrome.tabs.update(tabId, { active: true });
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
  },

  async moveTab(tabId, index) {
    await chrome.tabs.move(tabId, { index });
  },

  // ========================================
  // Groupes virtuels (stockes en storage)
  // ========================================
  async getVirtualGroups() {
    const { virtualGroups } = await chrome.storage.local.get('virtualGroups');
    return virtualGroups || [];
  },

  async saveVirtualGroups(groups) {
    await chrome.storage.local.set({ virtualGroups: groups });
  },

  async getTabGroups() {
    return this.getVirtualGroups();
  },

  async createGroup(tabIds, title, color = 'blue') {
    const groups = await this.getVirtualGroups();
    const group = {
      id: Date.now(),
      title,
      color,
      collapsed: false,
      tabIds: [...tabIds]
    };
    groups.push(group);
    await this.saveVirtualGroups(groups);
    return group.id;
  },

  async addToGroup(tabIds, groupId) {
    const groups = await this.getVirtualGroups();
    const group = groups.find(g => g.id === groupId);
    if (group) {
      for (const id of tabIds) {
        // Retirer de tout autre groupe
        for (const g of groups) {
          g.tabIds = g.tabIds.filter(tid => tid !== id);
        }
        group.tabIds.push(id);
      }
      await this.saveVirtualGroups(groups.filter(g => g.tabIds.length > 0));
    }
  },

  async removeFromGroup(tabIds) {
    const groups = await this.getVirtualGroups();
    for (const g of groups) {
      g.tabIds = g.tabIds.filter(id => !tabIds.includes(id));
    }
    await this.saveVirtualGroups(groups.filter(g => g.tabIds.length > 0));
  },

  async updateGroup(groupId, properties) {
    const groups = await this.getVirtualGroups();
    const group = groups.find(g => g.id === groupId);
    if (group) {
      if (properties.title !== undefined) group.title = properties.title;
      if (properties.color !== undefined) group.color = properties.color;
      if (properties.collapsed !== undefined) group.collapsed = properties.collapsed;
      await this.saveVirtualGroups(groups);
    }
  },

  async collapseGroup(groupId, collapsed = true) {
    await this.updateGroup(groupId, { collapsed });
  },

  async ungroupAll(groupId) {
    const groups = await this.getVirtualGroups();
    const filtered = groups.filter(g => g.id !== groupId);
    await this.saveVirtualGroups(filtered);
  },

  async ungroupEverything() {
    const groups = await this.getVirtualGroups();
    const totalTabs = groups.reduce((sum, g) => sum + g.tabIds.length, 0);
    await this.saveVirtualGroups([]);
    return totalTabs;
  },

  async mergeGroups(sourceGroupId, targetGroupId) {
    const groups = await this.getVirtualGroups();
    const source = groups.find(g => g.id === sourceGroupId);
    const target = groups.find(g => g.id === targetGroupId);
    if (source && target) {
      target.tabIds.push(...source.tabIds);
      const filtered = groups.filter(g => g.id !== sourceGroupId);
      await this.saveVirtualGroups(filtered);
    }
  },

  async autoGroupByDomain() {
    const tabs = await this.getAllTabs();
    const byDomain = this.groupByDomain(tabs);
    const colors = ['blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange', 'grey'];
    const groups = [];
    let colorIndex = 0;

    for (const [domain, domainTabs] of Object.entries(byDomain)) {
      if (domainTabs.length < 2) continue;
      groups.push({
        id: Date.now() + colorIndex,
        title: domain,
        color: colors[colorIndex % colors.length],
        collapsed: false,
        tabIds: domainTabs.map(t => t.id)
      });
      colorIndex++;
    }

    await this.saveVirtualGroups(groups);
  },

  // --- Tri physique ---
  async applySortInBrowser(sortBy = 'domain') {
    await this.ungroupEverything();

    const tabs = await this.getAllTabs();
    const pinnedTabs = tabs.filter(t => t.pinned);
    const unpinned = tabs.filter(t => !t.pinned);

    const sorted = this.sortTabs(unpinned, sortBy);
    const startIndex = pinnedTabs.length;

    for (let i = 0; i < sorted.length; i++) {
      const targetIndex = startIndex + i;
      if (sorted[i].index !== targetIndex) {
        await chrome.tabs.move(sorted[i].id, { index: targetIndex });
      }
    }
  },

  async autoSortTab(tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.pinned || !tab.url || tab.url.startsWith('about:') || tab.url.startsWith('moz-extension://')) return;

      const allTabs = await chrome.tabs.query({ windowId: tab.windowId });
      const unpinned = allTabs.filter(t => !t.pinned);
      const pinnedCount = allTabs.length - unpinned.length;
      const domain = this.getDomain(tab.url);

      const others = unpinned.filter(t => t.id !== tabId);
      let targetIndex = pinnedCount + others.length;

      for (let i = 0; i < others.length; i++) {
        const otherDomain = this.getDomain(others[i].url);
        if (domain.localeCompare(otherDomain) < 0) {
          targetIndex = others[i].index;
          break;
        }
        if (domain === otherDomain) {
          let lastSameDomain = i;
          while (lastSameDomain + 1 < others.length && this.getDomain(others[lastSameDomain + 1].url) === domain) {
            lastSameDomain++;
          }
          targetIndex = others[lastSameDomain].index + 1;
          break;
        }
      }

      if (tab.index !== targetIndex) {
        await chrome.tabs.move(tabId, { index: targetIndex });
      }
    } catch (e) {
      // Tab may have been closed
    }
  },

  // --- Stats ---
  async getStats() {
    const tabs = await this.getAllTabs();
    const allWindows = await chrome.windows.getAll();
    const groups = await this.getVirtualGroups();
    const domains = new Set(tabs.map(t => this.getDomain(t.url)));
    const duplicates = this.findDuplicates(tabs);

    return {
      totalTabs: tabs.length,
      totalWindows: allWindows.length,
      totalGroups: groups.length,
      totalDomains: domains.size,
      duplicates: duplicates.length,
      pinnedTabs: tabs.filter(t => t.pinned).length
    };
  }
};
