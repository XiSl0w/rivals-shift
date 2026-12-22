// Only background checks use cached state. Launch and switch guards read Steam directly.
export class GameMonitor {
  private pending?: Promise<boolean>;
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private state?: boolean;

  constructor(
    private readonly probe: () => Promise<boolean>,
    private readonly changed: (running: boolean, initial: boolean) => void,
  ) {}

  get running() { return this.state === true; }

  read(): Promise<boolean> {
    if (this.state !== undefined) return Promise.resolve(this.state);
    return this.sample();
  }

  sample(): Promise<boolean> {
    if (this.pending) return this.pending;
    this.pending = this.probe().then(running => {
      const previous = this.state;
      if (!this.stopped && running !== previous) {
        this.state = running;
        this.changed(running, previous === undefined);
      }
      return running;
    }).catch(() => this.running).finally(() => { this.pending = undefined; });
    return this.pending;
  }

  async start() {
    const tick = async () => {
      await this.sample();
      if (!this.stopped) this.timer = setTimeout(tick, this.running ? 10_000 : 5_000);
    };
    await tick();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
