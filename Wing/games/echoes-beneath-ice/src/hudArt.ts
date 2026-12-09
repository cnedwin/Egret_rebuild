import type { Play3DGame, Sprite } from '@egret/3d';
/** The picture slots shipped as JPEGs: opaque scenes that fill the stage, the landing's lacquer plate, and the figures' model sheets. */
const JPEG_SLOTS = new Set(['front-wash', 'lake-chart', 'score-paper', 'fallen-water', 'thawed-hall', 'hero-sheet', ...['pole', 'heron', 'winch', 'cup', 'eave', 'bell'].map(id => 'boss-' + id + '-sheet')]);
/** The file shipped in `assets/` for a picture slot, shown when the slot has no bound picture. */
export function slotFile(slot: string) {
    return 'assets/' + slot + (JPEG_SLOTS.has(slot) ? '.jpg' : '.png');
}
/** 绑定图优先，开发与离线导出用同槽文件。场景已退场就丢弃异步解码结果。 */
export function installArt(game: Play3DGame, owner: Sprite, url: string | null, slot: string, x: number, y: number, width: number, height = width, onShown?:()=>void) {
    const layer = game.sprite(undefined, owner);
    layer.touchEnabled = false;
    layer.touchChildren = false;
    const file = url || new URL('../' + slotFile(slot), import.meta.url).href;
    void (async () => {
        let texture: Awaited<ReturnType<typeof game.browser.loadTexture>> | undefined;
        try {
            texture = await game.browser.loadTexture(file);
            if (!layer.parent || owner.isDisposed || layer.isDisposed || game.scope.signal.aborted)
                return;
            const image = await game.image(file, { x, y, width, height, layer });
            if (layer.isDisposed || owner.isDisposed || !owner.parent) {
                if (!image.isDisposed)
                    game.remove(image);
            }
            else {
                image.touchEnabled = false;
                onShown?.();
            }
        }
        catch (error) {
            // 切换场景允许取消加载；仍在展示的图槽则保留原始解码错误，便于替换美术时定位。
            if (!layer.isDisposed && !game.scope.signal.aborted)
                console.warn('[Wing] ' + slot, error);
        }
        finally {
            texture?.release();
        }
    })();
    return layer;
}
