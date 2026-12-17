/* 中文注释：微信开放数据域只绘制好友榜；好友身份与云存储数据绝不回传主域。 */
const KEY = 'majing_friend_best_v1';
// 中文注释：与主域 NORMAL_LEADERBOARD_MAX_SECONDS / 世界榜云函数保持一致，不改变旧存储键。
const NORMAL_LEADERBOARD_MAX_SECONDS = 840;
const canvas = wx.getSharedCanvas();
const context = canvas.getContext('2d');
let visible = false;
let requestId = 0;
let recordQueue = Promise.resolve();

function score(data) {
    if (!data || !Number.isSafeInteger(data.level) || data.level < 1 ||
        !Number.isSafeInteger(data.seconds) || data.seconds < 0 || data.seconds > NORMAL_LEADERBOARD_MAX_SECONDS) return null;
    return { level: data.level, seconds: data.seconds };
}
function parse(value) {
    try { return score(JSON.parse(value)); } catch { return null; }
}
function better(a, b) {
    return !b || a.level > b.level || (a.level === b.level && a.seconds < b.seconds);
}
function call(name, options) {
    return new Promise((resolve, reject) => {
        try { wx[name]({ ...options, success: resolve, fail: reject }); }
        catch (error) { reject(error); }
    });
}
function clear() { context.clearRect(0, 0, canvas.width, canvas.height); }
function label(value, x, y, size, color, align) {
    context.fillStyle = color;
    context.font = `bold ${size}px sans-serif`;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
}
function message(value) {
    clear();
    label(value, canvas.width / 2, canvas.height / 2, 28, '#446488', 'center');
}
function textWidth(value, size) {
    context.font = `bold ${size}px sans-serif`;
    return context.measureText(value).width;
}
function fitName(value, maxWidth) {
    const characters = Array.from(value);
    while (characters.length && textWidth(characters.join(''), 25) > maxWidth) characters.pop();
    if (characters.join('') === value) return value;
    while (characters.length && textWidth(characters.join('') + '…', 25) > maxWidth) characters.pop();
    return characters.length ? characters.join('') + '…' : '';
}
function draw(rows, current) {
    clear();
    if (!rows.length) { message('暂无好友成绩'); return; }
    const width = canvas.width;
    // 表头由主域页面统一绘制；开放数据域仅负责好友行，保留上沿空隙。
    rows.slice(0, 8).forEach((row, index) => {
        const y = 132 + index * 101;
        context.fillStyle = index % 2 ? 'rgba(229,241,255,0.7)' : 'rgba(245,250,255,0.85)';
        context.fillRect(16, y - 44, width - 32, 84);
        label(String(index + 1), 36, y + 4, 30, '#316aa9');
        const result = `${row.best.level}关 · ${row.best.seconds}秒`;
        const resultLeft = width - 26 - textWidth(result, 25);
        const name = fitName(row.nickname || '微信好友', Math.max(0, resultLeft - 160));
        context.fillStyle = '#B7DFFF';
        context.beginPath();
        context.arc(100, y - 5, 27, 0, Math.PI * 2);
        context.fill();
        if (row.avatarUrl && typeof wx.createImage === 'function') {
            const avatar = wx.createImage();
            avatar.onload = () => {
                if (!visible || current !== requestId) return;
                context.save();
                context.beginPath();
                context.arc(100, y - 5, 27, 0, Math.PI * 2);
                context.clip();
                context.drawImage(avatar, 73, y - 32, 54, 54);
                context.restore();
            };
            avatar.onerror = () => { avatar.onload = null; };
            avatar.src = row.avatarUrl;
        }
        label(name, 144, y + 4, 25, '#23436d');
        label(result, width - 26, y + 4, 25, '#1c5c9b', 'right');
    });
}
async function refresh() {
    const current = ++requestId;
    if (!visible) return;
    message('正在加载好友榜…');
    try {
        const result = await call('getFriendCloudStorage', { keyList: [KEY] });
        if (!visible || current !== requestId) return;
        const rows = (result.data || []).map(friend => {
            const item = (friend.KVDataList || []).find(entry => entry.key === KEY);
            const best = item && parse(item.value);
            return best ? { nickname: String(friend.nickname || ''), avatarUrl: String(friend.avatarUrl || ''), best } : null;
        }).filter(Boolean);
        rows.sort((a, b) => b.best.level - a.best.level || a.best.seconds - b.best.seconds || a.nickname.localeCompare(b.nickname));
        draw(rows, current);
    } catch (error) {
        console.warn('[FriendLeaderboard] getFriendCloudStorage failed', error);
        if (visible && current === requestId) {
            message('好友榜暂不可用，请稍后重试');
        }
    }
}
async function record(data) {
    const candidate = score(data);
    if (!candidate) return;
    try {
        const result = await call('getUserCloudStorage', { keyList: [KEY] });
        const item = (result.KVDataList || []).find(entry => entry.key === KEY);
        if (!better(candidate, item && parse(item.value))) return;
        await call('setUserCloudStorage', { KVDataList: [{ key: KEY, value: JSON.stringify(candidate) }] });
        if (visible) await refresh();
    } catch (error) {
        console.warn('[FriendLeaderboard] setUserCloudStorage failed', error);
        if (visible) message('好友成绩保存失败，请稍后重试');
    }
}
wx.onMessage(message => {
    if (!message || message.type !== 'majing-friend-rank-v1') return;
    if (message.action === 'show') { visible = true; void refresh(); }
    else if (message.action === 'hide') { visible = false; requestId++; clear(); }
    else if (message.action === 'record') {
        recordQueue = recordQueue.then(() => record(message));
    }
});
