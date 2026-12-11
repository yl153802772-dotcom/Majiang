/** Stable resource IDs. The matching MP3 files live in the game-audio bundle. */
export enum GameAudioCue {
    HomeBgm = 'home_bgm', GameBgm = 'game_bgm', ArenaBgm = 'arena_bgm',
    UiClick = 'ui_click', TileDeal = 'tile_deal_land_01', TileCollision = 'tile_collision',
    VoiceChi = 'voice_chi', VoicePeng = 'voice_peng',
    VoiceGang = 'voice_gang', VoiceHu = 'voice_hu',
    ResultWin = 'result_win', ResultLose = 'result_lose',
    VoiceRetry = 'voice_retry', VoiceIdleVisible = 'voice_idle_hint',
    VoiceIdleTool = 'voice_idle_hint_alt', VoiceTimeWarning = 'voice_time_warning',
    // 十连击已在擂台合成特效拍播放；守擂成功资源按负责人要求暂不触发。
    VoiceArenaDefended = 'voice_arena_defended', VoiceCombo10 = 'voice_combo_10',
}

export const GAME_AUDIO_BUNDLE = 'game-audio';
