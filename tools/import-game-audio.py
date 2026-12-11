"""Keep active clips in the Cocos bundle and preserve unused originals outside assets."""
from hashlib import sha256
from pathlib import Path
from uuid import uuid4
import json
import shutil

ROOT = Path(__file__).resolve().parents[1]
USER = Path('/Users/liang/Projects/AssetsGit/麻将音效')
V2 = ROOT / '需求设计/04_美术交付/游戏动作音效_MVP_V1/runtime'
MUSIC = ROOT / '需求设计/04_美术交付/游戏音乐_MVP_V1/runtime'
DEST = ROOT / 'assets/GameAudio'
ARCHIVE = ROOT / '需求设计/04_美术交付/游戏音频候选_未启用'
ACTIVE_IDS = {
    'home_bgm', 'game_bgm', 'arena_bgm', 'ui_click', 'tile_deal_land_01',
    'tile_collision', 'voice_chi', 'voice_peng', 'voice_gang', 'voice_hu',
    'result_win', 'result_lose', 'voice_retry', 'voice_idle_hint',
    'voice_idle_hint_alt', 'voice_time_warning', 'voice_combo_10',
    'voice_arena_defended',
}

USER_FILES = {
    'home_bgm': '大厅_bgm.mp3', 'ui_click': '按钮点击2.mp3',
    'ui_click_long': '按钮点击.mp3', 'tile_collision': '牌的碰撞音效.mp3',
    'result_win': '胜利音效.mp3', 'result_lose': '失败音效.mp3',
    'voice_chi': '短文配音｜吃～cottext=明显｜声音.mp3',
    'voice_peng': '短文配音｜碰～cottext=明显｜声音.mp3',
    'voice_gang': '短文配音｜杠～cottext=明显｜声音.mp3',
    'voice_hu': '短文配音｜胡～cottext=明显｜声音.mp3',
    'voice_retry': '短文配音｜加油再来一次～cotte｜声音.mp3',
    'voice_time_warning': '短文配音｜加油时间不多了cotte｜声音.mp3',
    'voice_time_warning_alt': '短文配音｜睡着了么时间不多了哦～c｜声音.mp3',
    'voice_combo_2': '短文配音｜很棒两连击哦～cotte｜声音.mp3',
    'voice_combo_3': '短文配音｜加油三连击啦～cotte｜声音.mp3',
    'voice_combo_5': '短文配音｜哇喔五连击难以置信～co｜声音.mp3',
    'voice_combo_7': '短文配音｜难以置信七连击｜声音.mp3',
    'voice_combo_10': '短文配音｜膜拜大神十连击｜声音.mp3',
    'voice_tool_hint': '短文配音｜试试道具吧cottext｜声音.mp3',
    'voice_idle_hint': '短文配音｜还没发现么就在眼前哦～c｜声音.mp3',
    'voice_idle_hint_alt': '短文配音｜还没找到吗试试道具cot｜声音.mp3',
    'voice_arena_defended': '短文配音｜守擂成功～cottext｜声音.mp3',
}
EXISTING = {
    **{name: V2 / f'{name}.mp3' for name in (
        'tile_deal_land_01', 'tile_pick_01', 'tile_pick_02', 'tile_pick_03', 'tile_buffer_land_01',
        'tile_buffer_land_02', 'tile_buffer_land_03', 'tile_fly', 'hu_slot_enter',
        'meld_slot_settle', 'chi_hit', 'peng_hit', 'gang_hit', 'hu_title_hit')},
    'game_bgm': MUSIC / 'bgm_game.mp3', 'arena_bgm': MUSIC / 'bgm_arena.mp3',
}

def meta(path, importer):
    if path.exists():
        return
    path.write_text(json.dumps({'ver': '1.0.0' if importer == 'audio-clip' else '1.2.0',
        'importer': importer, 'imported': False, 'uuid': str(uuid4()),
        'files': [], 'subMetas': {}, 'userData': {}}, indent=2) + '\n')

def main():
    if not USER.is_dir():
        raise FileNotFoundError(USER)
    DEST.mkdir(exist_ok=True)
    ARCHIVE.mkdir(exist_ok=True)
    bundle_meta = DEST.with_suffix('.meta')
    if not bundle_meta.exists():
        bundle_meta.write_text(json.dumps({'ver': '1.2.0', 'importer': 'directory',
            'imported': True, 'uuid': str(uuid4()), 'files': [], 'subMetas': {},
            'userData': {'isBundle': True, 'bundleConfigID': 'wechat-remote-assets',
                         'bundleName': 'game-audio', 'priority': 8}}, indent=2) + '\n')
    catalog = []
    for identifier, source in {**{key: USER / value for key, value in USER_FILES.items()}, **EXISTING}.items():
        if not source.is_file():
            raise FileNotFoundError(source)
        active = identifier in ACTIVE_IDS
        target = (DEST if active else ARCHIVE) / f'{identifier}.mp3'
        old = DEST / f'{identifier}.mp3'
        if not active and old.exists():
            if target.exists() and sha256(old.read_bytes()).digest() != sha256(target.read_bytes()).digest():
                raise ValueError(f'Archived clip differs from runtime clip: {identifier}')
            if target.exists():
                old.unlink()
            else:
                shutil.move(old, target)
            old_meta = old.with_suffix('.mp3.meta')
            if old_meta.exists():
                archived_meta = target.with_suffix('.mp3.meta')
                if archived_meta.exists():
                    old_meta.unlink()
                else:
                    shutil.move(old_meta, archived_meta)
        if not target.exists():
            shutil.copy2(source, target)
        meta(target.with_suffix('.mp3.meta'), 'audio-clip')
        catalog.append({'id': identifier, 'source': str(source),
                        'runtime': active, 'path': str(target.relative_to(ROOT)),
                        'sha256': sha256(target.read_bytes()).hexdigest(), 'bytes': target.stat().st_size})
    (ROOT / '需求设计/04_美术交付/游戏音频导入清单_20261208.json').write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
    print(f'Checked {len(catalog)} audio clips; {len(ACTIVE_IDS)} runtime clips in {DEST}')

if __name__ == '__main__':
    main()
