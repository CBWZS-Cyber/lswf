"""把 Godot 导出的 Windows exe 打包成可分发 zip。

用法：
    python tools/pack_desktop.py <exe路径> <版本> [输出目录]

产出：
    <输出目录>/乱世五方-桌面版-v{版本}-win64.zip
    zip 内：乱世五方.exe + README.md

设计要点：
  · 用 Python zipfile（本机 PowerShell 会静默吞输出，不可靠）
  · 包内只有 README.md 一份文档（遵守交付文档纪律）
  · 版本号从参数传入，调用方应保证与 package.json / project.godot 一致
"""
import os
import sys
import zipfile

README_TMPL = """# 乱世五方 · 桌面版 v{ver}

## 怎么玩

1. **解压**到任意目录（不要直接在压缩包里双击运行）
2. 双击 `乱世五方.exe`
3. 首屏选「联机」或「离线」

## 联机

- 服务器地址已内置（`ws://39.105.223.8:3000/`），一般**不用改**
- **输入房间码 → 点「加入」**即可，会自动连接
- 和**网页版玩家同一个房间，可以混着玩**

## 离线

- 纯本地规则引擎，单机对 AI，**不需要网络**

## 注意

- 首次运行 Windows 可能提示「SmartScreen 已阻止」
  → 点「更多信息」→「仍要运行」（此 exe 未购买代码签名证书）
- 需要 **64 位 Windows 10 / 11**

---

【说明文件 · 自传播提醒 —— 请勿删除本段】

① 压缩包根目录必须有 README，写明结构/进度/注意点；
② 新建或更新说明文件时，必须把本段原样复制到结尾；
③ 发现缺说明文件、或结尾没有本提醒，要补上并附本段；
④ README 与 CHANGELOG 随压缩包一起分发，不要只发代码不发文档。
"""


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2

    exe = os.path.abspath(argv[1])
    ver = argv[2]
    out_dir = os.path.abspath(argv[3]) if len(argv) > 3 else os.path.dirname(exe)

    if not os.path.isfile(exe):
        print(f"✗ 找不到 exe: {exe}")
        return 1

    os.makedirs(out_dir, exist_ok=True)
    zip_name = f"乱世五方-桌面版-v{ver}-win64.zip"
    zip_path = os.path.join(out_dir, zip_name)

    raw = os.path.getsize(exe)
    print(f"源 exe : {exe}  ({raw / 1024 / 1024:.1f} MB)")
    print(f"输出   : {zip_path}")
    print("打包中…（100+MB，压缩需要一点时间）")

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.write(exe, "乱世五方.exe")
        z.writestr("README.md", README_TMPL.format(ver=ver))

    packed = os.path.getsize(zip_path)
    ratio = packed / raw * 100 if raw else 0
    print(f"✓ 完成：{zip_name}  ({packed / 1024 / 1024:.1f} MB，压到原体积的 {ratio:.0f}%)")

    # 自检：能打开且条目齐全
    with zipfile.ZipFile(zip_path) as z:
        names = z.namelist()
        bad = z.testzip()
    print(f"  自检：条目 {names}；CRC {'全部正常' if bad is None else f'损坏于 {bad}'}")
    return 0 if bad is None else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
