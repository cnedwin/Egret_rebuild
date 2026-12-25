// SPDX-License-Identifier: Apache-2.0
import egret from 'libegret_runtime.so';
import type { TickResult } from '../../cpp/types/libegret_runtime/index';
import { NetworkProvider } from './NetworkProvider';
import { fillsWindow, measureSurface, SurfaceViewport } from './SurfaceViewport';
import { AudioPlayers } from './AudioPlayers';
import { PhoneAwake, PhoneSense, PhoneSenses, SenseReply } from './PhoneSenses';
import { sensesOf } from './SenseList';
import displaySync from '@ohos.graphics.displaySync';
import i18n from '@ohos.i18n';
import window from '@ohos.window';
import type common from '@ohos.app.ability.common';

interface EditorOptions {
  text: string;
  multiline: boolean;
  digitsOnly: boolean;
  maxLength: number;
  inputMode: string;
  /** Hides what is typed. Such a field has one line. */
  password?: boolean;
  editorId: number;
}
interface EditorJob {
  id: number;
  cancel?: boolean;
  options?: EditorOptions;
  /** What the game writes into its open field in place of the words that it was told last. */
  text?: string;
  was?: string;
}
interface ActiveEditor {
  id: number;
  generation: number;
  options: EditorOptions;
}
/** How many pixels a game leaves free on each side of its page, as where it stays clear of a cutout, and the colour there. */
interface GamePlace {
  left: number;
  top: number;
  right: number;
  bottom: number;
  color: number;
}

class EgretSurfaceController extends XComponentController {
  surfaceId: string = '';
  /** The size of the surface in pixels. */
  width: number = 0;
  height: number = 0;
  changed: (id: string) => void = () => {};
  destroyed: (id: string) => void = () => {};
  onSurfaceCreated(id: string): void { this.surfaceId = id; this.changed(id); }
  onSurfaceChanged(id: string, rect: SurfaceRect): void {
    if (id !== this.surfaceId) return;
    this.width = rect.surfaceWidth;
    this.height = rect.surfaceHeight;
    this.changed(id);
  }
  onSurfaceDestroyed(id: string): void {
    if (id !== this.surfaceId) return;
    this.destroyed(id);
    this.surfaceId = '';
    this.width = this.height = 0;
  }
}

@Entry
@Component
struct Index {
  private controller: EgretSurfaceController = new EgretSurfaceController();
  private timer: number = -1;
  private vsync: displaySync.DisplaySync | undefined = undefined;
  private readonly onFrame: (info: displaySync.IntervalInfo) => void = (_info: displaySync.IntervalInfo): void => {
    this.draw();
  };
  private audio: AudioPlayers | undefined = undefined;
  private nativeFrameRate: number = 0;
  private hostOpen: boolean = false;
  private network: NetworkProvider | undefined = undefined;
  private senses: PhoneSenses | undefined = undefined;
  private singleLine: TextInputController = new TextInputController();
  private multiLine: TextAreaController = new TextAreaController();
  @State editing: ActiveEditor | undefined = undefined;
  @State editorText: string = '';
  private readGeneration: number = 0;
  private pendingReads: number = 0;
  private pageShown: boolean = false;
  private logicalWidth: number = 320;
  private logicalHeight: number = 192;
  private gameWindow: window.Window | undefined = undefined;
  private viewport: SurfaceViewport | undefined = undefined;
  private readonly onWindowSize: (size: window.Size) => void = (_size: window.Size): void => { this.measure(); };
  private readonly onAvoidArea: (options: window.AvoidAreaOptions) => void = (_options: window.AvoidAreaOptions): void => {
    this.measure();
  };
  /** Whether the game has the whole window. Any other keeps its own shape between bars. */
  @State fillsWindow: boolean = false;
  /** Where on the page the surface is, once the game has asked for a part of it. */
  @State place: GamePlace | undefined = undefined;
  @State availableWidth: number = 1;
  @State availableHeight: number = 1;
  @State stageWidth: number = 1;
  @State stageHeight: number = 1;
  @State failure: string = '';
  @State sceneOpening: boolean = true;
  @StorageProp('egretActive') @Watch('updateActivity') foreground: boolean = false;
  @StorageProp('egretMemory') @Watch('tellMemory') memoryWarning: string = '';

  aboutToAppear(): void {
    this.sceneOpening = true;
    this.readGeneration++;
    this.pendingReads = 0;
    this.controller.changed = (id: string): void => {
      if (this.hostOpen) {
        try { egret.surface(id); } catch (error) { this.fail(String(error)); }
        this.measure();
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
      const rateBytes = context.resourceManager.getRawFileContentSync('frame-rate.txt');
      let rate = '';
      for (let i = 0; i < rateBytes.length; i++) rate += String.fromCharCode(rateBytes[i]);
      rate = rate.trim();
      if (rate !== '0' && rate !== '30' && rate !== '60' && rate !== '90' && rate !== '120')
        throw new Error('Invalid native frame-rate request');
      this.nativeFrameRate = Number(rate);
      this.fillsWindow = fillsWindow(context.resourceManager) && this.watchWindow(context as common.UIAbilityContext);
      const script = context.resourceManager.getRawFileContentSync('scene.js');
      const answer: SenseReply = (id, ok, text) => {
        if (!this.hostOpen) return;
        try { egret.senseResult(id, ok, text); } catch (error) { this.fail(String(error)); }
      };
      const ability = context as common.UIAbilityContext;
      const senses: PhoneSense[] = [new PhoneAwake(ability, answer), ...sensesOf(ability, answer)];
      this.senses = new PhoneSenses(senses, answer);
      egret.open(script, context.filesDir, context.resourceManager, this.fillsWindow, this.senses.names,
        i18n.System.getPreferredLanguageList().join(','));
      this.hostOpen = true;
      this.network = new NetworkProvider((id, ok, text) => {
        if (!this.hostOpen) return;
        try { egret.networkResult(id, ok, text); } catch (error) { this.fail(String(error)); }
      });
      this.audio = new AudioPlayers(this.readGeneration, () => this.getUIContext().getHostContext(), {
        place: (id, seconds, playing) => { if (this.hostOpen) egret.audioPlace(id, seconds, playing); },
        ended: (id) => { if (this.hostOpen) egret.audioEnded(id); }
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
    this.clearEditor();
    this.audio?.close();
    this.audio = undefined;
    this.network?.close();
    this.network = undefined;
    this.senses?.stop();
    this.senses = undefined;
    this.controller.changed = () => {};
    this.controller.destroyed = () => {};
    this.unwatchWindow();
    if (this.hostOpen) {
      this.hostOpen = false;
      try { egret.close(); } catch (error) { this.failure = String(error); }
    }
  }
  private stopTimer(): void {
    if (this.vsync !== undefined) {
      try { this.vsync.stop(); } catch {}
      try { this.vsync.off('frame', this.onFrame); } catch {}
      this.vsync = undefined;
    }
    if (this.timer !== -1) clearInterval(this.timer);
    this.timer = -1;
  }
  private fail(message: string): void {
    this.failure = message;
    this.stopTimer();
    this.clearEditor();
    this.audio?.close();
    this.audio = undefined;
    this.network?.close();
    this.network = undefined;
    this.senses?.stop();
    this.senses = undefined;
    if (this.hostOpen) {
      this.hostOpen = false;
      try { egret.close(); } catch (error) { this.failure += '; ' + String(error); }
    }
  }
  private tellMemory(): void {
    if (!this.hostOpen || this.memoryWarning === '') return;
    try { egret.memoryPressure(this.memoryWarning.split(':')[1]); } catch (error) { this.fail(String(error)); }
  }
  private updateActivity(): void {
    this.stopTimer();
    if (!this.hostOpen) return;
    const active = this.foreground && this.pageShown;
    try {
      if (!active) {
        this.clearEditor();
        this.senses?.stop();
      }
      egret.active(active);
      if (active) this.senses?.resume();
      // No frame follows while the page is away, so its players are held here.
      this.audio?.hold(!active);
      // Prefer hardware DisplaySync cadence on the ArkUI thread, falling back to a timer if unavailable.
      if (active) {
        try {
          const sync: displaySync.DisplaySync = displaySync.create();
          if (this.nativeFrameRate > 0) {
            sync.setExpectedFrameRateRange({
              min: this.nativeFrameRate,
              max: this.nativeFrameRate,
              expected: this.nativeFrameRate
            });
          }
          sync.on('frame', this.onFrame);
          sync.start();
          this.vsync = sync;
        } catch {
          this.vsync = undefined;
          this.timer = setInterval(() => { this.draw(); }, this.nativeFrameRate ? 1000 / this.nativeFrameRate : 16);
        }
      }
    } catch (error) { this.fail(String(error)); }
  }
  /** Hears of each change of the window that the game fills. Without a window of its own a game keeps its shape between bars. */
  private watchWindow(context: common.UIAbilityContext): boolean {
    try {
      const view = context.windowStage.getMainWindowSync();
      view.on('windowSizeChange', this.onWindowSize);
      view.on('avoidAreaChange', this.onAvoidArea);
      this.gameWindow = view;
      return true;
    } catch { return false; }
  }
  private unwatchWindow(): void {
    const view = this.gameWindow;
    if (view === undefined) return;
    this.gameWindow = undefined;
    try {
      view.off('windowSizeChange', this.onWindowSize);
      view.off('avoidAreaChange', this.onAvoidArea);
    } catch { /* A window that has closed calls nobody any more. */ }
  }
  private coveredAreas(view: window.Window): window.AvoidArea[] {
    const areas: window.AvoidArea[] = [];
    for (const type of [window.AvoidAreaType.TYPE_SYSTEM, window.AvoidAreaType.TYPE_CUTOUT, window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR]) {
      try { areas.push(view.getWindowAvoidArea(type)); } catch { /* A window that is changing tells of it again. */ }
    }
    return areas;
  }
  /** Tells the game how large its surface is, and what bars and a cutout cover of it, whenever that has changed. */
  private measure(): void {
    const view = this.gameWindow, hasPart = this.place !== undefined;
    let width = this.controller.width, height = this.controller.height;
    // In a window that has turned, what a game left free of the former one may leave nothing for its surface.
    if (view === undefined || !this.hostOpen || !hasPart && (width < 1 || height < 1)) return;
    try {
      const ui = this.getUIContext();
      let x = 0, y = 0;
      try {
        // A game that has asked for a part of its page hears of the whole page, and says again what it leaves of that.
        const laid = ui.getComponentUtils().getRectangleById(hasPart ? 'egret-page' : 'egret-surface');
        x = laid.windowOffset.x;
        y = laid.windowOffset.y;
        if (hasPart) {
          width = laid.size.width;
          height = laid.size.height;
        }
      } catch {
        // It calls again when it is laid out.
        if (hasPart) return;
      }
      // A game waits for the size of its surface. Where the system does not say how that lies in the window, it is the window.
      let windowWidth = width, windowHeight = height;
      try {
        const rect = view.getWindowProperties().windowRect;
        if (rect.width >= 1 && rect.height >= 1) {
          windowWidth = rect.width;
          windowHeight = rect.height;
        }
      } catch { /* A window that is changing tells of it again. */ }
      const next = measureSurface(this.viewport, {
        width: width, height: height, density: ui.vp2px(1), x: x, y: y,
        windowWidth: windowWidth, windowHeight: windowHeight, covered: this.coveredAreas(view)
      });
      if (next === undefined || next === this.viewport) return;
      this.viewport = next;
      egret.viewport(next.revision, next.width, next.height, next.density, next.left, next.top, next.right, next.bottom);
    } catch (error) { this.fail(String(error)); }
  }
  private around(): Padding {
    const place = this.place;
    const free: Padding = place === undefined ? { left: 0, top: 0, right: 0, bottom: 0 } :
      { left: `${place.left}px`, top: `${place.top}px`, right: `${place.right}px`, bottom: `${place.bottom}px` };
    return free;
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
      if (frame.place) this.place = JSON.parse(frame.place) as GamePlace;
      if (frame.networkJobs) this.network?.dispatch(frame.networkJobs);
      if (frame.editorJobs) this.dispatchEditors(frame.editorJobs);
      if (frame.senseJobs) this.senses?.dispatch(frame.senseJobs);
      if (frame.audioJobs) this.audio?.dispatch(frame.audioJobs);
      if (frame.reads) {
        for (const read of frame.reads) {
          this.pendingReads++;
          this.readPart(this.readGeneration, read.id, read.resource);
        }
      }
      // Ready is the JS scene's readiness, not a first-presentation GPU timestamp.
      if (frame.ready && this.sceneOpening) this.sceneOpening = false;
      if (frame.ready && !this.fillsWindow && (frame.width !== this.logicalWidth || frame.height !== this.logicalHeight)) {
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
    if (!this.hostOpen || !this.foreground || !this.pageShown || this.editing !== undefined) return;
    let phase = '';
    if (event.type === TouchType.Down) phase = 'down';
    else if (event.type === TouchType.Move) phase = 'move';
    else if (event.type === TouchType.Up) phase = 'up';
    else if (event.type === TouchType.Cancel) phase = 'cancel';
    if (phase === '') return;
    // A game with the whole window has the places in units of the screen, as its size.
    const across = this.fillsWindow ? 1 : this.logicalWidth / this.stageWidth;
    const down = this.fillsWindow ? 1 : this.logicalHeight / this.stageHeight;
    try {
      for (const touch of event.changedTouches) egret.pointer(phase, touch.id + 1, touch.x * across, touch.y * down);
    } catch (error) { this.fail(String(error)); }
  }
  private dispatchEditors(json: string): void {
    const jobs: EditorJob[] = JSON.parse(json) as EditorJob[];
    for (const job of jobs) {
      if (job.cancel === true) {
        if (this.editing?.id === job.id) this.clearEditor();
        continue;
      }
      if (job.was !== undefined) {
        this.writeEditor(job);
        continue;
      }
      if (job.options === undefined || !this.hostOpen || !this.foreground || !this.pageShown) continue;
      this.clearEditor();
      egret.cancelPointers();
      this.singleLine = new TextInputController();
      this.multiLine = new TextAreaController();
      this.editorText = job.options.text;
      this.editing = {id:job.id,generation:this.readGeneration,options:job.options};
    }
  }
  // What a game makes of the words while they are typed follows those that it was told last. Where the field has others by
  // now, the game is told of them and writes again. The caret stays among the words behind it.
  private writeEditor(job: EditorJob): void {
    const editor = this.editing;
    const text = job.text;
    if (editor === undefined || editor.id !== job.id || text === undefined || this.editorText !== job.was) return;
    const controller: TextInputController | TextAreaController = editor.options.multiline ? this.multiLine : this.singleLine;
    let behind = 0;
    try { behind = Math.max(0, this.editorText.length - controller.getCaretOffset().index); }
    catch { /* A field without a caret has it at the end. */ }
    this.editorText = text;
    setTimeout(() => {
      if (this.editing !== editor || this.editorText !== text) return;
      try { controller.caretPosition(Math.max(0, text.length - behind)); }
      catch { /* The field was closed meanwhile. */ }
    }, 0);
  }
  private clearEditor(): void {
    const editor = this.editing;
    if (editor === undefined) return;
    // Retire identity before framework callbacks from stopEditing or removal run.
    this.editing = undefined;
    try {
      if (editor.options.multiline) this.multiLine.stopEditing();
      else this.singleLine.stopEditing();
    } catch { /* A removed editor no longer owns a keyboard. */ }
    this.editorText = '';
  }
  private finishEditor(id: number, confirmed: boolean, generation: number = this.readGeneration): void {
    if (this.editing?.id !== id || this.editing.generation !== generation) return;
    const text = this.editorText;
    this.clearEditor();
    if (!this.hostOpen || !this.foreground || !this.pageShown) return;
    try { egret.editorResult(id, confirmed, confirmed ? text : ''); }
    catch (error) { this.fail(String(error)); }
  }
  private editorChanged(id: number, value: string, generation: number): void {
    const editor = this.editing;
    if (editor === undefined || editor.id !== id || editor.generation !== generation) return;
    let text = editor.options.digitsOnly ? value.replace(/[^0-9]/g, '') :
      editor.options.multiline ? value : value.replace(/\r\n?|\n/g, ' ');
    if (text.length > editor.options.maxLength) {
      text = text.slice(0, editor.options.maxLength);
      const last = text.charCodeAt(text.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1);
    }
    if (this.editorText === text) return;
    this.editorText = text;
    this.reportEditor(id, 'change', text, generation);
  }
  private reportEditor(id: number, type: 'focus' | 'change', text: string, generation: number): void {
    if (this.editing?.id !== id || this.editing.generation !== generation || !this.hostOpen || !this.foreground || !this.pageShown) return;
    try { egret.editorEvent(id, type, text); }
    catch (error) { this.fail(String(error)); }
  }
  private focusEditor(id: number, generation: number): void {
    // Wait for the conditional ArkUI text field to attach to the focus tree.
    setTimeout(() => {
      if (this.editing?.id !== id || this.editing.generation !== generation || !this.hostOpen || !this.foreground || !this.pageShown) return;
      try { this.getUIContext().getFocusController().requestFocus('egret-editor-' + generation.toString() + '-' + id.toString()); }
      catch { /* The user can still focus the attached editor with a touch. */ }
    }, 50);
  }
  /** A password has dots, and a keyboard of digits where the field asks for one and holds nothing else yet. */
  private singleLineType(options: EditorOptions): InputType {
    if (options.password === true) return options.digitsOnly || options.inputMode === 'tel' && !/[^0-9]/.test(options.text) ?
      InputType.NUMBER_PASSWORD : InputType.Password;
    return options.digitsOnly ? InputType.Number : options.inputMode === 'tel' ? InputType.PhoneNumber : InputType.Normal;
  }
  onBackPress(): boolean {
    if (this.editing !== undefined) {
      this.finishEditor(this.editing.id, false);
      return true;
    }
    return false;
  }
  /**
   * Whether the window is as low as on a phone that lies on its side. The system moves a page up until its field is above
   * the keyboard, and what is below the field stays behind it. There the panel is at the top, and no higher than it must be.
   */
  private isLow(): boolean { return this.availableHeight < 480; }
  @Builder editorPanel(editor: ActiveEditor) {
    Stack({alignContent: this.isLow() ? Alignment.Top : Alignment.Center}) {
      Column()
        .width('100%').height('100%').backgroundColor(0x99000000)
        .hitTestBehavior(HitTestMode.Block)
      Column({space:this.isLow() ? 8 : 12}) {
        if (!this.isLow()) {
          Text(editor.options.multiline ? 'Edit text / 编辑多行文字' :
            editor.options.password === true ? 'Password / 输入密码' : 'Edit text / 编辑文字')
            .fontSize(19).fontWeight(FontWeight.Medium).fontColor(0x152332)
        }
        if (editor.options.multiline) {
          TextArea({text:this.editorText,placeholder:'Enter text',controller:this.multiLine})
            .id('egret-editor-' + editor.generation.toString() + '-' + editor.id.toString())
            .type(editor.options.digitsOnly ? TextAreaType.NUMBER :
              editor.options.inputMode === 'tel' ? TextAreaType.PHONE_NUMBER : TextAreaType.NORMAL)
            .maxLength(editor.options.maxLength)
            .height(this.isLow() ? 72 : 104).width('100%').fontSize(18).defaultFocus(true).enableKeyboardOnFocus(true)
            .onAppear(() => { this.focusEditor(editor.id, editor.generation); })
            .onFocus(() => { this.reportEditor(editor.id, 'focus', '', editor.generation); })
            .onChange((value:string) => { this.editorChanged(editor.id, value, editor.generation); })
        } else {
          TextInput({text:this.editorText,placeholder:'Enter text',controller:this.singleLine})
            .id('egret-editor-' + editor.generation.toString() + '-' + editor.id.toString())
            .type(this.singleLineType(editor.options))
            // A password is neither shown nor copied, and no service is asked to fill it in or to keep it.
            .showPasswordIcon(false).enableAutoFill(editor.options.password !== true)
            .copyOption(editor.options.password === true ? CopyOptions.None : CopyOptions.LocalDevice)
            .maxLength(editor.options.maxLength).height(48).width('100%').fontSize(18)
            .defaultFocus(true).enableKeyboardOnFocus(true).enterKeyType(EnterKeyType.Done)
            .onAppear(() => { this.focusEditor(editor.id, editor.generation); })
            .onFocus(() => { this.reportEditor(editor.id, 'focus', '', editor.generation); })
            .onChange((value:string) => { this.editorChanged(editor.id, value, editor.generation); })
            .onSubmit(() => { this.finishEditor(editor.id, true, editor.generation); })
        }
        Row({space:12}) {
          Button('Cancel / 取消').layoutWeight(1)
            .onClick(() => { this.finishEditor(editor.id, false, editor.generation); })
          Button('OK / 确定').layoutWeight(1)
            .onClick(() => { this.finishEditor(editor.id, true, editor.generation); })
        }.width('100%').height(this.isLow() ? 40 : 48)
      }.width('88%').constraintSize({maxWidth:520}).margin({top:this.isLow() ? 8 : 0})
        .backgroundColor(0xf5f7fa).borderRadius(20).padding(this.isLow() ? 10 : 18)
    // Default hit testing keeps the modal buttons and text field reachable.
    // The backdrop and explicit game-touch guard prevent editing gestures reaching GLES.
    }.width('100%').height('100%').hitTestBehavior(HitTestMode.Default)
  }
  build() {
    Stack({ alignContent: Alignment.Center }) {
      Stack({ alignContent: Alignment.Center }) {
        XComponent({ id: 'egretSurface', type: XComponentType.SURFACE, controller: this.controller })
          .id('egret-surface')
          .width(this.fillsWindow ? '100%' : this.stageWidth)
          .height(this.fillsWindow ? '100%' : this.stageHeight)
          .onAreaChange(() => { this.measure(); })
          .onTouch((event: TouchEvent) => { this.touch(event); })
      }.width('100%').height('100%').padding(this.around())
      if (this.sceneOpening && this.failure === '' && this.editing === undefined) {
        Text('Loading game… / 正在加载游戏')
          .fontSize(18).fontColor(0xf2f4f6).backgroundColor(0x28384b)
          .borderRadius(12).padding({left:16,right:16,top:12,bottom:12})
          .hitTestBehavior(HitTestMode.None)
      }
      if (this.editing !== undefined) { this.editorPanel(this.editing); }
      if (this.failure !== '') {
        Text(this.failure).fontColor(Color.White).backgroundColor(Color.Black).padding(16).width('90%')
      }
    }
    .width('100%')
    .height('100%')
    .id('egret-page')
    .backgroundColor(this.place === undefined ? Color.Black : this.place.color)
    .onAreaChange((_old: Area, area: Area) => {
      const width = Number(area.width);
      const height = Number(area.height);
      if (!Number.isFinite(width) || !Number.isFinite(height)) return;
      this.availableWidth = width;
      this.availableHeight = height;
      if (!this.fillsWindow) this.updateLayout();
      else if (this.place !== undefined) this.measure();
    })
  }
}
