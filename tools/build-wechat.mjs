/** 微信构建入口：显式提供资源地址，隔离远程文件，禁止把本机验证包当生产包发布。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { makeWechatStartupSplash } from './wechat-startup-splash.mjs';
import { repackWechatHomeAtlas } from './repack-wechat-home-atlas.mjs';

const root = path.resolve(import.meta.dirname, '..');
const local = process.argv.includes('--local-test');
const serverIndex = process.argv.indexOf('--server');
const config = JSON.parse(fs.readFileSync(path.join(root, 'tools/wechat-build.json')));
const server = serverIndex >= 0 ? process.argv[serverIndex + 1] : process.env.MAJING_RESOURCE_SERVER || config.server;
if (!server) throw new Error('请用 --server https://资源域名/版本目录 指定 CDN；本地验证额外传 --local-test。');
const url = new URL(server);
if (url.protocol !== 'https:' && !(local && url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw new Error('资源服务器必须使用 HTTPS');
if (url.search || url.hash || url.username || url.password) throw new Error('资源基础地址不能包含凭证、查询参数或片段');
config.server = server.replace(/\/$/, '');
if (local) config.outputName = config.taskName = 'resource-wechat-validation';
const temporary = path.join(root, 'temp/resource-optimization-v1');
fs.mkdirSync(temporary, { recursive: true });
const configFile = path.join(temporary, 'effective-wechat.json');
fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
const destination = path.join(root, 'build', config.outputName);
// 干净构建避免旧版 MD5 文件累计进上传包。
if (fs.existsSync(destination)) fs.renameSync(destination, path.join(temporary, config.outputName + '-' + Date.now()));
const result = spawnSync(process.env.MAJING_CREATOR ?? '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator',
    ['--project', root, '--build', 'configPath=' + configFile], { cwd: root, stdio: 'inherit' });
// Creator 的 CLI 可能以 36 结束；仍须有实际产物并通过后面的完整性与体积检查。
if (![0,36].includes(result.status) || !fs.existsSync(path.join(destination, 'game.json'))) throw new Error('Creator 构建失败：' + result.status);
// 同步开启 iOS 高性能+模式（微信 >= 8.0.45 生效，低版本自动回退至高性能模式），降低渲染显存占用。
const gameJsonFile = path.join(destination, 'game.json');
const gameJson = JSON.parse(fs.readFileSync(gameJsonFile, 'utf8'));
gameJson.iOSHighPerformance = true;
gameJson['iOSHighPerformance+'] = true;
fs.writeFileSync(gameJsonFile, JSON.stringify(gameJson, null, 4));
const homeAtlas = repackWechatHomeAtlas(destination);
console.log(`大厅图集无损重压 ${homeAtlas.before} → ${homeAtlas.after} 字节`);
// Creator 自带首屏进度条固定在 NDC y=-0.8，刘海屏和不同长宽比下会偏移。
// 只替换这段生成代码；Creator 模板变化时直接失败，避免静默产出错位包。
const firstScreenFile = path.join(destination, 'first-screen.js');
const firstScreen = fs.readFileSync(firstScreenFile, 'utf8');
const progressGeometry = /function initProgressVertexBuffer\(\) \{[\s\S]*?\n\}\n\nfunction updateVertexBuffer\(\)/;
if (!progressGeometry.test(firstScreen)) throw new Error('Creator 首屏进度条结构已变化，请重新检查安全区适配');
const adaptiveProgress = `function initProgressVertexBuffer() {
    const info = wx.getSystemInfoSync();
    const screenWidth = info.screenWidth;
    const screenHeight = info.screenHeight;
    const safe = info.safeArea || { left: 0, right: screenWidth, top: 0, bottom: screenHeight };
    const safeWidth = Math.max(1, safe.right - safe.left);
    const safeHeight = Math.max(1, safe.bottom - safe.top);
    const centerX = (safe.left + safe.right) / screenWidth - 1;
    const centerY = -1 + 2 * (screenHeight - safe.bottom + Math.max(42, safeHeight * 0.07)) / screenHeight;
    const halfWidth = Math.min(0.5, safeWidth / screenWidth * 0.45);
    const halfHeight = 8 / screenHeight;
    const vertices = new Float32Array([
        centerX + halfWidth, centerY - halfHeight, 1,
        centerX + halfWidth, centerY + halfHeight, 1,
        centerX - halfWidth, centerY - halfHeight, 0,
        centerX - halfWidth, centerY + halfHeight, 0,
    ]);
    vertexBufferProgress = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBufferProgress);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
}

function updateVertexBuffer()`;
fs.writeFileSync(firstScreenFile, makeWechatStartupSplash(firstScreen.replace(progressGeometry, adaptiveProgress)));
fs.copyFileSync(path.join(root, 'tools/wechat-splash/mascot.png'), path.join(destination, 'splash-mascot.png'));
// 运行时打印版本和基址，默认构建目录与交付包共用同一产物。
const releaseIndex=process.argv.indexOf('--release-id');
const releaseId=releaseIndex>=0?process.argv[releaseIndex+1]:'local-build';
if(!releaseId||!/^[-.a-zA-Z0-9_]+$/.test(releaseId))throw Error('Invalid release id');
const gameFile=path.join(destination,'game.js');
const releaseInfo={id:releaseId,server:config.server.replace(/\/$/,'')+'/',resourceRoot:config.server.replace(/\/$/,'')+'/remote/'};
fs.writeFileSync(path.join(destination,'release-info.json'),JSON.stringify(releaseInfo,null,2));
fs.writeFileSync(gameFile,'globalThis.__MAJING_RELEASE__='+JSON.stringify(releaseInfo)+';console.info("[MajingRelease]",globalThis.__MAJING_RELEASE__);\n'+fs.readFileSync(gameFile,'utf8'));
const projectFile = path.join(destination, 'project.config.json');
const project = JSON.parse(fs.readFileSync(projectFile));
project.packOptions ??= {}; project.packOptions.ignore ??= [];
project.packOptions.ignore.push({ type: 'folder', value: 'remote' });
fs.writeFileSync(projectFile, JSON.stringify(project, null, 2));
const walk = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name); return entry.isDirectory() ? walk(file) : [file];
});
const files = walk(path.join(destination, 'remote')).map(file => ({ file: path.relative(destination, file).split(path.sep).join('/'),
    bytes: fs.statSync(file).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
fs.writeFileSync(path.join(temporary, 'remote-manifest.json'), JSON.stringify({ server: config.server, localTestOnly: local, files }, null, 2));
const check = spawnSync(process.execPath, ['tools/check-wechat-packages.mjs', destination], { cwd: root, stdio: 'inherit' });
if (check.status !== 0) throw new Error('分包验证未通过');
const splashCheck=spawnSync(process.execPath,['tools/check-wechat-startup-splash.mjs',destination],{cwd:root,stdio:'inherit'});
if(splashCheck.status!==0)throw new Error('微信首屏验证未通过');
console.log(local ? '本机验证构建完成；不能作为线上 CDN 验收。' : '构建验证通过；上传 remote/ 后再进行微信真机下载验收。');
