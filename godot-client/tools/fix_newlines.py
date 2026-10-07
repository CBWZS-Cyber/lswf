"""修复被 printf/MSYS 路径转换破坏的转发函数（\\n -> /n、\\t -> /t）。"""
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else 'scripts/main.gd'
with open(path, encoding='utf-8') as f:
    src = f.read()

# 形如 func xxx() -> void:/n/tYYY.zzz(ui, state)
pattern = re.compile(r'(func \w+\(\) -> void:)/n/t')


def fix(m):
    return m.group(1) + '\n\t'


new, n = pattern.subn(fix, src)
# 顺带把可能残留的 /n/t（换行+缩进位）修成真换行
new2 = new.replace('/n/t', '\n\t').replace('/n', '\n')

with open(path, 'w', encoding='utf-8', newline='\n') as f:
    f.write(new2)

print('修复 %d 处（含正则 %d 处）' % (n, n))
leftover = [l for l in new2.split('\n') if '/n' in l or '/t' in l]
if leftover:
    print('仍有可疑行:')
    for l in leftover[:5]:
        print('   ' + l)
else:
    print('无残留')
