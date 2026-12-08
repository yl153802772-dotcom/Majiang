import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTypeScript } from './typescript.mjs';

const { ts } = loadTypeScript();

const created = [];
let releases = 0;
class FakeNode {
    constructor(name) { this.name = name; this.destroyed = false; created.push(this); }
    setParent(parent) { this.parent = parent; }
    addComponent() { return this.source = new FakeAudioSource(this); }
    once() {}
    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        if (this.source) { this.source.destroyed = true; this.source.node = null; }
    }
}
class FakeAudioSource {
    static EventType = { ENDED: 'ended' };
    constructor(node) { this.node = node; this.destroyed = false; }
    play() {}
    pause() {}
    // Cocos can detach the component during stop/scene teardown.
    stop() { this.node = null; }
}
class FakeScope {
    isActive = true;
    dispose() { this.isActive = false; }
}
const runCleanups = (message, actions) => {
    const errors = [];
    for (const action of actions) try { action(); } catch (error) { errors.push(error); }
    if (errors.length) throw new Error(message + ': ' + errors.join(', '));
};
const modules = {
    cc: { AudioClip: class {}, AudioSource: FakeAudioSource, Node: FakeNode,
        isValid: value => !!value && !value.destroyed, clamp01: value => Math.min(1, Math.max(0, value)) },
    './ResManager': { ResManager: { Instance: { acquire: async () => ({
        value: {}, released: false, release() { this.released = true; releases++; },
    }) } } },
    '../Kernel/LifecycleScope': { LifecycleScope: FakeScope },
    '../Kernel/Contracts': { runCleanups,
        rollbackCleanups: (error, message, actions) => { runCleanups(message, actions); throw error; } },
};
const source = readFileSync(new URL('../assets/Framework/Core/AudioSystem.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
new Function('require', 'module', 'exports', compiled)(name => {
    assert.ok(name in modules, 'Unexpected audio dependency: ' + name);
    return modules[name];
}, { exports }, exports);
const { AudioSystem } = exports;

const audio = new AudioSystem();
audio.init(new FakeNode('root'));
await audio.playBGM('music');
audio.setMusicVolume(.35);
assert.equal(created.at(-1).source.volume, .35, 'In-round music must be 35%');
assert.equal(await audio.playSound('click'), true);
assert.equal(created.at(-1).source.volume, 1, 'Music ducking must leave sound effects unchanged');
audio.setMusicVolume(1);
assert.equal(created.find(node => node.name === 'Music').source.volume, 1, 'Lobby music must return to full volume');
audio.dispose();
assert.equal(releases, 2, 'Both clips must be released after stop detaches source.node');
assert.equal(created.filter(node => node.name === 'Music' || node.name === 'Voice').every(node => node.destroyed), true);

const second = new AudioSystem();
second.init(new FakeNode('root-2'));
await second.playBGM('music');
created.at(-1).destroy(); // Scene already removed this node before module disposal.
second.dispose();
assert.equal(releases, 3, 'Already destroyed scene node must still release its clip');
console.log('PASS audio cleanup after stop detaches node and after scene destroys node');
