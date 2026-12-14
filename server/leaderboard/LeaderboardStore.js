class LeaderboardStore {
  constructor() {
    this.entries = [];
  }

  recordMatchResult(record) {
    if (!record) return;
    this.entries.push({
      ...record,
      timestamp: Date.now(),
    });
    if (this.entries.length > 500) {
      this.entries.sort((a, b) => (b.score || 0) - (a.score || 0));
      this.entries.length = 500;
    }
  }

  getTopScores(limit = 20) {
    return this.entries
      .slice()
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, limit);
  }

  getTop(metric = 'bestScore', limit = 25) {
    const key = metric === 'kills' ? 'kills' : metric === 'survivalTime' ? 'survivalTime' : 'score';
    return this.entries
      .slice()
      .sort((a, b) => (b[key] || b.score || 0) - (a[key] || a.score || 0))
      .slice(0, limit);
  }
}

export const leaderboardStore = new LeaderboardStore();
