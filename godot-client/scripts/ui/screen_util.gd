## 屏幕/拉伸工具 —— **窄屏判定与拉伸策略的唯一来源**。
##
## 为什么单独成文件：开始界面（start_menu）与主界面（main）是两个独立场景，
##   而"手机竖屏要重排"这件事两边都得做，各写一份必然漂移。
##
## ⚠️ 两条铁律（实测踩出来的，见 project.godot 的 [display] 注释）：
##   1. **不能看 `get_viewport_rect()` 判窄屏** —— 开了 canvas_items 拉伸后它恒为设计基准
##      1440×900，手机上永远判不出来。必须看 `Window.size`（真实窗口像素）。
##   2. **窄屏必须把 aspect 切成 EXPAND** —— 否则 keep 会把 1440×900 整块等比缩小 + 加黑边，
##      界面**永不重排**（手机上字小到没法点）。

const NARROW_W: float = 900.0


## 是否窄屏（竖屏，或窗口宽 < 900）
static func is_narrow(win: Window) -> bool:
	var s: Vector2i = win.size
	if s.x <= 0 or s.y <= 0:
		return false
	return s.y > s.x or float(s.x) < NARROW_W


## 应用拉伸策略：桌面 keep（等比放大，**全屏时字跟着变大**）；窄屏 EXPAND（重排）。
static func apply_stretch(win: Window, narrow: bool) -> void:
	win.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_EXPAND if narrow \
		else Window.CONTENT_SCALE_ASPECT_KEEP
