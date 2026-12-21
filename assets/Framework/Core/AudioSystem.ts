import { AudioClip, AudioSource, Node, isValid, clamp01 } from 'cc';
import { ResManager } from './ResManager';
import type { ResourceHandle } from '../Kernel/ResourceCache';
import { LifecycleScope } from '../Kernel/LifecycleScope';
import { rollbackCleanups, runCleanups } from '../Kernel/Contracts';
type Voice = { node: Node; source: AudioSource; clip: ResourceHandle<AudioClip>; channel: string; loop: boolean };
type PooledVoice = { node: Node; source: AudioSource };
/** Bounded voices; releases on AudioSource.ENDED, independent of game time scaling. */
export class AudioSystem {
    private static instance = new AudioSystem();
    static get Instance(): AudioSystem { return this.instance; }
    private root?: Node;
    private scope = new LifecycleScope();
    private music?: Voice;
    private voices = new Set<Voice>();
    private voicePool: PooledVoice[] = [];
    private readonly maxPoolSize = 6;
    private limit = 16;
    private pendingVoices = 0;
    private channelTokens = new Map<string, number>();
    private musicToken = 0;
    private sfxToken = 0;
    private generation = 0;
    private enabled = true;
    private suspended = false;
    private volume = 1;
    private musicVolume = 1;
    init(root: Node, maxVoices = 16): void {
        if (this.root) throw new Error('Audio already initialized');
        if (!Number.isInteger(maxVoices) || maxVoices < 1) throw new Error('Invalid audio voice limit');
        if (!isValid(root)) throw new Error('Audio root is invalid');
        this.root = root; this.limit = maxVoices; this.scope = new LifecycleScope(); ++this.generation;
    }
    private requireRoot(): Node { if (!this.root || !isValid(this.root)) throw new Error('Audio not initialized'); return this.root; }
    async playBGM(path: string, bundle?: string): Promise<void> {
        const root = this.requireRoot(), token = ++this.musicToken, scope = this.scope;
        if (!this.enabled) return;
        const clip = await ResManager.Instance.acquire(path, AudioClip, { bundle, scope, timeoutMs: 15000, evictWhenUnused: true });
        if (token !== this.musicToken || !this.enabled || !scope.isActive || !isValid(root) || clip.released) { clip.release(); return; }
        try { this.stopMusicVoice(); }
        catch (error) { rollbackCleanups(error, 'Music replacement failed', [() => clip.release()]); }
        const voice = this.createVoice(root, clip, 'music', this.volume * this.musicVolume, true);
        this.music = voice;
        try { if (!this.suspended) voice.source.play(); }
        catch (error) { rollbackCleanups(error, 'Music start rollback failed', [() => this.stopMusicVoice()]); }
    }
    private stopMusicVoice(): void {
        if (!this.music) return;
        const voice = this.music; this.music = undefined;
        this.cleanupVoice(voice, false);
    }
    stopBGM(): void { ++this.musicToken; this.stopMusicVoice(); }
    async playSound(path: string, options: { bundle?: string; channel?: string; volume?: number } = {}): Promise<boolean> {
        const root = this.requireRoot(), scope = this.scope, generation = this.generation, sfxToken = this.sfxToken, requestedAt = Date.now();
        const channel = options.channel ?? 'effect', channelToken = this.channelTokens.get(channel) ?? 0;
        if (!this.enabled || this.suspended || this.voices.size + this.pendingVoices >= this.limit) return false;
        this.pendingVoices++;
        try {
        const clip = await ResManager.Instance.acquire(path, AudioClip, { bundle: options.bundle, scope, timeoutMs: 15000 });
        if (generation !== this.generation || sfxToken !== this.sfxToken || channelToken !== (this.channelTokens.get(channel) ?? 0)
            || Date.now() - requestedAt > (channel === 'voice' ? 3000 : 1500)
            || !this.enabled || this.suspended || !scope.isActive || !isValid(root) || clip.released || this.voices.size >= this.limit) { clip.release(); return false; }
        const voice = this.createVoice(root, clip, channel, clamp01((options.volume ?? 1) * this.volume), false);
        this.voices.add(voice);
        try {
            voice.node.once(AudioSource.EventType.ENDED, () => this.release(voice, true));
            if (!this.suspended) voice.source.play();
        } catch (error) { rollbackCleanups(error, 'Sound start rollback failed', [() => this.release(voice, false)]); }
        return true;
        } finally { if (generation === this.generation && sfxToken === this.sfxToken) this.pendingVoices--; }
    }
    playUISound(path: string, bundle?: string): Promise<boolean> { return this.playSound(path, { bundle, channel: 'ui' }); }
    private release(voice: Voice, recycle = false): void {
        if (!this.voices.delete(voice)) return;
        this.cleanupVoice(voice, recycle);
    }
    private acquirePooledVoice(): PooledVoice | undefined {
        while (this.voicePool.length > 0) {
            const slot = this.voicePool.pop()!;
            if (isValid(slot.node, true) && isValid(slot.source, true) && slot.source.node === slot.node) return slot;
            if (isValid(slot.node, true)) slot.node.destroy();
        }
        return undefined;
    }
    private createVoice(root: Node, clip: ResourceHandle<AudioClip>, channel: string, volume: number, loop: boolean): Voice {
        let node: Node | undefined, source: AudioSource | undefined;
        try {
            const pooled = !loop ? this.acquirePooledVoice() : undefined;
            if (pooled) {
                node = pooled.node; source = pooled.source;
            } else {
                node = new Node(loop ? 'Music' : 'Voice'); node.setParent(root);
                source = node.addComponent(AudioSource);
                source.playOnAwake = false;
            }
            source.clip = clip.value;
            source.loop = loop; source.volume = volume;
            return { node, source, clip, channel, loop };
        } catch (error) {
            rollbackCleanups(error, 'Audio construction rollback failed', [
                () => { if (source && isValid(source, true)) source.stop(); },
                () => { if (source && isValid(source, true)) source.clip = null; },
                () => { if (node && isValid(node, true)) node.destroy(); }, () => clip.release(),
            ]);
        }
    }
    private cleanupVoice(voice: Voice, recycle: boolean): void {
        const canRecycle = recycle && !voice.loop && !!this.root && isValid(this.root) && this.voicePool.length < this.maxPoolSize;
        runCleanups('Audio voice cleanup failed', [
            () => { if (isValid(voice.source, true)) voice.source.stop(); },
            () => { if (isValid(voice.source, true)) voice.source.clip = null; },
            () => {
                if (canRecycle && isValid(voice.node, true) && isValid(voice.source, true) && voice.source.node === voice.node) {
                    this.voicePool.push({ node: voice.node, source: voice.source });
                } else if (isValid(voice.node, true)) {
                    voice.node.destroy();
                }
            },
            () => voice.clip.release(),
        ]);
    }
    setSound(enabled: boolean): void {
        this.enabled = enabled;
        if (!enabled) runCleanups('Audio mute cleanup failed', [() => this.stopBGM(), () => this.stopAllSfx()]);
    }
    setVolume(volume: number): void {
        this.volume = clamp01(volume);
        if (this.music) this.music.source.volume = this.volume * this.musicVolume;
        for (const voice of this.voices) voice.source.volume = this.volume;
    }
    setMusicVolume(volume: number): void {
        this.musicVolume = clamp01(volume);
        if (this.music && isValid(this.music.source, true)) this.music.source.volume = this.volume * this.musicVolume;
    }
    /** Pauses BGM and discards short cues so stale sounds do not replay after an ad or app resume. */
    setSuspended(paused: boolean): void {
        if (this.suspended === paused) return;
        this.suspended = paused;
        if (paused) this.stopAllSfx();
        if (!paused) this.ensureWechatAudioSession();
        if (this.music) {
            if (paused) this.music.source.pause();
            else if (this.enabled) this.music.source.play();
        }
    }
    /** iOS 微信小游戏在广告/来电中断结束后恢复音频会话与 BGM。 */
    resumeAfterInterruption(): void {
        this.ensureWechatAudioSession();
        if (!this.suspended && this.enabled && this.music && isValid(this.music.source, true) && !this.music.source.playing) {
            this.music.source.play();
        }
    }
    private ensureWechatAudioSession(): void {
        const wx = (globalThis as { wx?: { setInnerAudioOption?: (o: { obeyMuteSwitch: boolean; mixWithOther: boolean }) => void } }).wx;
        if (typeof wx?.setInnerAudioOption === 'function') {
            try { wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: true }); } catch {}
        }
    }
    stopChannel(channel: string): void {
        this.channelTokens.set(channel, (this.channelTokens.get(channel) ?? 0) + 1);
        runCleanups('Audio channel cleanup failed', Array.from(this.voices).filter(voice => voice.channel === channel).map(voice => () => this.release(voice, false)));
    }
    stopAllSfx(): void {
        ++this.sfxToken;
        this.pendingVoices = 0;
        runCleanups('Sound collection cleanup failed', Array.from(this.voices).map(voice => () => this.release(voice, false)));
    }
    dispose(): void {
        const music = this.music, voices = Array.from(this.voices), pooled = this.voicePool.splice(0), scope = this.scope;
        this.music = undefined; this.voices.clear(); this.root = undefined;
        this.channelTokens.clear();
        ++this.musicToken; ++this.generation; this.pendingVoices = 0; this.suspended = false;
        runCleanups('Audio system cleanup failed', [
            () => { if (music) this.cleanupVoice(music, false); },
            ...voices.map(voice => () => this.cleanupVoice(voice, false)),
            ...pooled.map(slot => () => { if (isValid(slot.node, true)) slot.node.destroy(); }),
            () => scope.dispose(),
        ]);
    }
}
