export type GameAudioPrompt = 'idle-visible' | 'idle-tool' | 'retry';

/** Per-round prompt state. Time advances only while the board accepts input. */
export class GameAudioPromptPolicy {
    private idleMs = 0;
    private idleHints = 0;
    private drySelections = 0;
    private retryPrompted = false;

    onInteraction(): void { this.idleMs = 0; this.idleHints = 0; }

    onSelection(resolved: boolean): GameAudioPrompt | null {
        this.onInteraction();
        if (resolved) { this.onResolved(); return null; }
        this.drySelections++;
        if (this.drySelections < 4 || this.retryPrompted) return null;
        this.retryPrompted = true;
        return 'retry';
    }

    onResolved(): void {
        this.onInteraction();
        this.drySelections = 0;
        this.retryPrompted = false;
    }

    advance(elapsedMs: number): GameAudioPrompt | null {
        if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || this.idleHints >= 2) return null;
        this.idleMs += Math.min(elapsedMs, 250);
        const threshold = this.idleHints === 0 ? 20_000 : 40_000;
        if (this.idleMs < threshold) return null;
        return this.idleHints++ === 0 ? 'idle-visible' : 'idle-tool';
    }

    reset(): void {
        this.onResolved();
    }
}
