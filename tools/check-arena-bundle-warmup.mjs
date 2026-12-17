import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTypeScript } from './typescript.mjs';

const { ts } = loadTypeScript();
const modules = new Map();
function load(relative, imports = {}) {
    const source = readFileSync(new URL('../assets/Framework/' + relative + '.ts', import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', code)(name => {
        if (name in imports) return imports[name];
        if (modules.has(name)) return modules.get(name);
        throw Error('Unexpected import: ' + name);
    }, module, module.exports);
    return module.exports;
}
modules.set('./Contracts', load('Kernel/Contracts'));
modules.set('../Kernel/Contracts', modules.get('./Contracts'));
modules.set('../Kernel/LifecycleScope', load('Kernel/LifecycleScope'));
modules.set('../Kernel/ResourceCache', load('Kernel/ResourceCache'));
let releases = 0;
let finishDelayedLoad;
const asset = { refCount: 0, addRef() { this.refCount++; }, decRef() { this.refCount--; } };
const bundle = {
    load(path, type, complete) {
        if (path === 'TitleUI/delayed') finishDelayedLoad = () => complete(null, asset);
        else complete(null, asset);
    },
};
modules.set('./BundleManager', { BundleManager: {
    loadBundle: async () => bundle,
    isBundleLoading: () => false,
    releaseBundle: () => { releases++; },
} });
const { ResManager } = load('Core/ResManager');
const { LifecycleScope } = modules.get('../Kernel/LifecycleScope');
const resources = ResManager.Instance;
resources.init({ maxIdle: 0 });
const scope = new LifecycleScope();
const pending = resources.acquire('Prefabs/Pages/ArenaVictoryPage', class Prefab {},
    { bundle: 'game-arena', scope });
assert.equal(resources.releaseBundle('game-arena'), false,
    'queued warmup must keep its bundle before the physical loader begins');
assert.equal(releases, 0);
const handle = await pending;
assert.equal(asset.refCount, 1);
scope.dispose();
assert.equal(handle.released, true);
assert.equal(resources.releaseBundle('game-arena'), true);
assert.equal(releases, 1);
assert.equal(asset.refCount, 0);
resources.dispose();
console.log('PASS queued ArenaVictoryPage warmup holds bundle until its scope closes');

resources.init();
class SpriteAtlas {}
const home = new LifecycleScope();
const arena = new LifecycleScope();
const titlePath = 'TitleUI/titles_ui';
const titleOptions = { bundle: 'game-arena', evictWhenUnused: true };
const [homeTitle, arenaTitle] = await Promise.all([
    resources.acquire(titlePath, SpriteAtlas, { ...titleOptions, scope: home }),
    resources.acquire(titlePath, SpriteAtlas, { ...titleOptions, scope: arena }),
]);
assert.equal(homeTitle.value, arenaTitle.value);
assert.equal(asset.refCount, 1);
home.dispose();
assert.equal(asset.refCount, 1, 'arena still owns the title');
arena.dispose();
assert.equal(asset.refCount, 0, 'last title owner releases the atlas with idle caching enabled');
assert.equal(resources.getDebugInfo().entries, 0);

const pendingHome = new LifecycleScope();
const delayedTitle = resources.acquire('TitleUI/delayed', SpriteAtlas, { ...titleOptions, scope: pendingHome });
await new Promise(resolve => setImmediate(resolve));
assert.ok(finishDelayedLoad, 'physical load must start before cancellation');
pendingHome.dispose();
await assert.rejects(delayedTitle, /Load abandoned/);
finishDelayedLoad();
await new Promise(resolve => setImmediate(resolve));
assert.equal(asset.refCount, 0, 'late atlas result is released after cancellation');
assert.equal(resources.getDebugInfo().entries, 0);
const regular = await resources.acquire('Prefabs/Pages/ArenaVictoryPage', class Prefab {}, { bundle: 'game-arena' });
regular.release();
assert.equal(asset.refCount, 1, 'other assets still use the existing idle cache');
resources.dispose();
assert.equal(asset.refCount, 0);
console.log('PASS title atlas shares active owners and evicts unused or late results');
