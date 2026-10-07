extends SceneTree
## 探针 2：桌面平台能否为中文找到"系统字体"（allow_system_fallback 的实际依赖）。
## 若能找到 → 桌面正常显示中文靠的就是这条；Web 平台没有该系统字体能力 → 乱码。

func _init() -> void:
	print("系统字体总数 = ", OS.get_system_fonts().size())
	for t in ["乱世五方", "联机模式", "Hello"]:
		var p: PackedStringArray = OS.get_system_font_path_for_text("sans-serif", t, "", "", 400, 100, false)
		var shown: String = "（空：找不到可用字体）" if p.is_empty() else ", ".join(p)
		print("  文本「%s」 -> 系统字体 = %s" % [t, shown])
	quit()
