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
const asset = { refCount: 0, addRef() { this.refCount++; }, decRef() { this.refCount--; } };
const bundle = { load(path, type, complete) { complete(null, asset); } };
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
