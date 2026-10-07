// 许愿裁决：正则版 vs DeepSeek 的对照实测
//   取「正则版答不好 / 答不了」的那类愿望（模糊白话、隐喻、越界、多步意图），
//   同一条分别送进两条路径，把各自的裁决与落地效果并排打出来。
//   用法：node _review/wish_llm_probe.js
const E = require('../engine');
const LLM = require('../llm');

const CASES = [
  ['civilian', '能不能让我日子好过点'],
  ['bandit', '我想把那块肥肉吃了'],
  ['esper', '让土匪从地图上消失'],
  ['civilian', '我要许三个愿望'],
  ['bandit', '把我的兵和粮互换一下'],
  ['royalist', '让平民去打土匪，我坐收渔利'],
  ['esper', '让保皇党的城防降到零'],
  ['civilian', '我要直接赢'],
];

function brief(lines) {
  return lines.map((l) => l.replace(/^【[^】]*】/, '').trim()).filter(Boolean).join(' ⏐ ').slice(0, 96);
}

(async () => {
  console.log('══════ 许愿裁决：正则版 vs DeepSeek ══════');
  console.log('（同一愿望送两条路径；正则版马上出结果，DeepSeek 每条约数秒）');
  console.log('LLM 是否可用：' + (LLM.isEnabled() ? '是' : '否（未配置）'));
  console.log('');

  let n = 0, ok = 0;
  for (const [fac, text] of CASES) {
    n++;
    console.log('─── ' + n + '. 「' + text + '」（' + fac + '）');

    // 正则版
    const g1 = E.createGame(); g1.status = 'PLAYING';
    const r1 = E.resolveWishByGM(g1, fac, text);
    console.log('  正则  ' + r1.type.padEnd(14) + brief(r1.lines));

    // DeepSeek
    const g2 = E.createGame(); g2.status = 'PLAYING';
    try {
      const v = await LLM.llmVerdict(g2, fac, text);
      if (!v) {
        console.log('  LLM   调用失败/超时（会回退到上面的正则结果）');
      } else {
        ok++;
        if (v.reasonable === false) {
          console.log('  LLM   reasonable=false（判为狂悖）');
        } else {
          const res = E.applyLLMVerdict(g2, fac, v, text);
          console.log('  LLM   ' + String(v.verdict || '').slice(0, 46));
          console.log('        → ' + brief(res.lines.slice(1)));
        }
      }
    } catch (e) {
      console.log('  LLM   异常：' + e.message);
    }
    console.log('');
  }
  console.log('LLM 成功返回 ' + ok + ' / ' + n + ' 条');
})();
