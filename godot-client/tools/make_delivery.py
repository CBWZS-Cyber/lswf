# 打包《乱世五方》交付给同学的压缩包
# 排除：Godot 缓存(.godot)、逐项二分的临时引擎副本(_bisect/_sensitivity)、
#       Python 缓存(__pycache__)、我的临时诊断脚本(_diag*)
import os
import shutil
import zipfile

SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # lswf/
ROOT = os.path.abspath(os.path.join(SRC, '..'))
STAGE = os.path.join(ROOT, '_dist', '乱世五方')
OUT_ZIP = os.path.join(ROOT, '乱世五方-交付包.zip')

# _build / _artifacts：Godot 导出产物与截图等派生物，体积大且可由源码重建，不进交付包
EXCLUDE_DIRS = {'_bisect', '_sensitivity', '.godot', '__pycache__', '.git', '_build', '_artifacts', '_dist'}
EXCLUDE_FILES = {'_diag.gd', '_diag.tscn'}
# 绝不进包的文件：含明文密钥。llm.json.example（无密钥模板）取而代之。
EXCLUDE_FILES.add('llm.json')


def copy_tree(src: str, dst: str) -> int:
    """复制目录，跳过排除项；返回复制文件数"""
    n = 0
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
        rel = os.path.relpath(root, src)
        target = dst if rel == '.' else os.path.join(dst, rel)
        os.makedirs(target, exist_ok=True)
        for f in files:
            if f in EXCLUDE_FILES:
                continue
            shutil.copy2(os.path.join(root, f), os.path.join(target, f))
            n += 1
    return n


if os.path.isdir(os.path.dirname(STAGE)):
    shutil.rmtree(os.path.dirname(STAGE))
os.makedirs(STAGE, exist_ok=True)

plan = [
    # (源, 目标相对路径)
    ('engine.js', '源码/engine.js'),
    ('server.js', '源码/server.js'),
    ('llm.js', '源码/llm.js'),                       # 服务端 require('./llm') 的依赖，缺它服务端起不来
    ('llm.json.example', '源码/llm.json.example'),   # 无密钥模板（llm.json 本身含密钥，绝不入包）
    ('sim.js', '源码/sim.js'),
    ('smoke.js', '源码/smoke.js'),
    ('test_client.js', '源码/test_client.js'),
    ('package.json', '源码/package.json'),
    ('package-lock.json', '源码/package-lock.json'),
    ('public', '源码/public'),
    ('node_modules', '源码/node_modules'),
    ('_review/pristine', '源码-原始未修改'),
    ('_review/fixes.patch', '修复补丁/fixes.patch'),
    ('_review/README.md', 'README.md'),
    ('_review/CHANGELOG.md', 'CHANGELOG.md'),
    ('_review/修复报告.md', '文档/1-修复报告.md'),
    ('_review/乱世五方-评审报告.md', '文档/2-代码与设计评审.md'),
    ('_review/乱世五方-机制评审.md', '文档/3-机制评审.md'),
    ('_review/regress.js', '可复现工具/regress.js'),
    ('_review/snapshot_check.js', '可复现工具/snapshot_check.js'),
    ('_review/bisect_fix.js', '可复现工具/bisect_fix.js'),
    ('_review/sensitivity.js', '可复现工具/sensitivity.js'),
    ('_review/probe.js', '可复现工具/probe.js'),
    ('_review/mech.js', '可复现工具/mech.js'),
    ('_review/engine_probe.js', '可复现工具/engine_probe.js'),
    ('godot-client', 'godot-client'),
]

total = 0
for src, dst in plan:
    sp = os.path.join(SRC, src)
    dp = os.path.join(STAGE, dst)
    # 硬保护：含密钥的文件即使被误写进 plan，也一律拒绝入包
    if os.path.basename(src.rstrip('/')) in EXCLUDE_FILES:
        print('  [拒绝] 禁止入包: ' + src)
        continue
    if not os.path.exists(sp):
        print('  [跳过] 不存在: ' + src)
        continue
    if os.path.isdir(sp):
        os.makedirs(os.path.dirname(dp), exist_ok=True)
        total += copy_tree(sp, dp)
    else:
        os.makedirs(os.path.dirname(dp), exist_ok=True)
        shutil.copy2(sp, dp)
        total += 1
    print('  [打包] ' + src + ' -> ' + dst)

# 压缩
with zipfile.ZipFile(OUT_ZIP, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, dirs, files in os.walk(STAGE):
        dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
        for f in files:
            full = os.path.join(root, f)
            z.write(full, os.path.join('乱世五方', os.path.relpath(full, STAGE)))

size_mb = os.path.getsize(OUT_ZIP) / 1024 / 1024
print('\n共打包 %d 个文件' % total)
print('输出: %s (%.2f MB)' % (OUT_ZIP, size_mb))
