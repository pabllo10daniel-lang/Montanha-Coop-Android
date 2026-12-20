extends Control

signal value_changed(value: Vector2)

var pointer_id := -1
var value := Vector2.ZERO
var knob_position := Vector2.ZERO
var radius := 52.0

func _ready() -> void:
	custom_minimum_size = Vector2(156, 156)
	mouse_filter = Control.MOUSE_FILTER_STOP
	queue_redraw()

func _gui_input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		if event.pressed and pointer_id == -1:
			pointer_id = event.index
			_update_value(event.position)
		elif not event.pressed and event.index == pointer_id:
			pointer_id = -1
			value = Vector2.ZERO
			knob_position = size * 0.5
			value_changed.emit(value)
			queue_redraw()
	elif event is InputEventScreenDrag and event.index == pointer_id:
		_update_value(event.position)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			pointer_id = 0
			_update_value(event.position)
		else:
			pointer_id = -1
			value = Vector2.ZERO
			knob_position = size * 0.5
			value_changed.emit(value)
			queue_redraw()
	elif event is InputEventMouseMotion and pointer_id == 0 and Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
		_update_value(event.position)

func _update_value(position: Vector2) -> void:
	var center := size * 0.5
	var offset := position - center
	value = (offset / radius).limit_length(1.0)
	knob_position = center + value * radius
	value_changed.emit(value)
	queue_redraw()

func _draw() -> void:
	var center := size * 0.5
	draw_circle(center, 68.0, Color(0.02, 0.06, 0.07, 0.62))
	draw_arc(center, 68.0, 0.0, TAU, 48, Color(0.85, 0.9, 0.82, 0.48), 2.0, true)
	var knob := knob_position if knob_position != Vector2.ZERO else center
	draw_circle(knob, 27.0, Color(0.78, 0.58, 0.34, 0.92))
	draw_arc(knob, 27.0, 0.0, TAU, 32, Color(1.0, 0.94, 0.8, 0.72), 2.0, true)
