import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTypeScript } from './typescript.mjs';

const { ts } = loadTypeScript();
const load = relative => {
    const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022 } }).outputText;
    const exports = {};
    new Function('module', 'exports', code)({ exports }, exports);
    return exports;
};
const { GameAudioPromptPolicy } = load('../assets/Game/Presentation/Audio/GameAudioPromptPolicy.ts');
const { FX_CHOREOGRAPHY, crossedComboContact } = load('../assets/Game/Presentation/UI/MahjongFxTimeline.ts');

const prompts = new GameAudioPromptPolicy();
for (let i = 0; i < 79; i++) assert.equal(prompts.advance(250), null);
assert.equal(prompts.advance(250), 'idle-visible', 'First idle prompt at 20 seconds');
for (let i = 0; i < 79; i++) assert.equal(prompts.advance(250), null);
assert.equal(prompts.advance(250), 'idle-tool', 'Second idle prompt at 40 seconds');
for (let i = 0; i < 200; i++) assert.equal(prompts.advance(250), null, 'No repeated idle voice');
prompts.onInteraction();
for (let i = 0; i < 79; i++) assert.equal(prompts.advance(250), null);
assert.equal(prompts.advance(250), 'idle-visible', 'Interaction restarts idle timer');
for (let i = 0; i < 3; i++) assert.equal(prompts.onSelection(false), null);
assert.equal(prompts.onSelection(false), 'retry', 'Four accepted picks without a meld encourage once');
assert.equal(prompts.onSelection(false), null, 'Dry streak must not spam voice');
prompts.onResolved();
for (let i = 0; i < 3; i++) assert.equal(prompts.onSelection(false), null);
assert.equal(prompts.onSelection(false), 'retry', 'A completed meld resets the dry streak');
prompts.reset();
assert.equal(prompts.advance(Number.NaN), null);
assert.equal(prompts.onSelection(true), null, 'Winning selection does not count as a miss');

for (const kind of ['chi', 'peng', 'kong', 'hu']) {
    const contact = FX_CHOREOGRAPHY[kind].contact;
    assert.equal(crossedComboContact(kind, contact - .01, .02), true, kind + ' contact');
    assert.equal(crossedComboContact(kind, contact, .02), false, kind + ' does not replay');
    assert.equal(crossedComboContact(kind, contact - .02, .01), false, kind + ' is not early');
    assert.equal(crossedComboContact(kind, contact - .01, Number.NaN), false);
}
console.log('PASS audio idle/encouragement prompts and four combo contact times');
