/** 本机构建的远程资源按需、失败重试及页面重复加载回归。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
const pages = await (await fetch('http://127.0.0.1:9346/json/list')).json();
const ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const pending = new Map(), requests = [], errors = [], cases = [];
ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) {
        const task = pending.get(message.id); pending.delete(message.id);
        if (message.error) task.reject(Error(JSON.stringify(message.error))); else task.resolve(message.result);
    }
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params }));
});
const get = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
};
const wait = async expression => {
    for (let count = 0; count < 220; count++) {
        if (await get(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw Error('Wait timed out: ' + expression);
};
const exists = name => `typeof cc!=='undefined'&&cc.director.getScene()?.getComponentsInChildren(cc.Button).some(b=>b.node.name===${JSON.stringify(name)}&&b.node.activeInHierarchy)`;
async function click(name) {
    const position = await get(`(()=>{const n=cc.director.getScene().getComponentsInChildren(cc.Button).find(b=>b.node.name===${JSON.stringify(name)}&&b.node.activeInHierarchy).node,p=n.worldPosition;return{x:innerWidth/2+p.x*cc.view.getScaleX(),y:innerHeight/2-p.y*cc.view.getScaleY()};})()`);
    // 诊断条覆盖底部按钮中线；点击同一按钮下半部，与现有真实鼠标回归保持一致。
    if (position.y > 730 && position.y < 760) position.y += 28;
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...position, button: 'left', clickCount: 1 });
}
try {
    await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 470, height: 836, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    errors.length = 0;
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Network.setBlockedURLs', { urls: ['*/remote/game-arena/*'] });
    await send('Page.navigate', { url: 'http://127.0.0.1:8897/?r01diag=1&arenaTest=1&reviveTest=ad-completed' });
    await wait(exists('Btn_arena'));
    assert.equal(requests.some(url => url.includes('/remote/')), false);
    cases.push('首页未提前下载擂台远程资源');
    await click('Btn_arena');
    await wait("cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.functionalPages&&!c.functionalPages.arena)");
    await wait(exists('Btn_arena'));
    cases.push('远程资源不可用时回退首页');
    await send('Network.setBlockedURLs', { urls: [] });
    await send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 2_000_000, uploadThroughput: 1_000_000 });
    await click('Btn_arena'); await wait(exists('Hit_start_button'));
    cases.push('恢复网络后重试成功（150ms延迟、2MB/s）');
    await click('Hit_ranking_entry'); await wait(exists('Hit_close'));
    await click('Hit_close'); await wait(exists('Hit_start_button'));
    cases.push('远程排行榜往返成功');
    const before = requests.filter(url => url.includes('/remote/game-arena/')).length;
    await click('Hit_ranking_entry'); await wait(exists('Hit_close'));
    await click('Hit_close'); await wait(exists('Hit_start_button'));
    assert.equal(requests.filter(url => url.includes('/remote/game-arena/')).length, before);
    cases.push('同会话重复打开页面没有重复远程请求');
    assert.deepEqual(errors, []);
} finally {
    await send('Network.setBlockedURLs', { urls: [] });
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    fs.writeFileSync('docs/reports/resource-optimization-v1/network.json', JSON.stringify({ cases, errors, requests }, null, 2));
    ws.close();
}
console.log(JSON.stringify({ cases, errors: errors.length }));
