/** Loud beeps made by the phone itself, so they work with no internet. */
export class Beeps {
  private context: AudioContext | null = null;

  /** Must be called from a tap, or the iPhone keeps the sound off. */
  unlock(): void {
    // Without this, the iPhone's silent switch would mute the countdown.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    this.context ??= new AudioContext();
    void this.context.resume();
  }

  private tone(hertz: number, seconds: number, delay = 0): void {
    const c = this.context;
    if (!c) return;
    const at = c.currentTime + delay;
    const sound = c.createOscillator();
    const volume = c.createGain();
    sound.type = 'square'; // carries further than a smooth tone
    sound.frequency.value = hertz;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.9, at + 0.01);
    volume.gain.setValueAtTime(0.9, at + seconds - 0.02);
    volume.gain.linearRampToValueAtTime(0, at + seconds);
    sound.connect(volume).connect(c.destination);
    sound.start(at);
    sound.stop(at + seconds);
  }

  count(last3: boolean): void {
    this.tone(last3 ? 1320 : 880, 0.16);
  }
  go(): void {
    this.tone(1760, 0.7);
  }
  finished(): void {
    this.tone(880, 0.15);
    this.tone(880, 0.15, 0.25);
  }
  close(): void {
    void this.context?.close();
    this.context = null;
  }
}
