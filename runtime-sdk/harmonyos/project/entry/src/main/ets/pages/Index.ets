// SPDX-License-Identifier: Apache-2.0
import egret from 'libegret_runtime.so';
import type { TickResult } from '../../cpp/types/libegret_runtime/index';
import { NetworkProvider } from './NetworkProvider';

class EgretSurfaceController extends XComponentController {
  surfaceId: string = '';
  changed: (id: string) => void = () => {};
  destroyed: (id: string) => void = () => {};
  onSurfaceCreated(id: string): void { this.surfaceId = id; this.changed(id); }
  onSurfaceChanged(id: string, rect: SurfaceRect): void {
    if (id === this.surfaceId) this.changed(id);
  }
  onSurfaceDestroyed(id: string): void {
    if (id !== this.surfaceId) return;
    this.destroyed(id);
    this.surfaceId = '';
  }
}

@Entry
@Component
struct Index {
  private controller: EgretSurfaceController = new EgretSurfaceController();
  private timer: number = -1;
  private hostOpen: boolean = false;
  private network: NetworkProvider | undefined = undefined;
  private readGeneration: number = 0;
  private pendingReads: number = 0;
  private pageShown: boolean = false;
  private logicalWidth: number = 320;
  private logicalHeight: number = 192;
  @State availableWidth: number = 1;
  @State availableHeight: number = 1;
  @State stageWidth: number = 1;
  @State stageHeight: number = 1;
  @State failure: string = '';
  @StorageProp('egretActive') @Watch('updateActivity') foreground: boolean = false;

  aboutToAppear(): void {
    this.readGeneration++;
    this.pendingReads = 0;
    this.controller.changed = (id: string): void => {
      if (this.hostOpen) {
        try { egret.surface(id); } catch (error) { this.fail(String(error)); }
      }
    };
    this.controller.destroyed = (id: string): void => {
      if (this.hostOpen) {
        try { egret.destroySurface(id); } catch (error) { this.fail(String(error)); }
      }
    };
    try {
      const context = this.getUIContext().getHostContext();
      if (context === undefined) throw new Error('Egret game page has no host context');
      const script = context.resourceManager.getRawFileContentSync('scene.js');
      egret.open(script, context.filesDir, context.resourceManager);
      this.hostOpen = true;
      this.network = new NetworkProvider((id, ok, text) => {
        if (!this.hostOpen) return;
        try { egret.networkResult(id, ok, text); } catch (error) { this.fail(String(error)); }
      });
      if (this.controller.surfaceId !== '') egret.surface(this.controller.surfaceId);
      this.updateActivity();
    } catch (error) { this.fail(String(error)); }
  }
  onPageShow(): void { this.pageShown = true; this.updateActivity(); }
  onPageHide(): void { this.pageShown = false; this.updateActivity(); }
  aboutToDisappear(): void {
    this.pageShown = false;
    this.stopTimer();
    this.network?.close();
    this.network = undefined;
    this.controller.changed = () => {};
    this.controller.destroyed = () => {};
    if (this.hostOpen) {
      this.hostOpen = false;
      try { egret.close(); } catch (error) { this.failure = String(error); }
    }
  }
  private stopTimer(): void {
    if (this.timer !== -1) clearInterval(this.timer);
    this.timer = -1;
  }
  private fail(message: string): void {
    this.failure = message;
    this.stopTimer();
    this.network?.close();
    this.network = undefined;
    if (this.hostOpen) {
      this.hostOpen = false;
      try { egret.close(); } catch (error) { this.failure += '; ' + String(error); }
    }
  }
  private updateActivity(): void {
    this.stopTimer();
    if (!this.hostOpen) return;
    const active = this.foreground && this.pageShown;
    try {
      egret.active(active);
      if (active) this.timer = setInterval(() => { this.draw(); }, 16);
    } catch (error) { this.fail(String(error)); }
  }
  private updateLayout(): void {
    const width = Math.max(1, Math.min(this.availableWidth, this.availableHeight * this.logicalWidth / this.logicalHeight));
    const height = width * this.logicalHeight / this.logicalWidth;
    if (this.hostOpen && (width !== this.stageWidth || height !== this.stageHeight)) {
      try { egret.cancelPointers(); } catch (error) { this.fail(String(error)); }
    }
    this.stageWidth = width;
    this.stageHeight = height;
  }
  private draw(): void {
    try {
      const frame: TickResult = egret.tick(8 - this.pendingReads);
      if (frame.networkJobs) this.network?.dispatch(frame.networkJobs);
      if (frame.reads) {
        for (const read of frame.reads) {
          this.pendingReads++;
          this.readPart(this.readGeneration, read.id, read.resource);
        }
      }
      if (frame.ready && (frame.width !== this.logicalWidth || frame.height !== this.logicalHeight)) {
        this.logicalWidth = frame.width;
        this.logicalHeight = frame.height;
        this.updateLayout();
      }
    } catch (error) { this.fail(String(error)); }
  }
  private async readPart(generation: number, id: number, resource: string): Promise<void> {
    let bytes: Uint8Array | null = null;
    try {
      // Only generated flat rawfile IDs are accessible to the game VM.
      if (/^asset-[a-f0-9]{64}(-[0-9]{1,12})?\.data$/.test(resource)) {
        const context = this.getUIContext().getHostContext();
        if (context === undefined) throw new Error('Egret game page has no host context');
        const data = await context.resourceManager.getRawFileContent(resource);
        if (data.byteLength <= 65536) bytes = data;
      }
    } catch { bytes = null; }
    if (!this.hostOpen || generation !== this.readGeneration) return;
    this.pendingReads--;
    try { egret.readResult(id, bytes); } catch (error) { this.fail(String(error)); }
  }
  private touch(event: TouchEvent): void {
    if (!this.hostOpen || !this.foreground || !this.pageShown) return;
    let phase = '';
    if (event.type === TouchType.Down) phase = 'down';
    else if (event.type === TouchType.Move) phase = 'move';
    else if (event.type === TouchType.Up) phase = 'up';
    else if (event.type === TouchType.Cancel) phase = 'cancel';
    if (phase === '') return;
    try {
      for (const touch of event.changedTouches) {
        egret.pointer(phase, touch.id + 1, touch.x * this.logicalWidth / this.stageWidth, touch.y * this.logicalHeight / this.stageHeight);
      }
    } catch (error) { this.fail(String(error)); }
  }
  build() {
    Stack({ alignContent: Alignment.Center }) {
      XComponent({ id: 'egretSurface', type: XComponentType.SURFACE, controller: this.controller })
        .width(this.stageWidth)
        .height(this.stageHeight)
        .onTouch((event: TouchEvent) => { this.touch(event); })
      if (this.failure !== '') {
        Text(this.failure).fontColor(Color.White).backgroundColor(Color.Black).padding(16).width('90%')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Black)
    .onAreaChange((_old: Area, area: Area) => {
      const width = Number(area.width);
      const height = Number(area.height);
      if (!Number.isFinite(width) || !Number.isFinite(height)) return;
      this.availableWidth = width;
      this.availableHeight = height;
      this.updateLayout();
    })
  }
}
