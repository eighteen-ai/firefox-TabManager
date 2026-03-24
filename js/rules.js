// ========================================
// Auto-Rules Management (Firefox - virtual groups)
// ========================================

import { Storage } from './storage.js';
import { TabManager } from './tabs.js';

export const RulesManager = {
  async getRules() {
    return Storage.getRules();
  },

  async addRule(pattern, groupName, color = 'blue') {
    const rule = { pattern, groupName, color, enabled: true, createdAt: Date.now() };
    return Storage.addRule(rule);
  },

  async deleteRule(index) {
    return Storage.deleteRule(index);
  },

  async toggleRule(index) {
    const rules = await Storage.getRules();
    if (rules[index]) {
      rules[index].enabled = !rules[index].enabled;
      await Storage.saveRules(rules);
    }
    return rules;
  },

  async applyAllRules() {
    const rules = await this.getRules();
    if (rules.length === 0) return 0;

    const tabs = await chrome.tabs.query({ currentWindow: true });
    let applied = 0;

    for (const tab of tabs) {
      if (!tab.url || tab.url.startsWith('about:')) continue;

      for (const rule of rules) {
        if (!rule.enabled) continue;
        if (this.matchRule(tab.url, rule.pattern)) {
          await this.applyRuleToTab(tab, rule);
          applied++;
          break;
        }
      }
    }
    return applied;
  },

  matchRule(url, pattern) {
    try {
      if (pattern.startsWith('/') && pattern.endsWith('/')) {
        const regex = new RegExp(pattern.slice(1, -1), 'i');
        return regex.test(url);
      }
      return url.toLowerCase().includes(pattern.toLowerCase());
    } catch {
      return false;
    }
  },

  // Utilise les groupes virtuels au lieu de chrome.tabGroups
  async applyRuleToTab(tab, rule) {
    try {
      const groups = await TabManager.getVirtualGroups();
      let group = groups.find(g => g.title === rule.groupName);

      if (group) {
        if (!group.tabIds.includes(tab.id)) {
          // Retirer de tout autre groupe
          for (const g of groups) {
            g.tabIds = g.tabIds.filter(id => id !== tab.id);
          }
          group.tabIds.push(tab.id);
        }
      } else {
        // Retirer de tout autre groupe
        for (const g of groups) {
          g.tabIds = g.tabIds.filter(id => id !== tab.id);
        }
        groups.push({
          id: Date.now(),
          title: rule.groupName,
          color: rule.color,
          collapsed: false,
          tabIds: [tab.id]
        });
      }

      const cleaned = groups.filter(g => g.tabIds.length > 0);
      await TabManager.saveVirtualGroups(cleaned);
    } catch (e) {
      console.error('Apply rule to tab error:', e);
    }
  },

  getSuggestedRules() {
    return [
      { pattern: 'github.com', groupName: 'Dev', color: 'grey' },
      { pattern: 'stackoverflow.com', groupName: 'Dev', color: 'grey' },
      { pattern: 'youtube.com', groupName: 'Media', color: 'red' },
      { pattern: 'twitter.com', groupName: 'Social', color: 'blue' },
      { pattern: 'x.com', groupName: 'Social', color: 'blue' },
      { pattern: 'linkedin.com', groupName: 'Social', color: 'blue' },
      { pattern: 'mail.google.com', groupName: 'Mail', color: 'yellow' },
      { pattern: 'outlook.', groupName: 'Mail', color: 'yellow' },
      { pattern: 'docs.google.com', groupName: 'Docs', color: 'green' },
      { pattern: 'notion.so', groupName: 'Docs', color: 'green' },
      { pattern: 'slack.com', groupName: 'Communication', color: 'purple' },
      { pattern: 'discord.com', groupName: 'Communication', color: 'purple' }
    ];
  }
};
