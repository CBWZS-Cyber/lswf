# 把三份评测脚本里的语料合并成一份 JSON，供 JS 与 Godot 两侧跑同一批用例。
#   目的：不是各自对着自己的期望值跑（那叫自说自话），而是**同一输入 → 两侧输出逐条比对**。
# 用法：python tools/make_wish_corpus.py
import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SOURCES = [
    ('_review/wish_quality.js', '文言'),
    ('_review/wish_vernacular.js', '白话'),
    ('_review/wish_holdout.js', '留出'),
]

row = re.compile(r"^\s*\['([a-z]+)',\s*'([^']+)'", re.M)

corpus = []
for rel, group in SOURCES:
    txt = open(os.path.join(ROOT, rel), encoding='utf-8').read()
    body = txt[txt.index('const CASES = ['):]
    body = body[:body.index('\n];')]
    n = 0
    for m in row.finditer(body):
        corpus.append({'fac': m.group(1), 'text': m.group(2), 'group': group})
        n += 1
    print('  %-32s %s 组：%d 条' % (rel, group, n))

out = os.path.join(ROOT, 'godot-client', 'data', 'wish_corpus.json')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(corpus, f, ensure_ascii=False, indent=1)
print('\n合计 %d 条 → %s' % (len(corpus), out))
