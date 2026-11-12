# 查看将领图片尺寸（临时诊断）
import glob
import os
from PIL import Image

for p in sorted(glob.glob(r"C:/Users/Caobo/WorkBuddy/2026-09-30-14-47-52/lswf/generals/*.jpg")):
    im = Image.open(p)
    print("%-18s %-12s %-6s %.0f KB" % (os.path.basename(p), str(im.size), im.mode, os.path.getsize(p) / 1024))
