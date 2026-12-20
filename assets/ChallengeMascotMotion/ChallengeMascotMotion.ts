import { isValid, Rect, Size, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import { ResManager } from '../Framework/Core/ResManager';
import type { LifecycleScope } from '../Framework/Kernel/LifecycleScope';

type ChallengeOutcome = 'Won' | 'Lost';
export interface ChallengeMascotPlayback { tick(dt: number): void }
const SIZE = { width: 192, height: 248, columns: 6, framesPerPage: 30 };
const LAST_FRAME = 89;
const FPS = 30;

/** Pass a scope owned by this result page. The page forwards its existing frame updates. */
export async function bindChallengeMascot(
    sprite: Sprite,
    outcome: ChallengeOutcome,
    scope: LifecycleScope,
    displayWidth: number,
): Promise<ChallengeMascotPlayback> {
    const playback = scope.child();
    const frames: SpriteFrame[] = [];
    try {
        const variant = outcome === 'Won' ? 'success' : 'failure';
        const handles = await Promise.all([0, 1, 2].map((page) =>
            ResManager.Instance.acquire(`${variant}_${page}/texture`, Texture2D, {
                bundle: 'game-result-' + variant, scope: playback, timeoutMs: 15000, evictWhenUnused: true,
            }),
        ));
        playback.assertActive();
        if (!isValid(sprite, true)) throw new Error('Challenge mascot sprite was removed');
        const view = sprite.node.getComponent(UITransform);
        if (!view || !Number.isFinite(displayWidth) || displayWidth <= 0) {
            throw new Error('Challenge mascot requires a UITransform and a positive display width');
        }

        const originalFrame = sprite.spriteFrame;
        const originalMode = sprite.sizeMode;
        const originalSize = view.contentSize.clone();
        // Restore the authored illustration and detach generated frames before releasing their textures.
        playback.add(() => {
            if (isValid(sprite, true) && isValid(view, true)) {
                sprite.sizeMode = originalMode;
                sprite.spriteFrame = originalFrame;
                view.setContentSize(originalSize);
            }
            for (const frame of frames) if (isValid(frame, true)) frame.destroy();
        });

        for (let index = 0; index <= LAST_FRAME; index++) {
            const inPage = index % SIZE.framesPerPage;
            const frame = new SpriteFrame();
            frames.push(frame);
            frame.reset({
                texture: handles[Math.floor(index / SIZE.framesPerPage)].value,
                rect: new Rect(
                    (inPage % SIZE.columns) * SIZE.width,
                    Math.floor(inPage / SIZE.columns) * SIZE.height,
                    SIZE.width, SIZE.height,
                ),
                originalSize: new Size(SIZE.width, SIZE.height),
            });
            frame.packable = false;
        }

        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        view.setContentSize(displayWidth, displayWidth * SIZE.height / SIZE.width);
        sprite.spriteFrame = frames[0];
        let elapsed = 0;
        let visibleIndex = 0;
        let started = false;
        return {
            tick(dt: number): void {
                if (!playback.isActive || !isValid(sprite, true) || visibleIndex === LAST_FRAME) return;
                if (!Number.isFinite(dt) || dt <= 0) return;
                // The first engine update may cover time before the atlas was ready.
                if (!started) { started = true; return; }
                elapsed += dt;
                const index = Math.min(LAST_FRAME, Math.floor(elapsed * FPS));
                if (index !== visibleIndex) {
                    visibleIndex = index;
                    sprite.spriteFrame = frames[index];
                }
            },
        };
    } catch (error) {
        return playback.rollback(error);
    }
}
