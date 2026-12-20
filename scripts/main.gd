extends Node3D

const PLAYER_SCRIPT = preload("res://scripts/player.gd")

var player: CharacterBody3D

func _ready() -> void:
	_build_world()
	_build_player()
	_build_hud()

func _material(color: Color, roughness: float = 0.9) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = roughness
	return m

func _box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, name: String) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.name = name
	body.position = pos
	var mesh := MeshInstance3D.new()
	var shape_mesh := BoxMesh.new()
	shape_mesh.size = size
	mesh.mesh = shape_mesh
	mesh.material_override = _material(color)
	body.add_child(mesh)
	var collision := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	collision.shape = shape
	body.add_child(collision)
	parent.add_child(body)
	return body

func _build_world() -> void:
	var world := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.12, 0.31, 0.52)
	sky_mat.sky_horizon_color = Color(0.62, 0.78, 0.88)
	sky.sky_material = sky_mat
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world.environment = env
	add_child(world)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48, -32, 0)
	sun.light_energy = 1.15
	sun.shadow_enabled = true
	add_child(sun)

	_box(self, Vector3(0, -0.6, 0), Vector3(34, 1, 34), Color(0.24, 0.39, 0.25), "Base da montanha")
	# Plataforma rochosa e uma parede de escalada com saliências coloridas.
	_box(self, Vector3(0, 2.2, -8), Vector3(12, 5, 1.6), Color(0.42, 0.39, 0.34), "Parede de escalada")
	for i in range(7):
		var x := -4.8 + float(i % 4) * 3.1
		var y := 0.6 + float(i / 4) * 2.2
		_box(self, Vector3(x, y, -7.0), Vector3(0.55, 0.38, 0.35), Color(0.88, 0.57, 0.22), "Agarre")
	_box(self, Vector3(-8, 1.2, -13), Vector3(5, 3, 4), Color(0.36, 0.37, 0.34), "Rocha lateral")
	_box(self, Vector3(8, 2.0, -17), Vector3(6, 4, 5), Color(0.39, 0.4, 0.37), "Pico rochoso")

	# Pinheiros low-poly como decoração leve.
	for i in range(12):
		var tree := Node3D.new()
		tree.position = Vector3(-14.0 + float(i) * 2.5, 0, 5.0 + float((i * 7) % 9))
		var trunk := MeshInstance3D.new()
		var trunk_mesh := CylinderMesh.new()
		trunk_mesh.top_radius = 0.12
		trunk_mesh.bottom_radius = 0.2
		trunk_mesh.height = 1.5
		trunk.mesh = trunk_mesh
		trunk.position.y = 0.75
		trunk.material_override = _material(Color(0.28, 0.18, 0.1))
		tree.add_child(trunk)
		var crown := MeshInstance3D.new()
		var crown_mesh := CylinderMesh.new()
		crown_mesh.top_radius = 0.0
		crown_mesh.bottom_radius = 1.0
		crown_mesh.height = 2.7
		crown.mesh = crown_mesh
		crown.position.y = 2.4
		crown.material_override = _material(Color(0.12, 0.3, 0.18))
		tree.add_child(crown)
		add_child(tree)

func _build_player() -> void:
	player = CharacterBody3D.new()
	player.name = "Escalador"
	player.set_script(PLAYER_SCRIPT)
	player.position = Vector3(0, 1.2, 4)
	add_child(player)

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var panel := Control.new()
	panel.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	panel.mouse_filter = Control.MOUSE_FILTER_PASS
	layer.add_child(panel)

	var title := Label.new()
	title.text = "MONTANHA COOP  •  PROTÓTIPO 0.1"
	title.position = Vector2(24, 18)
	title.add_theme_font_size_override("font_size", 22)
	title.add_theme_color_override("font_color", Color.WHITE)
	panel.add_child(title)

	var hint := Label.new()
	hint.text = "Chegue à parede e segure AGARRAR para escalar"
	hint.position = Vector2(24, 52)
	hint.add_theme_font_size_override("font_size", 16)
	hint.add_theme_color_override("font_color", Color(0.93, 0.96, 1))
	panel.add_child(hint)

	_add_hold_button(panel, "↑", Vector2(112, -172), "move_forward")
	_add_hold_button(panel, "←", Vector2(24, -112), "move_left")
	_add_hold_button(panel, "→", Vector2(200, -112), "move_right")
	_add_hold_button(panel, "↓", Vector2(112, -52), "move_back")
	_add_hold_button(panel, "PULAR", Vector2(-250, -112), "jump", Vector2(112, 58))
	_add_hold_button(panel, "AGARRAR", Vector2(-250, -48), "grab", Vector2(112, 58))

func _add_hold_button(parent: Control, caption: String, offset: Vector2, action: String, size: Vector2 = Vector2(76, 56)) -> void:
	var b := Button.new()
	b.text = caption
	b.size = size
	b.position = Vector2(0, 0)
	b.anchor_left = 1.0 if offset.x < 0 else 0.0
	b.anchor_right = 1.0 if offset.x < 0 else 0.0
	b.anchor_top = 1.0
	b.anchor_bottom = 1.0
	b.offset_left = offset.x
	b.offset_right = offset.x + size.x
	b.offset_top = offset.y
	b.offset_bottom = offset.y + size.y
	b.add_theme_font_size_override("font_size", 18)
	b.add_theme_color_override("font_color", Color.WHITE)
	b.add_theme_stylebox_override("normal", _button_style(Color(0.08, 0.13, 0.19, 0.78)))
	b.add_theme_stylebox_override("pressed", _button_style(Color(0.18, 0.42, 0.28, 0.95)))
	b.button_down.connect(func(): Input.action_press(action))
	b.button_up.connect(func(): Input.action_release(action))
	parent.add_child(b)

func _button_style(c: Color) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = c
	s.corner_radius_top_left = 14
	s.corner_radius_top_right = 14
	s.corner_radius_bottom_left = 14
	s.corner_radius_bottom_right = 14
	s.border_width_left = 1
	s.border_width_right = 1
	s.border_width_top = 1
	s.border_width_bottom = 1
	s.border_color = Color(1, 1, 1, 0.3)
	return s
