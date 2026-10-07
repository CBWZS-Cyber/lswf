# 重排《乱世五方》许愿分支的判定顺序（engine.js 与 wish.gd 共用同一套「目标顺序」）
#
# 为什么要重排：判定是「第一个命中的分支胜出」，而原先「泛资源类」（粮/金/武/声望/精神）
#   排在「动作类」（夺城/筑城）之前，且用了大量单字关键词 → 单字抢先造成系统性误判。
#   实例：「打下一座城」被「城」字带进 fort，玩家要夺城却拿到城防加成。
#
# 新顺序 = 动作/对象类优先，泛资源类靠后：
#   换算 → 盟约 → 臣服 → 威慑 → 离间 → 诅咒 → **夺城 → 筑城** → 粮 → 金 → 武 → 声望 → 精神
#   → 天象 → 兜底
#
# 用法：python tools/reorder_wish_branches.py <文件> [--dry-run]
#   支持两种语言的分支注释格式：JS `  // N) xxx` 与 GDScript `\t# N) xxx`
import re
import sys

ORDER = [0, 1, 2, 3, 4, 5, 12, 11, 6, 7, 8, 9, 10, 13, 14]


def reorder(path: str, dry: bool = False) -> None:
    src = open(path, encoding='utf-8').read()
    lines = src.split('\n')
    is_gd = path.endswith('.gd')
    pat = re.compile(r'^\t# \d+\)' if is_gd else r'^  // \d+\)')

    marks = [i for i, l in enumerate(lines) if pat.match(l)]
    if not marks:
        raise SystemExit('未找到分支注释，格式不符：' + path)
    first, last = marks[0], marks[-1]

    # 末尾：从最后一个注释块起，到函数结束（JS `^}` / GD `^static func` 之后的块尾）
    if is_gd:
        end = len(lines)
        for i in range(last, len(lines)):
            if lines[i].startswith('static func ') or lines[i].startswith('# ──'):
                end = i
                break
    else:
        end = next(i for i in range(last, len(lines)) if lines[i] == '}')

    seg = lines[first:end]
    blocks, cur = [], None
    for l in seg:
        if pat.match(l):
            if cur:
                blocks.append(cur)
            cur = [l]
        else:
            cur.append(l)
    if cur:
        blocks.append(cur)

    if len(blocks) != max(ORDER) + 1:
        raise SystemExit('分支数不符：找到 %d 块，期望 %d 块' % (len(blocks), max(ORDER) + 1))

    out = []
    for new_no, old_no in enumerate(ORDER):
        b = blocks[old_no][:]
        b[0] = pat.sub(('\t# %d)' if is_gd else '  // %d)') % new_no, b[0], count=1)
        out.extend(b)

    lines[first:end] = out
    result = '\n'.join(lines)

    if dry:
        print('（dry-run）将 %d 个分支重排为：%s' % (len(blocks), ORDER))
        return

    open(path, 'w', encoding='utf-8', newline='\n').write(result)
    print('已重排 %s：%d 个分支，新顺序 %s' % (path, len(blocks), ORDER))


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    reorder(sys.argv[1], '--dry-run' in sys.argv)
