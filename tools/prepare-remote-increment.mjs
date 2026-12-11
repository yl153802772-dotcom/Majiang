/** 根据两次微信构建清单生成远程资源增量上传目录；不删除 COS 上的旧哈希对象。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [previousFile, currentFile, buildDir, outputDir] = process.argv.slice(2);
if (!previousFile || !currentFile || !buildDir || !outputDir) {
    throw new Error('用法: node tools/prepare-remote-increment.mjs <已上线清单> <新构建清单> <新构建目录> <输出目录>');
}
const previous = JSON.parse(fs.readFileSync(previousFile, 'utf8'));
const current = JSON.parse(fs.readFileSync(currentFile, 'utf8'));
if (current.localTestOnly || previous.localTestOnly || current.server !== previous.server) {
    throw new Error('增量包必须使用相同的正式资源地址，不能使用本地验证清单');
}
const oldFiles = new Map(previous.files.map(item => [item.file, item]));
const currentFiles = new Map(current.files.map(item => [item.file, item]));
const changed = current.files.filter(item => oldFiles.get(item.file)?.sha256 !== item.sha256);
const removed = previous.files.filter(item => !currentFiles.has(item.file)).map(item => item.file);
if (fs.existsSync(outputDir) && fs.readdirSync(outputDir).length > 0) {
    throw new Error('输出目录必须为空，避免把旧文件混入本次增量包');
}
for (const item of changed) {
    if (!item.file.startsWith('remote/') || item.file.includes('..')) throw new Error('非法资源路径: ' + item.file);
    const source = path.join(buildDir, item.file);
    const contents = fs.readFileSync(source);
    if (contents.length !== item.bytes || crypto.createHash('sha256').update(contents).digest('hex') !== item.sha256) {
        throw new Error('构建产物与清单不一致: ' + item.file);
    }
    const destination = path.join(outputDir, item.file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
}
const report = {
    server: current.server,
    changedFiles: changed.length,
    changedBytes: changed.reduce((sum, item) => sum + item.bytes, 0),
    removedFromNewBuild: removed,
    note: '上传 changed 文件后再用新清单替换已上线清单；旧哈希对象保留供旧包读取。',
};
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, 'increment-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
