extends Node
## 全局对局上下文（autoload 名 Session）。
## 开始界面决定「联机 / 离线」后写在这里，主界面读取它决定用 NetClient 还是 OfflineEngine。

enum Mode { ONLINE, OFFLINE }

var mode: int = Mode.ONLINE


func is_offline() -> bool:
	return mode == Mode.OFFLINE


func set_online() -> void:
	mode = Mode.ONLINE


func set_offline() -> void:
	mode = Mode.OFFLINE


func mode_text() -> String:
	return "离线模式" if is_offline() else "联网模式"
