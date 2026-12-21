import type { AudioRecorderService } from './interfaces';

export class BrowserAudioRecorder implements AudioRecorderService {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private parts: BlobPart[] = [];
  private finishedBlob: Blob | null = null;
  private stopPromise: Promise<Blob | null> | null = null;
  private wakeLock: { release: () => Promise<void>; addEventListener?: (type: 'release', listener: () => void) => void } | null = null;
  private onVisibilityChange = () => {
    if (document.visibilityState === 'visible' && this.recorder?.state === 'recording' && !this.wakeLock) {
      void this.requestWakeLock();
    }
  };

  private async requestWakeLock() {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (type: 'release', listener: () => void) => void }> } };
    if (!nav.wakeLock || document.visibilityState !== 'visible') return;
    try {
      const lock = await nav.wakeLock.request('screen');
      this.wakeLock = lock;
      lock.addEventListener?.('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
    } catch { /* Recording still works when wake lock is unavailable. */ }
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este navegador não permite gravação de áudio. Use um navegador atualizado e conceda acesso ao microfone.');
    const wakeLockRequest = this.requestWakeLock();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.parts = [];
      this.finishedBlob = null;
      const type = ['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
      this.recorder = recorder;
      recorder.ondataavailable = event => { if (this.recorder === recorder && event.data.size) this.parts.push(event.data); };
      this.stopPromise = new Promise(resolve => {
        recorder.addEventListener('stop', () => {
          const blob = this.recorder === recorder
            ? new Blob(this.parts, { type: recorder.mimeType || 'audio/webm' })
            : null;
          if (this.recorder === recorder) {
            this.finishedBlob = blob;
            this.release();
          }
          resolve(blob);
        }, { once: true });
      });
      recorder.start(15000);
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      await wakeLockRequest;
    } catch (error) {
      await wakeLockRequest;
      this.release();
      throw error;
    }
  }
  pause() {
    if (this.recorder?.state === 'recording') this.recorder.pause();
    void this.releaseWakeLock();
  }
  resume() {
    if (this.recorder?.state === 'paused') this.recorder.resume();
    void this.requestWakeLock();
  }
  async stop() {
    const recorder = this.recorder;
    if (!recorder) return this.finishedBlob?.size ? this.finishedBlob : null;
    const completion = this.stopPromise;
    if (recorder.state !== 'inactive') recorder.stop();
    const blob = this.finishedBlob ?? await completion;
    this.release();
    return blob?.size ? blob : null;
  }
  cancel() {
    const recorder = this.recorder;
    this.parts = [];
    this.finishedBlob = null;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    this.release();
  }
  private async releaseWakeLock() {
    const lock = this.wakeLock;
    this.wakeLock = null;
    if (lock) try { await lock.release(); } catch { /* The browser may have released it already. */ }
  }
  private release() {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.recorder = null;
    void this.releaseWakeLock();
  }
}
