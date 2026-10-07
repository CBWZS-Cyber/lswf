// 对比度体检 v2：先验现状，再验证「建议值」是否真的达标
function lum(hex) {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.substr(i, 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const l1 = lum(a);
  const l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function line(name, fg, bg) {
  const r = ratio(fg, bg);
  const verdict = r >= 4.5 ? 'AA 合格' : r >= 3 ? '仅大字' : '不合格';
  console.log('| ' + name + ' | `' + fg + '` | ' + r.toFixed(2) + ':1 | ' + verdict + ' |');
}

console.log('## 待改的 4 项（现状 vs 建议值）');
console.log('| 用途 | 色值 | 对比度 | 判定 |');
console.log('|---|---|---|---|');
console.log('**现状**');
line('小字提示 #8d8878 on 白卡', '#8d8878', '#ffffff');
line('输入占位 #a9a396 on 浅底', '#a9a396', '#fbfaf6');
line('平民绿 #2e8b57 on 白卡', '#2e8b57', '#ffffff');
line('商盟褐 #ba7517 on 白卡', '#ba7517', '#ffffff');
console.log('**建议值**');
line('提示灰 #6f6a5c on 白卡', '#6f6a5c', '#ffffff');
line('提示灰 #6f6a5c on 纸底', '#6f6a5c', '#f3f1ea');
line('占位灰 #8a8474 on 浅底', '#8a8474', '#fbfaf6');
line('平民绿(文字) #1f6b42 on 白卡', '#1f6b42', '#ffffff');
line('平民绿(文字) #1f6b42 on 纸底', '#1f6b42', '#f3f1ea');
line('商盟褐(文字) #8a5510 on 白卡', '#8a5510', '#ffffff');
line('商盟褐(文字) #8a5510 on 纸底', '#8a5510', '#f3f1ea');

console.log('');
console.log('## 语义色（涨红跌绿，中国习惯）');
console.log('| 用途 | 色值 | 对比度 | 判定 |');
console.log('|---|---|---|---|');
line('增益/上涨 #b8342a on 白卡', '#b8342a', '#ffffff');
line('损失/下跌 #1f7a4d on 白卡', '#1f7a4d', '#ffffff');
line('警示 #8a6a12 on 白卡', '#8a6a12', '#ffffff');
line('危险/清空 #a02f22 on 白卡', '#a02f22', '#ffffff');
