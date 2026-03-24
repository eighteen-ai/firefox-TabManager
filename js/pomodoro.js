// Pomodoro / Focus Mode (Firefox)
import { Storage } from './storage.js';

export const Pomodoro = {
  async getState() { return Storage.getPomodoroState(); },

  async start(workDuration = 25, breakDuration = 5) {
    const state = {
      running: true, isBreak: false, duration: workDuration, workDuration, breakDuration,
      sessionsCompleted: (await this.getState()).sessionsCompleted || 0, startedAt: Date.now()
    };
    await Storage.setPomodoroState(state);
    await chrome.alarms.create('pomodoro-timer', { periodInMinutes: 0.1 });
    return state;
  },

  async stop() {
    const state = await this.getState();
    state.running = false; state.startedAt = null;
    await Storage.setPomodoroState(state);
    await chrome.alarms.clear('pomodoro-timer');
    const { focusHiddenTabs } = await Storage.get('focusHiddenTabs');
    if (focusHiddenTabs && focusHiddenTabs.length > 0) {
      for (const t of focusHiddenTabs) await chrome.tabs.create({ url: t.url, active: false });
      await Storage.set({ focusHiddenTabs: [] });
    }
    return state;
  },

  async pause() {
    const state = await this.getState(); if (!state.running) return state;
    state.running = false; state.remainingMs = (state.duration * 60 * 1000) - (Date.now() - state.startedAt);
    await Storage.setPomodoroState(state); await chrome.alarms.clear('pomodoro-timer'); return state;
  },

  async resume() {
    const state = await this.getState(); if (state.running) return state;
    const remaining = state.remainingMs || (state.duration * 60 * 1000);
    state.running = true; state.startedAt = Date.now() - ((state.duration * 60 * 1000) - remaining);
    delete state.remainingMs;
    await Storage.setPomodoroState(state); await chrome.alarms.create('pomodoro-timer', { periodInMinutes: 0.1 }); return state;
  },

  async reset() {
    const state = { running: false, isBreak: false, duration: 25, workDuration: 25, breakDuration: 5, sessionsCompleted: 0, startedAt: null };
    await Storage.setPomodoroState(state); await chrome.alarms.clear('pomodoro-timer'); await Storage.set({ focusHiddenTabs: [] }); return state;
  },

  getRemainingTime(state) {
    if (!state.running || !state.startedAt) return state.remainingMs || state.duration * 60 * 1000;
    return Math.max(0, (state.duration * 60 * 1000) - (Date.now() - state.startedAt));
  },

  formatTime(ms) {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
  }
};
