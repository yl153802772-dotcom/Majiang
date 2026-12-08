/** Stable resource IDs. The matching MP3 files live in the game-audio bundle. */
export enum GameAudioCue {
    HomeBgm = 'home_bgm', GameBgm = 'game_bgm', ArenaBgm = 'arena_bgm',
    UiClick = 'ui_click', TileDeal = 'tile_deal_land_01', TileCollision = 'tile_collision',
    TilePick1 = 'tile_pick_01', TilePick2 = 'tile_pick_02', TilePick3 = 'tile_pick_03',
    TileFly = 'tile_fly', TileLand1 = 'tile_buffer_land_01',
    TileLand2 = 'tile_buffer_land_02', TileLand3 = 'tile_buffer_land_03',
    MeldSlot = 'meld_slot_settle', HuSlot = 'hu_slot_enter',
    ChiHit = 'chi_hit', PengHit = 'peng_hit', GangHit = 'gang_hit', HuHit = 'hu_title_hit',
    VoiceChi = 'voice_chi', VoicePeng = 'voice_peng',
    VoiceGang = 'voice_gang', VoiceHu = 'voice_hu',
    ResultWin = 'result_win', ResultLose = 'result_lose',
    VoiceRetry = 'voice_retry', VoiceIdleVisible = 'voice_idle_hint',
    VoiceIdleTool = 'voice_idle_hint_alt', VoiceTimeWarning = 'voice_time_warning',
}

export const GAME_AUDIO_BUNDLE = 'game-audio';
