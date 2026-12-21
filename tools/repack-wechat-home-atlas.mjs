import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { constants, deflateSync, inflateSync } from 'node:zlib';

const imageUuid = '6211926e-5ced-4b04-ac96-472a93e034fc';
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Array.from({ length: 256 }, (_, index) => {
    let crc = index;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc >>> 0;
});

function crc32(data) {
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
}

function paeth(left, up, upperLeft) {
    const estimate = left + up - upperLeft;
    const leftDistance = Math.abs(estimate - left);
    const upDistance = Math.abs(estimate - up);
    const upperLeftDistance = Math.abs(estimate - upperLeft);
    if (leftDistance <= upDistance && leftDistance <= upperLeftDistance) return left;
    return upDistance <= upperLeftDistance ? up : upperLeft;
}

function prediction(filter, left, up, upperLeft) {
    switch (filter) {
        case 1: return left;
        case 2: return up;
        case 3: return (left + up) >>> 1;
        case 4: return paeth(left, up, upperLeft);
        default: return 0;
    }
}

function unfilter(data, width, height) {
    const stride = 1 + width * 4;
    assert.equal(data.length, stride * height, '大厅图集扫描行尺寸异常');
    for (let row = 0; row < height; row++) {
        const start = row * stride;
        const filter = data[start];
        assert.ok(filter <= 4, '大厅图集的 PNG 滤镜无效');
        data[start] = 0;
        if (filter === 0) continue;
        for (let x = 1; x < stride; x++) {
            const offset = start + x;
            const left = x > 4 ? data[offset - 4] : 0;
            const up = row > 0 ? data[offset - stride] : 0;
            const upperLeft = row > 0 && x > 4 ? data[offset - stride - 4] : 0;
            data[offset] += prediction(filter, left, up, upperLeft);
        }
    }
    return data;
}

function filterRows(pixels, width, height) {
    const stride = 1 + width * 4;
    const filtered = Buffer.alloc(pixels.length);
    const candidate = Buffer.alloc(stride - 1);
    for (let row = 0; row < height; row++) {
        const start = row * stride;
        let bestScore = Infinity;
        for (let filter = 0; filter <= 4; filter++) {
            let score = 0;
            for (let x = 1; x < stride; x++) {
                const offset = start + x;
                const left = x > 4 ? pixels[offset - 4] : 0;
                const up = row > 0 ? pixels[offset - stride] : 0;
                const upperLeft = row > 0 && x > 4 ? pixels[offset - stride - 4] : 0;
                const difference = (pixels[offset] - prediction(filter, left, up, upperLeft)) & 255;
                candidate[x - 1] = difference;
                score += Math.min(difference, 256 - difference);
            }
            if (score >= bestScore) continue;
            bestScore = score;
            filtered[start] = filter;
            candidate.copy(filtered, start + 1);
        }
    }
    return filtered;
}

function repackPng(png) {
    assert.ok(png.subarray(0, 8).equals(pngSignature), '大厅图集不是 PNG');
    const chunks = [];
    for (let start = 8; start < png.length;) {
        const length = png.readUInt32BE(start);
        const end = start + length + 12;
        assert.ok(end <= png.length, '大厅图集 PNG 数据块不完整');
        chunks.push({ type: png.toString('ascii', start + 4, start + 8),
            data: png.subarray(start + 8, end - 4), bytes: png.subarray(start, end) });
        start = end;
    }
    assert.equal(chunks[0]?.type, 'IHDR');
    assert.equal(chunks.at(-1)?.type, 'IEND');
    const header = chunks[0].data;
    // 开启纹理压缩（PNG quality < 100）后，Cocos 已通过 sharp 量化为非隔行 8-bit 索引色 PNG（colorType=3），无需再做 RGBA8 无损重压。
    if (header[8] === 8 && header[9] === 3 && header[10] === 0 && header[11] === 0 && header[12] === 0) return png;
    assert.deepEqual([...header.subarray(8)], [8, 6, 0, 0, 0], '大厅图集应为非隔行 RGBA8 PNG');
    const scanlines = chunks.filter(chunk => chunk.type === 'IDAT').map(chunk => chunk.data);
    const width = header.readUInt32BE(0);
    const height = header.readUInt32BE(4);
    const pixels = unfilter(inflateSync(Buffer.concat(scanlines)), width, height);
    const encoded = deflateSync(filterRows(pixels, width, height), { level: 9, strategy: constants.Z_FILTERED });
    assert.ok(unfilter(inflateSync(encoded), width, height).equals(pixels), '重压后的 PNG 像素数据不一致');
    const idat = Buffer.alloc(encoded.length + 12);
    idat.writeUInt32BE(encoded.length);
    idat.write('IDAT', 4, 'ascii');
    encoded.copy(idat, 8);
    idat.writeUInt32BE(crc32(idat.subarray(4, -4)), idat.length - 4);
    // 保留原 PNG 的色彩、物理尺寸等原始数据块，只替换 IDAT 压缩数据。
    const firstIdat = chunks.findIndex(chunk => chunk.type === 'IDAT');
    return Buffer.concat([pngSignature, ...chunks.flatMap((chunk, index) => {
        if (index === firstIdat) return [idat];
        return chunk.type === 'IDAT' ? [] : [chunk.bytes];
    })]);
}

function versionedFile(file, contents) {
    const version = createHash('md5').update(contents).digest('hex').slice(0, 5);
    assert.match(file, /\.[0-9a-f]{5}\.[^.\\/]+$/);
    return { file, contents, version, next: file.replace(/\.[0-9a-f]{5}(\.[^.\\/]+)$/, '.' + version + '$1') };
}

function replacePath(contents, previous, next) {
    assert.equal(contents.split(previous).length, 2, '构建资源路径引用缺失或不唯一: ' + previous);
    return contents.replace(previous, next);
}

export function repackWechatHomeAtlas(destination) {
    const game = path.join(destination, 'game.js');
    const entry = fs.readFileSync(game, 'utf8');
    const applicationName = entry.match(/System\.import\('\.\/(application\.[0-9a-f]{5}\.js)'\)/)?.[1];
    assert.ok(applicationName, '微信启动脚本缺少版本化的 application.js');
    const application = path.join(destination, applicationName);
    const appText = fs.readFileSync(application, 'utf8');
    const settingsName = appText.match(/this\.settingsPath = '(src\/settings\.[0-9a-f]{5}\.json)'/)?.[1];
    assert.ok(settingsName, '微信应用脚本缺少版本化的 settings.json');
    const settingsFile = path.join(destination, settingsName);
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    const bundleDir = path.join(destination, 'subpackages/game-home');
    const bundleVersion = settings.assets.bundleVers['game-home'];
    assert.match(bundleVersion, /^[0-9a-f]{5}$/);
    const bundleFile = path.join(bundleDir, 'config.' + bundleVersion + '.json');
    const bundle = JSON.parse(fs.readFileSync(bundleFile, 'utf8'));
    const native = bundle.versions.native;
    const atlasEntry = native.findIndex((index, i) => i % 2 === 0 && bundle.paths[index]?.[0] === 'Textures/functional_atlas');
    assert.ok(atlasEntry >= 0, '大厅分包缺少图集 PNG 版本条目');
    const atlasVersion = native[atlasEntry + 1];
    assert.match(atlasVersion, /^[0-9a-f]{5}$/);
    const atlasFile = path.join(bundleDir, bundle.nativeBase, imageUuid.slice(0, 2), imageUuid + '.' + atlasVersion + '.png');
    const original = fs.readFileSync(atlasFile);
    const packed = repackPng(original);
    if (packed.length >= original.length) return { before: original.length, after: original.length };

    const atlasOutput = versionedFile(atlasFile, packed);
    native[atlasEntry + 1] = atlasOutput.version;
    const bundleOutput = versionedFile(bundleFile, JSON.stringify(bundle));
    settings.assets.bundleVers['game-home'] = bundleOutput.version;
    const settingsOutput = versionedFile(settingsFile, JSON.stringify(settings));
    const newSettingsName = 'src/' + path.basename(settingsOutput.next);
    const appOutput = versionedFile(application, replacePath(appText, settingsName, newSettingsName));
    const newEntry = replacePath(entry, applicationName, path.basename(appOutput.next));
    const outputs = [atlasOutput, bundleOutput, settingsOutput, appOutput];
    // 先确认新版本路径不冲突，再按依赖顺序写入并切换入口。
    for (const output of outputs) assert.ok(!fs.existsSync(output.next), '构建资源版本冲突: ' + output.next);
    for (const output of outputs) fs.writeFileSync(output.next, output.contents, { flag: 'wx' });
    fs.writeFileSync(game, newEntry);
    for (const output of outputs) fs.unlinkSync(output.file);
    return { before: original.length, after: packed.length, atlasVersion: atlasOutput.version, bundleVersion: bundleOutput.version };
}
