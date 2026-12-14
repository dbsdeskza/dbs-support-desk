// Only aggregate samples leave the device. Missing samples (sleep, reboot)
// must not count toward the five-minute sustained-memory threshold.
class PerformanceWindow {
  constructor(days = []) {
    this.days = new Map(days.map(d => [d.date, { ...d }]));
    this.last = 0;
    this.high = 0;
    this.normal = 0;
    this.pressure = undefined;
  }

  sample(memory, cpu, now = Date.now()) {
    if (![memory, cpu].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return false;
    if (now - this.last > 60000 || now < this.last) {
      this.high = this.normal = 0;
    }
    this.last = now;
    const date = new Date(now).toISOString().slice(0, 10);
    const d = this.days.get(date) || { date, samples: 0, highSamples: 0, avgMemory: 0, peakMemory: 0, avgCpu: 0, peakCpu: 0 };
    d.samples++;
    d.avgMemory += (memory - d.avgMemory) / d.samples;
    d.avgCpu += (cpu - d.avgCpu) / d.samples;
    d.peakMemory = Math.max(memory, d.peakMemory);
    d.peakCpu = Math.max(cpu, d.peakCpu);
    if (memory > 88) d.highSamples++;
    this.days.set(date, d);
    for (const key of this.days.keys()) {
      if (now - Date.parse(key) >= 14 * 86400000) this.days.delete(key);
    }
    this.high = memory > 88 ? this.high + 1 : 0;
    this.normal = memory <= 85 ? this.normal + 1 : 0;
    const previous = this.pressure;
    if (this.high >= 11) this.pressure = true;
    if (this.normal >= 3) this.pressure = false;
    return previous !== this.pressure && (previous !== undefined || this.pressure === true);
  }

  snapshot() {
    return [...this.days.values()].slice(-14).map(d => ({ ...d }));
  }
}

module.exports = PerformanceWindow;
