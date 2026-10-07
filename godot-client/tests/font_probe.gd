extends SceneTree
## 探针：检查 Godot 内置默认字体自身是否含中文字形（CJK）。
## 用途：解释「同一份代码，桌面能正常显示中文、Web 导出却乱码」。
##   假设——Godot 4 内置默认字体（Open Sans 子集）不含 CJK，桌面靠
##   allow_system_fallback 向操作系统借字体（Windows 有微软雅黑），
##   而 Web 平台没有"系统字体"可借 → 中文只剩方块。
## 跑法： godot --headless --path <项目目录> --script res://tests/font_probe.gd

func _init() -> void:
	var f: Font = ThemeDB.fallback_font
	print("ThemeDB.fallback_font = ", f)
	print("class = ", f.get_class())
	var is_fontfile: bool = f is FontFile
	if is_fontfile:
		print("allow_system_fallback = ", (f as FontFile).allow_system_fallback)

	var probes := {
		"A (U+0041)": 0x41,
		"乱 (U+4E71)": 0x4E71,
		"五 (U+4E94)": 0x4E94,
		"方 (U+65B9)": 0x65B9,
	}

	if is_fontfile:
		(f as FontFile).allow_system_fallback = false
	print("--- 关闭系统回退：内置字体自身覆盖的字形 ---")
	for k in probes:
		print("  %s -> has_char = %s" % [k, str(f.has_char(probes[k]))])

	if is_fontfile:
		(f as FontFile).allow_system_fallback = true
	print("--- 开启系统回退：桌面环境能借到系统字体时 ---")
	for k in probes:
		print("  %s -> has_char = %s" % [k, str(f.has_char(probes[k]))])

	quit()
