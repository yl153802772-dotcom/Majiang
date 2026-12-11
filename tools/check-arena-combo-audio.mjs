import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTypeScript } from './typescript.mjs';

const { ts } = loadTypeScript();
function compile(relative, dependencies = {}) {
    const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', code)(id => {
        if (!(id in dependencies)) throw Error('Unexpected module ' + id);
        return dependencies[id];
    }, module, module.exports);
    return module.exports;
}

const cues = compile('../assets/Game/Presentation/Audio/GameAudioCue.ts');
const played = [], stopped = [];
const audioSystem = { Instance: {
    playSound: (cue, options) => { played.push([cue, options.channel]); return Promise.resolve(); },
    stopChannel: channel => stopped.push(channel),
    setSound: () => {}, setMusicVolume: () => {}, playBGM: () => Promise.resolve(),
} };
const { GameAudio } = compile('../assets/Game/Presentation/Audio/GameAudio.ts', {
    '../../../Framework/Core/AudioSystem': { AudioSystem: audioSystem },
    './GameAudioCue': cues,
});
const voice = cue => GameAudio.Instance.play(cue, 'voice');
voice(cues.GameAudioCue.VoiceCombo10);
voice(cues.GameAudioCue.VoicePeng);
assert.deepEqual(played.map(([cue]) => cue), [cues.GameAudioCue.VoiceCombo10]);
voice(cues.GameAudioCue.VoiceHu);
assert.deepEqual(played.map(([cue]) => cue), [cues.GameAudioCue.VoiceCombo10, cues.GameAudioCue.VoiceHu]);
GameAudio.Instance.reset();
voice(cues.GameAudioCue.VoiceChi);
assert.deepEqual(played.map(([cue]) => cue), [cues.GameAudioCue.VoiceCombo10, cues.GameAudioCue.VoiceHu, cues.GameAudioCue.VoiceChi]);
assert.equal(stopped.length, played.length);
GameAudio.Instance.reset();
let releaseDownload;
audioSystem.Instance.playSound = (cue, options) => {
    played.push([cue, options.channel]);
    return cue === cues.GameAudioCue.VoiceCombo10
        ? new Promise(resolve => { releaseDownload = resolve; }) : Promise.resolve(true);
};
const count = played.length;
voice(cues.GameAudioCue.VoiceCombo10);
voice(cues.GameAudioCue.VoicePeng);
assert.equal(played.length, count + 1, 'download wait must protect combo voice');
releaseDownload(true);
await Promise.resolve();
voice(cues.GameAudioCue.VoiceGang);
assert.equal(played.length, count + 1, 'actual playback must protect combo voice');
voice(cues.GameAudioCue.VoiceHu);
voice(cues.GameAudioCue.VoicePeng);
assert.equal(played.length, count + 3, 'Hu may interrupt and clear the guard');
console.log('PASS arena combo voice replaces the tenth meld, protects its clip, and resets cleanly');
