import { AudioSystem } from '../../../Framework/Core/AudioSystem';
import { GAME_AUDIO_BUNDLE, GameAudioCue } from './GameAudioCue';

/** Game-facing audio adapter. Gameplay facts choose cues; this class owns loading and voice policy. */
export class GameAudio {
    private static readonly instance = new GameAudio();
    static get Instance(): GameAudio { return this.instance; }
    private scene?: GameAudioCue;
    private enabled = true;
    private readonly warned = new Set<GameAudioCue>();
    private lastCollisionAt = 0;

    setScene(cue: GameAudioCue.HomeBgm | GameAudioCue.GameBgm | GameAudioCue.ArenaBgm): void {
        AudioSystem.Instance.setMusicVolume(cue === GameAudioCue.HomeBgm ? 1 : .35);
        if (this.scene === cue) return;
        this.scene = cue;
        if (!this.enabled) return;
        void AudioSystem.Instance.playBGM(cue, GAME_AUDIO_BUNDLE).catch(error => this.warn(cue, error));
    }

    setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        AudioSystem.Instance.setSound(enabled);
        if (enabled && this.scene)
            void AudioSystem.Instance.playBGM(this.scene, GAME_AUDIO_BUNDLE).catch(error => this.warn(this.scene!, error));
    }

    play(cue: GameAudioCue, channel: 'effect' | 'ui' | 'voice' = 'effect', volume = 1): void {
        if (!this.enabled) return;
        if (channel === 'voice') AudioSystem.Instance.stopChannel('voice');
        void AudioSystem.Instance.playSound(cue, { bundle: GAME_AUDIO_BUNDLE, channel, volume })
            .catch(error => this.warn(cue, error));
    }

    tileContact(): void { this.play(GameAudioCue.TileDeal); }
    comboCollision(): void { this.play(GameAudioCue.TileCollision); }
    tileCollision(): void {
        const now = Date.now();
        if (now - this.lastCollisionAt < 90) return;
        this.lastCollisionAt = now;
        this.play(GameAudioCue.TileDeal, 'effect', .5);
    }
    reset(): void {
        this.scene = undefined;
        this.warned.clear();
        this.lastCollisionAt = 0;
    }
    private warn(cue: GameAudioCue, error: unknown): void {
        if (this.warned.has(cue)) return;
        this.warned.add(cue);
        console.warn('[GameAudio] audio unavailable: ' + cue, error);
    }
}
