/** 在 Creator 3.8.8 的微信首屏显示黑底与居中的云朵娃娃。 */
export function makeWechatStartupSplash(source) {
    const replace = (before, after) => {
        if (!source.includes(before)) throw new Error('Creator 首屏模板已变化，请复核启动画面补丁：' + before.slice(0, 60));
        source = source.replace(before, after);
    };
    if (!source.includes('let useCustomBg = false;') || !source.includes('let useLogo = true;')) {
        throw new Error('Creator 首屏背景或 Logo 配置已变化，请复核启动画面补丁');
    }
    replace('let useDefaultLogo = true;', 'let useDefaultLogo = false;');
    replace("let logoName = 'logo.png';", "let logoName = 'splash-mascot.png';");
    replace('let displayRatio = 1;', 'let displayRatio = 1.35;');
    replace('let bgColor = [0.01568627450980392,0.03529411764705882,0.0392156862745098,0.00392156862745098];',
        'let bgColor = [0, 0, 0, 1];');
    replace('let progressBarColor = [61 / 255, 197 / 255, 222 / 255, 1];',
        'let progressBarColor = [58 / 255, 159 / 255, 245 / 255, 1];');
    replace('let progressBackground = [100 / 255, 111 / 255, 118 / 255, 1];',
        'let progressBackground = [225 / 255, 241 / 255, 255 / 255, 0.9];');
    return source;
}
