"""把 main.gd 里已移到视图模块的函数替换成薄转发。
用法: python replace_fn.py <文件> <起始函数名> <终止函数名> <替换文本文件>"""
import sys

path, start_name, end_name, repl_path = sys.argv[1:5]
with open(path, encoding='utf-8') as f:
    lines = f.read().split('\n')
with open(repl_path, encoding='utf-8') as f:
    repl = f.read().split('\n')

s = next((i for i, l in enumerate(lines) if l.startswith('func ' + start_name + '(')), None)
e = next((i for i, l in enumerate(lines) if l.startswith('func ' + end_name + '(')), None)
if s is None or e is None or e <= s:
    print('定位失败: s=%s e=%s' % (s, e))
    sys.exit(1)

# 保留终止函数前的空行结构
lines[s:e - 1] = repl
with open(path, 'w', encoding='utf-8', newline='\n') as f:
    f.write('\n'.join(lines))
print('已替换 %s 行 -> %d 行' % (e - 1 - s, len(repl)))
