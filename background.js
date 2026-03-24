// ========================================
// Tab Organizer Pro - Firefox Background Script
// ========================================

// Polyfill: Firefox utilise browser.* avec promesses, chrome.* fonctionne aussi
const api = typeof browser !== 'undefined' ? browser : chrome;

// --- Badge: afficher le nombre d'onglets ---
async function updateBadge() {
  try {
    const tabs = await api.tabs.query({});
    const count = tabs.length;
    api.browserAction.setBadgeText({ text: count.toString() });
    api.browserAction.setBadgeBackgroundColor({
      color: count > 20 ? '#e74c3c' : count > 10 ? '#f39c12' : '#27ae60'
    });
  } catch (e) {
    // ignore
  }
}

api.tabs.onCreated.addListener(updateBadge);
api.tabs.onRemoved.addListener(updateBadge);
api.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete') updateBadge();
});
api.runtime.onStartup.addListener(updateBadge);
api.runtime.onInstalled.addListener(updateBadge);

// --- Sidebar (Firefox natif) ---
// La sidebar est geree nativement par Firefox via sidebar_action dans le manifest

// --- Auto-sort par domaine ---
async function autoSortIfEnabled(tabId) {
  try {
    const { autoSortByDomain } = await api.storage.local.get('autoSortByDomain');
    if (!autoSortByDomain) return;
    await autoSortTab(tabId);
  } catch (e) {
    console.error('Auto-sort error:', e);
  }
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return 'other';
  }
}

async function autoSortTab(tabId) {
  try {
    const tab = await api.tabs.get(tabId);
    if (tab.pinned || !tab.url || tab.url.startsWith('about:') || tab.url.startsWith('moz-extension://')) return;

    const allTabs = await api.tabs.query({ windowId: tab.windowId });
    const unpinned = allTabs.filter(t => !t.pinned);
    const pinnedCount = allTabs.length - unpinned.length;
    const domain = getDomain(tab.url);

    const others = unpinned.filter(t => t.id !== tabId);
    let targetIndex = pinnedCount + others.length;

    for (let i = 0; i < others.length; i++) {
      const otherDomain = getDomain(others[i].url);
      if (domain.localeCompare(otherDomain) < 0) {
        targetIndex = others[i].index;
        break;
      }
      if (domain === otherDomain) {
        let lastSameDomain = i;
        while (lastSameDomain + 1 < others.length && getDomain(others[lastSameDomain + 1].url) === domain) {
          lastSameDomain++;
        }
        targetIndex = others[lastSameDomain].index + 1;
        break;
      }
    }

    if (tab.index !== targetIndex) {
      await api.tabs.move(tabId, { index: targetIndex });
    }
  } catch (e) {
    // Tab may have been closed
  }
}

// Auto-sort quand un nouvel onglet charge sa premiere URL
api.tabs.onCreated.addListener(async (tab) => {
  setTimeout(() => autoSortIfEnabled(tab.id), 800);
});

// --- Auto-rules & auto-sort quand l'URL change ---
api.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Auto-sort uniquement quand l'URL change reellement
  if (changeInfo.url) {
    await autoSortIfEnabled(tabId);
  }

  if (changeInfo.status !== 'complete' || !tab.url) return;

  // Auto-rules (groupes virtuels stockes en storage)
  try {
    const { autoRules } = await api.storage.local.get('autoRules');
    if (!autoRules || autoRules.length === 0) return;

    for (const rule of autoRules) {
      if (!rule.enabled) continue;
      if (matchRule(tab.url, rule.pattern)) {
        await applyRuleToTab(tab, rule);
        break;
      }
    }
  } catch (e) {
    console.error('Auto-rule error:', e);
  }
});

function matchRule(url, pattern) {
  try {
    if (pattern.startsWith('/') && pattern.endsWith('/')) {
      const regex = new RegExp(pattern.slice(1, -1), 'i');
      return regex.test(url);
    }
    return url.toLowerCase().includes(pattern.toLowerCase());
  } catch {
    return false;
  }
}

// Groupes virtuels : stockes dans storage, pas de chrome.tabGroups
async function applyRuleToTab(tab, rule) {
  try {
    const { virtualGroups } = await api.storage.local.get('virtualGroups');
    const groups = virtualGroups || [];

    let group = groups.find(g => g.name === rule.groupName);
    if (!group) {
      group = { id: Date.now(), name: rule.groupName, color: rule.color || 'blue', tabIds: [] };
      groups.push(group);
    }

    if (!group.tabIds.includes(tab.id)) {
      // Retirer de tout autre groupe
      for (const g of groups) {
        g.tabIds = g.tabIds.filter(id => id !== tab.id);
      }
      group.tabIds.push(tab.id);
    }

    // Nettoyer les groupes vides
    const cleaned = groups.filter(g => g.tabIds.length > 0);
    await api.storage.local.set({ virtualGroups: cleaned });
  } catch (e) {
    console.error('Apply rule error:', e);
  }
}

// --- Suspension d'onglets inactifs ---
api.alarms.create('check-inactive-tabs', { periodInMinutes: 1 });

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'check-inactive-tabs') {
    await checkAndSuspendInactiveTabs();
  }
  if (alarm.name === 'pomodoro-timer') {
    await handlePomodoroAlarm();
  }
});

async function checkAndSuspendInactiveTabs() {
  try {
    const { suspensionEnabled, suspensionTimeout } = await api.storage.local.get([
      'suspensionEnabled', 'suspensionTimeout'
    ]);
    if (!suspensionEnabled) return;

    const timeout = (suspensionTimeout || 30) * 60 * 1000;
    const { tabActivity } = await api.storage.local.get('tabActivity');
    if (!tabActivity) return;

    const now = Date.now();
    const tabs = await api.tabs.query({ active: false, pinned: false });

    for (const tab of tabs) {
      if (tab.url.startsWith('about:') || tab.url.startsWith('moz-extension://')) continue;
      const lastActive = tabActivity[tab.id];
      if (lastActive && (now - lastActive) > timeout) {
        await suspendTab(tab);
      }
    }
  } catch (e) {
    console.error('Suspension check error:', e);
  }
}

async function suspendTab(tab) {
  try {
    const suspendUrl = api.runtime.getURL(
      `suspended.html?title=${encodeURIComponent(tab.title)}&url=${encodeURIComponent(tab.url)}&favicon=${encodeURIComponent(tab.favIconUrl || '')}`
    );
    await api.tabs.update(tab.id, { url: suspendUrl });
    const { suspendedTabs } = await api.storage.local.get('suspendedTabs');
    const suspended = suspendedTabs || {};
    suspended[tab.id] = { title: tab.title, url: tab.url, favicon: tab.favIconUrl };
    await api.storage.local.set({ suspendedTabs: suspended });
  } catch (e) {
    console.error('Suspend tab error:', e);
  }
}

// Tracker l'activite des onglets
api.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const { tabActivity } = await api.storage.local.get('tabActivity');
    const activity = tabActivity || {};
    activity[activeInfo.tabId] = Date.now();
    await api.storage.local.set({ tabActivity: activity });
  } catch (e) { /* ignore */ }
  updateBadge();
});

// Nettoyer l'activite et les groupes virtuels quand un onglet est ferme
api.tabs.onRemoved.addListener(async (tabId) => {
  try {
    const { tabActivity, suspendedTabs, virtualGroups } = await api.storage.local.get([
      'tabActivity', 'suspendedTabs', 'virtualGroups'
    ]);
    if (tabActivity) {
      delete tabActivity[tabId];
      await api.storage.local.set({ tabActivity });
    }
    if (suspendedTabs) {
      delete suspendedTabs[tabId];
      await api.storage.local.set({ suspendedTabs });
    }
    // Retirer des groupes virtuels
    if (virtualGroups) {
      for (const g of virtualGroups) {
        g.tabIds = g.tabIds.filter(id => id !== tabId);
      }
      const cleaned = virtualGroups.filter(g => g.tabIds.length > 0);
      await api.storage.local.set({ virtualGroups: cleaned });
    }
  } catch (e) { /* ignore */ }
});

// --- Historique des onglets fermes ---
const tabInfoCache = {};

api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.url && !tab.url.startsWith('about:') && !tab.url.startsWith('moz-extension://')) {
    tabInfoCache[tabId] = {
      title: tab.title,
      url: tab.url,
      favicon: tab.favIconUrl,
      closedAt: null
    };
  }
});

api.tabs.onRemoved.addListener(async (tabId) => {
  const info = tabInfoCache[tabId];
  if (info && info.url) {
    info.closedAt = Date.now();
    try {
      const { closedTabsHistory } = await api.storage.local.get('closedTabsHistory');
      const history = closedTabsHistory || [];
      history.unshift(info);
      if (history.length > 50) history.length = 50;
      await api.storage.local.set({ closedTabsHistory: history });
    } catch (e) { /* ignore */ }
    delete tabInfoCache[tabId];
  }
});

// --- Pomodoro Timer ---
async function handlePomodoroAlarm() {
  try {
    const { pomodoroState } = await api.storage.local.get('pomodoroState');
    if (!pomodoroState || !pomodoroState.running) return;

    const elapsed = Date.now() - pomodoroState.startedAt;
    const duration = pomodoroState.duration * 60 * 1000;

    if (elapsed >= duration) {
      api.notifications.create('pomodoro-done', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'Tab Organizer Pro',
        message: pomodoroState.isBreak
          ? 'Pause terminee ! Reprenez le travail.'
          : 'Session terminee ! Prenez une pause.'
      });

      const newState = {
        running: false,
        isBreak: !pomodoroState.isBreak,
        duration: pomodoroState.isBreak ? pomodoroState.workDuration : pomodoroState.breakDuration,
        workDuration: pomodoroState.workDuration,
        breakDuration: pomodoroState.breakDuration,
        sessionsCompleted: pomodoroState.isBreak
          ? pomodoroState.sessionsCompleted
          : (pomodoroState.sessionsCompleted || 0) + 1,
        startedAt: null
      };
      await api.storage.local.set({ pomodoroState: newState });

      if (!pomodoroState.isBreak) {
        await restoreFocusHiddenTabs();
      }
    }
  } catch (e) {
    console.error('Pomodoro alarm error:', e);
  }
}

async function restoreFocusHiddenTabs() {
  try {
    const { focusHiddenTabs } = await api.storage.local.get('focusHiddenTabs');
    if (focusHiddenTabs && focusHiddenTabs.length > 0) {
      for (const tabInfo of focusHiddenTabs) {
        await api.tabs.create({ url: tabInfo.url, active: false });
      }
      await api.storage.local.set({ focusHiddenTabs: [] });
    }
  } catch (e) {
    console.error('Restore focus tabs error:', e);
  }
}

// --- Commandes clavier ---
api.commands.onCommand.addListener(async (command) => {
  if (command === 'close-duplicates') await closeDuplicateTabs();
  if (command === 'save-session') await quickSaveSession();
  if (command === 'toggle-focus') await toggleFocusMode();
});

async function closeDuplicateTabs() {
  const tabs = await api.tabs.query({ currentWindow: true });
  const seen = new Map();
  const toClose = [];
  for (const tab of tabs) {
    const url = tab.url.replace(/\/$/, '');
    if (seen.has(url)) toClose.push(tab.id);
    else seen.set(url, tab.id);
  }
  if (toClose.length > 0) await api.tabs.remove(toClose);
}

async function quickSaveSession() {
  const tabs = await api.tabs.query({ currentWindow: true });
  const session = {
    name: `Session ${new Date().toLocaleString('fr-FR')}`,
    tabs: tabs.map(t => ({ title: t.title, url: t.url, favicon: t.favIconUrl, pinned: t.pinned })),
    createdAt: Date.now()
  };
  const { sessions } = await api.storage.local.get('sessions');
  const list = sessions || [];
  list.unshift(session);
  await api.storage.local.set({ sessions: list });

  api.notifications.create('session-saved', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Tab Organizer Pro',
    message: `Session sauvegardee (${tabs.length} onglets)`
  });
}

async function toggleFocusMode() {
  const { pomodoroState } = await api.storage.local.get('pomodoroState');
  if (pomodoroState && pomodoroState.running) {
    await api.storage.local.set({ pomodoroState: { ...pomodoroState, running: false } });
    api.alarms.clear('pomodoro-timer');
    await restoreFocusHiddenTabs();
  } else {
    const state = {
      running: true, isBreak: false, duration: 25,
      workDuration: 25, breakDuration: 5,
      sessionsCompleted: pomodoroState?.sessionsCompleted || 0,
      startedAt: Date.now()
    };
    await api.storage.local.set({ pomodoroState: state });
    api.alarms.create('pomodoro-timer', { periodInMinutes: 0.1 });
  }
}

// --- Messages depuis popup/sidebar ---
api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'openSidebar') {
    // Firefox: ouvrir la sidebar
    api.sidebarAction.open();
    sendResponse({ ok: true });
  }
  if (message.action === 'suspendTab') {
    api.tabs.get(message.tabId).then(tab => {
      suspendTab(tab).then(() => sendResponse({ ok: true }));
    });
    return true;
  }
  if (message.action === 'getBadgeCount') {
    api.tabs.query({}).then(tabs => {
      sendResponse({ count: tabs.length });
    });
    return true;
  }
});
