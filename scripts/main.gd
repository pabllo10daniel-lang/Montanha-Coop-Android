extends Node3D

const PLAYER_SCRIPT = preload("res://scripts/player.gd")
const JOYSTICK_SCRIPT = preload("res://scripts/virtual_joystick.gd")

var player: CharacterBody3D
var terrain_noise := FastNoiseLite.new()
var world_environment: WorldEnvironment
var fog_warning_sent := false
var victory_shown := false
var stamina_bar: ProgressBar
var objective_label: Label
var beacon_label: Label
var toast_label: Label
var start_overlay: Control
var hud_root: Control
var beacons: Array[Dictionary] = []
var lit_beacons := 0
var expedition_started := false
var elapsed := 0.0
var checkpoint := Vector3(0, 2, 12)

func _ready() -> void:
	_build_world()
	_build_player()
	_build_hud()
	player.set_physics_process(false)

func _process(delta: float) -> void:
	if not expedition_started or player == null:
		return
	elapsed += delta
	if world_environment and world_environment.environment:
		var fog_progress := clampf(elapsed / 720.0, 0.0, 1.0)
		world_environment.environment.fog_density = lerpf(0.008, 0.026, fog_progress)
		if fog_progress > 0.42 and not fog_warning_sent:
			fog_warning_sent = true
			toast_label.text = "A NÉVOA ESTÁ SUBINDO — NÃO PARE AGORA!"
			toast_label.visible = true
			get_tree().create_timer(4.0).timeout.connect(func(): toast_label.visible = false)
	if player.global_position.y < -12.0:
		player.global_position = checkpoint
		player.velocity = Vector3.ZERO
		player.stamina = maxf(35.0, player.stamina - 12.0)
		toast_label.text = "QUEDA! CHECKPOINT ALCANÇADO — RECUPERE O FÔLEGO"
		toast_label.visible = true
		get_tree().create_timer(3.0).timeout.connect(func(): toast_label.visible = false)
	stamina_bar.value = player.stamina
	beacon_label.text = "FARÓIS  %d / %d" % [lit_beacons, beacons.size()]
	for beacon in beacons:
		var beacon_flame: MeshInstance3D = beacon.flame
		beacon_flame.rotation.y += delta * (0.72 if beacon.lit else 0.34)
		if beacon.lit:
			var beacon_light: OmniLight3D = beacon.light
			beacon_light.light_energy = 2.55 + sin(elapsed * 2.4) * 0.28
		if not beacon.lit and player.global_position.distance_to(beacon.position) < 3.1 and player.is_on_floor():
			_activate_beacon(beacon)
	if not victory_shown and lit_beacons == beacons.size() and player.global_position.z < -68.0 and player.global_position.y > 38.0:
		victory_shown = true
		objective_label.text = "CUME ALCANÇADO — VOCÊS CONSEGUIRAM!"
		toast_label.text = "EXPEDIÇÃO CONCLUÍDA  •  %.1f MIN" % (elapsed / 60.0)
		toast_label.visible = true

func _material(color: Color, roughness: float = 0.9, metallic: float = 0.0) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	material.metallic = metallic
	return material

func _build_world() -> void:
	terrain_noise.seed = 82417
	terrain_noise.noise_type = FastNoiseLite.TYPE_SIMPLEX
	terrain_noise.frequency = 0.035
	terrain_noise.fractal_octaves = 4
	terrain_noise.fractal_gain = 0.48
	var world := WorldEnvironment.new()
	world_environment = world
	var environment := Environment.new()
	environment.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = Color(0.025, 0.065, 0.13)
	sky_material.sky_horizon_color = Color(0.34, 0.48, 0.53)
	sky_material.ground_bottom_color = Color(0.12, 0.17, 0.15)
	sky_material.ground_horizon_color = Color(0.39, 0.48, 0.43)
	sky.sky_material = sky_material
	environment.sky = sky
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	environment.ambient_light_energy = 0.52
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	environment.tonemap_exposure = 0.98
	environment.fog_enabled = true
	environment.fog_light_color = Color(0.43, 0.52, 0.54)
	environment.fog_density = 0.008
	world.environment = environment
	add_child(world)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48, -32, 0)
	sun.light_energy = 1.08
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 85.0
	add_child(sun)
	_build_terrain()
	_build_forest()
	_build_distant_peaks()
	_build_rock_formations()
	_build_route()
	_build_climbing_wall()
	_build_beacons()

func _mountain_height(x: float, z: float) -> float:
	var climb := clampf((-z - 2.0) / 76.0, 0.0, 1.0)
	var width := lerpf(48.0, 8.5, pow(climb, 1.08))
	var lateral := pow(maxf(0.0, 1.0 - absf(x) / width), 1.52)
	var profile := pow(climb, 0.92) * lateral
	var broad_noise := terrain_noise.get_noise_2d(x, z) * (0.9 + climb * 2.4)
	var ridge_noise := sin(x * 0.18 + z * 0.065 + terrain_noise.get_noise_2d(x * 1.7, z * 1.7)) * 1.15 * climb
	var gullies := absf(sin(x * 0.24 - z * 0.11)) * 0.8 * climb
	return maxf(0.0, profile * 49.0 + broad_noise + ridge_noise - gullies)

func _build_terrain() -> void:
	var tool := SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	var cols := 100
	var rows := 112
	for z_index in range(rows):
		for x_index in range(cols):
			var x0 := -56.0 + float(x_index) / float(cols) * 112.0
			var x1 := -56.0 + float(x_index + 1) / float(cols) * 112.0
			var z0 := 30.0 - float(z_index) / float(rows) * 116.0
			var z1 := 30.0 - float(z_index + 1) / float(rows) * 116.0
			var p00 := Vector3(x0, _mountain_height(x0, z0), z0)
			var p10 := Vector3(x1, _mountain_height(x1, z0), z0)
			var p01 := Vector3(x0, _mountain_height(x0, z1), z1)
			var p11 := Vector3(x1, _mountain_height(x1, z1), z1)
			_add_terrain_vertex(tool, p00)
			_add_terrain_vertex(tool, p10)
			_add_terrain_vertex(tool, p01)
			_add_terrain_vertex(tool, p10)
			_add_terrain_vertex(tool, p11)
			_add_terrain_vertex(tool, p01)
	tool.generate_normals()
	var mesh := tool.commit()
	var terrain := MeshInstance3D.new()
	terrain.name = "Maciço alpino — terreno contínuo"
	terrain.mesh = mesh
	terrain.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	add_child(terrain)
	var body := StaticBody3D.new()
	body.name = "Colisão do maciço"
	var collision := CollisionShape3D.new()
	var shape := ConcavePolygonShape3D.new()
	shape.set_faces(mesh.get_faces())
	collision.shape = shape
	body.add_child(collision)
	add_child(body)
	var ground := StaticBody3D.new()
	ground.position.y = -0.55
	var ground_mesh := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(180, 180)
	ground_mesh.mesh = plane
	ground_mesh.material_override = _material(Color(0.19, 0.29, 0.2))
	ground.add_child(ground_mesh)
	var ground_collision := CollisionShape3D.new()
	var ground_shape := BoxShape3D.new()
	ground_shape.size = Vector3(180, 1.0, 180)
	ground_collision.shape = ground_shape
	ground.add_child(ground_collision)
	add_child(ground)

func _add_terrain_vertex(tool: SurfaceTool, point: Vector3) -> void:
	var altitude := clampf(point.y / 49.0, 0.0, 1.0)
	var color: Color
	if altitude < 0.22:
		color = Color(0.23, 0.31, 0.22).lerp(Color(0.34, 0.39, 0.29), altitude / 0.22)
	elif altitude < 0.64:
		color = Color(0.34, 0.39, 0.29).lerp(Color(0.43, 0.42, 0.37), (altitude - 0.22) / 0.42)
	else:
		color = Color(0.43, 0.42, 0.37).lerp(Color(0.83, 0.87, 0.85), (altitude - 0.64) / 0.36)
	var variation := 0.92 + terrain_noise.get_noise_2d(point.x * 1.8, point.z * 1.8) * 0.12
	tool.set_color(color * variation)
	tool.add_vertex(point)

func _build_forest() -> void:
	# Pinheiros alpinos em camadas, com escala controlada e copas menos artificiais.
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.075
	trunk_mesh.bottom_radius = 0.13
	trunk_mesh.height = 1.15
	trunk_mesh.radial_segments = 6
	var tiers: Array[CylinderMesh] = []
	for tier in range(3):
		var crown := CylinderMesh.new()
		crown.top_radius = 0.0
		crown.bottom_radius = [0.72, 0.58, 0.42][tier]
		crown.height = [1.55, 1.42, 1.25][tier]
		crown.radial_segments = 7
		tiers.append(crown)
	var trunks_multi := MultiMesh.new()
	trunks_multi.transform_format = MultiMesh.TRANSFORM_3D
	trunks_multi.mesh = trunk_mesh
	var tier_multis: Array[MultiMesh] = []
	for crown_mesh in tiers:
		var batch := MultiMesh.new()
		batch.transform_format = MultiMesh.TRANSFORM_3D
		batch.mesh = crown_mesh
		tier_multis.append(batch)
	var tree_data: Array[Dictionary] = []
	for i in range(76):
		var x := -34.0 + float((i * 23) % 68)
		var z := 18.0 - float((i * 17) % 48)
		var ground_y := _mountain_height(x, z)
		if ground_y <= 7.0:
			tree_data.append({"x": x, "y": ground_y, "z": z, "scale": 0.62 + float(i % 6) * 0.075, "rotation": float(i) * 1.71})
	trunks_multi.instance_count = tree_data.size()
	for batch in tier_multis:
		batch.instance_count = tree_data.size()
	for i in range(tree_data.size()):
		var data: Dictionary = tree_data[i]
		var origin := Vector3(data.x, data.y, data.z)
		var scale := float(data.scale)
		var rotation := float(data.rotation)
		var basis := Basis(Vector3.UP, rotation).scaled(Vector3.ONE * scale)
		trunks_multi.set_instance_transform(i, Transform3D(basis, origin + Vector3.UP * 0.58 * scale))
		for tier in range(3):
			var tier_y := [1.18, 1.78, 2.34][tier] * scale
			var tier_basis := Basis(Vector3.UP, rotation + float(tier) * 0.31).scaled(Vector3.ONE * scale)
			tier_multis[tier].set_instance_transform(i, Transform3D(tier_basis, origin + Vector3.UP * tier_y))
	var trunks := MultiMeshInstance3D.new()
	trunks.multimesh = trunks_multi
	trunks.material_override = _material(Color(0.19, 0.13, 0.095))
	add_child(trunks)
	var foliage_colors := [Color(0.075, 0.19, 0.15), Color(0.09, 0.24, 0.18), Color(0.13, 0.29, 0.22)]
	for tier in range(3):
		var foliage := MultiMeshInstance3D.new()
		foliage.multimesh = tier_multis[tier]
		foliage.material_override = _material(foliage_colors[tier])
		add_child(foliage)

func _build_distant_peaks() -> void:
	# Silhuetas alpinas ao fundo para dar profundidade e escala ao vale.
	var peak_data := [
		Vector3(-48, 2, -103), Vector3(-31, -1, -116), Vector3(-13, 3, -124),
		Vector3(12, 0, -121), Vector3(34, 2, -113), Vector3(53, -2, -101)
	]
	for i in range(peak_data.size()):
		var p: Vector3 = peak_data[i]
		var height := 27.0 + float((i * 7) % 13)
		var radius := 13.0 + float(i % 3) * 3.0
		var peak := MeshInstance3D.new()
		var cone := CylinderMesh.new()
		cone.top_radius = 0.0
		cone.bottom_radius = radius
		cone.height = height
		cone.radial_segments = 7
		peak.mesh = cone
		peak.position = p + Vector3.UP * height * 0.5
		peak.rotation = Vector3(0.0, float(i) * 0.43, float(i % 2) * 0.035)
		peak.material_override = _material(Color(0.24, 0.31, 0.32) if i % 2 == 0 else Color(0.29, 0.34, 0.34))
		add_child(peak)
		var snow := MeshInstance3D.new()
		var cap := CylinderMesh.new()
		cap.top_radius = 0.0
		cap.bottom_radius = radius * 0.43
		cap.height = height * 0.28
		cap.radial_segments = 7
		snow.mesh = cap
		snow.position = p + Vector3.UP * (height * 0.86)
		snow.rotation = peak.rotation
		snow.material_override = _material(Color(0.72, 0.79, 0.78))
		add_child(snow)

func _build_rock_formations() -> void:
	# Rochas decorativas agrupadas por material: 34 instâncias em três lotes.
	var rock_mesh := SphereMesh.new()
	rock_mesh.radial_segments = 7
	rock_mesh.rings = 4
	var palette := [Color(0.36, 0.36, 0.33), Color(0.43, 0.42, 0.38), Color(0.52, 0.51, 0.46)]
	for group_index in range(3):
		var transforms: Array[Transform3D] = []
		for i in range(34):
			if i % 3 != group_index:
				continue
			var x := -22.0 + float((i * 19) % 44)
			var z := -8.0 - float((i * 23) % 66)
			var y := _mountain_height(x, z)
			var scale := Vector3(1.4 + float(i % 4) * 0.45, 1.0 + float(i % 3) * 0.7, 1.2 + float(i % 5) * 0.3)
			var basis := Basis.from_euler(Vector3(float(i % 3) * 0.2, float(i) * 0.8, float(i % 4) * 0.12)).scaled(scale)
			transforms.append(Transform3D(basis, Vector3(x, y + 0.55, z)))
		var multimesh := MultiMesh.new()
		multimesh.transform_format = MultiMesh.TRANSFORM_3D
		multimesh.mesh = rock_mesh
		multimesh.instance_count = transforms.size()
		for i in range(transforms.size()):
			multimesh.set_instance_transform(i, transforms[i])
		var instance := MultiMeshInstance3D.new()
		instance.multimesh = multimesh
		instance.material_override = _material(palette[group_index])
		add_child(instance)

func _add_ledge(x: float, z: float, size: Vector3, color: Color) -> void:
	var y := _mountain_height(x, z) + size.y * 0.5 + 0.22
	var body := StaticBody3D.new()
	body.position = Vector3(x, y, z)
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.material_override = _material(color)
	body.add_child(mesh)
	var collision := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	collision.shape = shape
	body.add_child(collision)
	add_child(body)

func _build_route() -> void:
	var route := [
		Vector3(-3.5, -12.0, 5.5), Vector3(3.0, -20.0, 5.0),
		Vector3(-4.0, -28.0, 4.8), Vector3(4.2, -36.0, 4.5),
		Vector3(-2.5, -45.0, 4.0), Vector3(3.6, -54.0, 3.8),
		Vector3(-1.2, -62.0, 4.2), Vector3(1.5, -70.0, 5.0)
	]
	for i in range(route.size()):
		var p: Vector3 = route[i]
		_add_ledge(p.x, p.y, Vector3(p.z, 0.7, 2.8), Color(0.43, 0.42, 0.37) if i % 2 == 0 else Color(0.52, 0.5, 0.44))
	_add_ledge(-9.0, -31.0, Vector3(4.5, 0.55, 3.0), Color(0.38, 0.4, 0.37))
	_add_ledge(9.0, -49.0, Vector3(4.2, 0.55, 3.2), Color(0.42, 0.42, 0.39))


func _build_climbing_wall() -> void:
	# Parede de escalada obrigatória: volume físico, saliências e marcas de rota.
	var wall_z := -43.0
	var base_y := _mountain_height(0.0, wall_z) - 0.8
	var wall_height := 13.5
	var wall := StaticBody3D.new()
	wall.name = "Parede de escalada — Garganta do Eco"
	wall.position = Vector3(0.0, base_y + wall_height * 0.5, wall_z)
	var rock := MeshInstance3D.new()
	var slab := BoxMesh.new()
	slab.size = Vector3(15.0, wall_height, 2.1)
	rock.mesh = slab
	rock.material_override = _material(Color(0.25, 0.29, 0.29))
	wall.add_child(rock)
	var collision := CollisionShape3D.new()
	var wall_shape := BoxShape3D.new()
	wall_shape.size = slab.size
	collision.shape = wall_shape
	wall.add_child(collision)
	add_child(wall)
	var hold_colors := [Color(0.78, 0.48, 0.25), Color(0.38, 0.61, 0.58), Color(0.66, 0.68, 0.58)]
	for i in range(18):
		var side := -1.0 if i % 2 == 0 else 1.0
		var x := side * (1.15 + float((i * 7) % 5) * 1.05)
		var y := base_y + 1.0 + float(i) * 0.66
		var hold_body := StaticBody3D.new()
		hold_body.name = "Agarra %02d" % i
		hold_body.position = Vector3(x, y, wall_z + 1.12)
		hold_body.rotation.z = float((i % 4) - 2) * 0.09
		var grip := BoxMesh.new()
		grip.size = Vector3(0.58 + float(i % 3) * 0.12, 0.22, 0.38)
		var hold := MeshInstance3D.new()
		hold.mesh = grip
		hold.material_override = _material(hold_colors[i % hold_colors.size()])
		hold_body.add_child(hold)
		var grip_collision := CollisionShape3D.new()
		var grip_shape := BoxShape3D.new()
		grip_shape.size = grip.size
		grip_collision.shape = grip_shape
		hold_body.add_child(grip_collision)
		add_child(hold_body)
	for crack_index in range(7):
		var crack := MeshInstance3D.new()
		var strip := BoxMesh.new()
		strip.size = Vector3(0.12, 3.0 + float(crack_index % 3), 0.08)
		crack.mesh = strip
		crack.position = Vector3(-6.0 + float(crack_index) * 1.8, base_y + 3.8 + float(crack_index % 2) * 1.1, wall_z + 1.09)
		crack.rotation.z = 0.12 if crack_index % 2 == 0 else -0.16
		crack.material_override = _material(Color(0.13, 0.17, 0.18))
		add_child(crack)

func _build_beacons() -> void:
	for index in range(3):
		var p := Vector3(0, _mountain_height(0, [-25.0, -49.0, -71.0][index]) + 0.28, [-25.0, -49.0, -71.0][index])
		var beacon := Node3D.new()
		beacon.position = p
		var pedestal := MeshInstance3D.new()
		var cylinder := CylinderMesh.new()
		cylinder.top_radius = 0.65
		cylinder.bottom_radius = 0.82
		cylinder.height = 0.55
		pedestal.mesh = cylinder
		pedestal.material_override = _material(Color(0.32, 0.38, 0.34))
		beacon.add_child(pedestal)
		var flame := MeshInstance3D.new()
		var crystal := PrismMesh.new()
		crystal.size = Vector3(0.48, 1.15, 0.48)
		flame.mesh = crystal
		flame.position.y = 0.85
		flame.material_override = _material(Color(0.29, 0.42, 0.39))
		beacon.add_child(flame)
		var light := OmniLight3D.new()
		light.position.y = 1.0
		light.light_color = Color(0.32, 0.72, 0.85)
		light.light_energy = 0.0
		light.omni_range = 9.0
		beacon.add_child(light)
		add_child(beacon)
		beacons.append({"node": beacon, "position": p, "flame": flame, "light": light, "lit": false})

func _activate_beacon(beacon: Dictionary) -> void:
	beacon.lit = true
	var flame: MeshInstance3D = beacon.flame
	var glow := _material(Color(0.95, 0.66, 0.28))
	glow.emission_enabled = true
	glow.emission = Color(1.0, 0.42, 0.12)
	glow.emission_energy_multiplier = 2.2
	flame.material_override = glow
	var light: OmniLight3D = beacon.light
	light.light_color = Color(1.0, 0.52, 0.22)
	light.light_energy = 2.8
	lit_beacons += 1
	checkpoint = beacon.position + Vector3.UP * 0.95
	player.stamina = minf(100.0, player.stamina + 45.0)
	objective_label.text = "FAROL %d ACESO — SIGA A TRILHA" % lit_beacons
	toast_label.text = "FAROL DE PEDRA ACESO  •  CHECKPOINT ATIVADO"
	toast_label.visible = true
	get_tree().create_timer(3.0).timeout.connect(func(): toast_label.visible = false)

func _build_player() -> void:
	player = CharacterBody3D.new()
	player.name = "Explorador"
	player.set_script(PLAYER_SCRIPT)
	player.position = Vector3(0, 2.0, 13.0)
	player.collision_layer = 1
	player.collision_mask = 1
	add_child(player)

func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hud_root = Control.new()
	hud_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_PASS
	layer.add_child(hud_root)
	var top := PanelContainer.new()
	top.position = Vector2(18, 16)
	top.custom_minimum_size = Vector2(330, 92)
	top.add_theme_stylebox_override("panel", _panel_style(Color(0.035, 0.075, 0.09, 0.78)))
	hud_root.add_child(top)
	var top_col := VBoxContainer.new()
	top_col.add_theme_constant_override("separation", 3)
	top.add_child(top_col)
	var title := Label.new()
	title.text = "ECO DO PICO  •  EXPEDIÇÃO"
	title.add_theme_font_size_override("font_size", 18)
	title.add_theme_color_override("font_color", Color(0.94, 0.82, 0.62))
	top_col.add_child(title)
	objective_label = Label.new()
	objective_label.text = "REACENDA OS FARÓIS ANTES DA NÉVOA"
	objective_label.add_theme_font_size_override("font_size", 12)
	top_col.add_child(objective_label)
	beacon_label = Label.new()
	beacon_label.text = "FARÓIS  0 / 3"
	beacon_label.add_theme_font_size_override("font_size", 12)
	beacon_label.add_theme_color_override("font_color", Color(0.56, 0.82, 0.86))
	top_col.add_child(beacon_label)
	var stamina_panel := PanelContainer.new()
	stamina_panel.position = Vector2(18, 118)
	stamina_panel.custom_minimum_size = Vector2(240, 34)
	stamina_panel.add_theme_stylebox_override("panel", _panel_style(Color(0.035, 0.075, 0.09, 0.78)))
	hud_root.add_child(stamina_panel)
	stamina_bar = ProgressBar.new()
	stamina_bar.min_value = 0
	stamina_bar.max_value = 100
	stamina_bar.value = 100
	stamina_bar.show_percentage = true
	stamina_bar.custom_minimum_size = Vector2(220, 18)
	stamina_panel.add_child(stamina_bar)
	toast_label = Label.new()
	toast_label.visible = false
	toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_label.position = Vector2(0, 145)
	toast_label.anchor_left = 0.2
	toast_label.anchor_right = 0.8
	toast_label.add_theme_font_size_override("font_size", 15)
	toast_label.add_theme_color_override("font_color", Color(1.0, 0.82, 0.58))
	hud_root.add_child(toast_label)
	var joystick = JOYSTICK_SCRIPT.new()
	joystick.anchor_left = 0.0
	joystick.anchor_right = 0.0
	joystick.anchor_top = 1.0
	joystick.anchor_bottom = 1.0
	joystick.offset_left = 22
	joystick.offset_top = -184
	joystick.offset_right = 178
	joystick.offset_bottom = -28
	joystick.custom_minimum_size = Vector2(156, 156)
	joystick.value_changed.connect(player.set_virtual_move)
	hud_root.add_child(joystick)
	_add_action_button("CORRER", "sprint", Vector2(-126, -212), Vector2(108, 48), Color(0.2, 0.35, 0.36))
	_add_action_button("AGARRAR", "grab", Vector2(-126, -154), Vector2(108, 52), Color(0.65, 0.39, 0.2))
	_add_action_button("PULAR", "jump", Vector2(-126, -92), Vector2(108, 52), Color(0.26, 0.49, 0.42))
	_add_camera_button()
	start_overlay = Control.new()
	start_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var dim := ColorRect.new()
	dim.color = Color(0.015, 0.035, 0.045, 0.74)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	start_overlay.add_child(dim)
	var card := PanelContainer.new()
	card.anchor_left = 0.5
	card.anchor_top = 0.5
	card.anchor_right = 0.5
	card.anchor_bottom = 0.5
	card.offset_left = -230
	card.offset_top = -185
	card.offset_right = 230
	card.offset_bottom = 185
	card.add_theme_stylebox_override("panel", _panel_style(Color(0.035, 0.075, 0.09, 0.96)))
	start_overlay.add_child(card)
	var content := VBoxContainer.new()
	content.add_theme_constant_override("separation", 12)
	card.add_child(content)
	var eyebrow := Label.new()
	eyebrow.text = "UMA EXPEDIÇÃO CONTRA A NÉVOA"
	eyebrow.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	eyebrow.add_theme_color_override("font_color", Color(0.9, 0.66, 0.39))
	content.add_child(eyebrow)
	var logo := Label.new()
	logo.text = "ECO DO PICO"
	logo.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	logo.add_theme_font_size_override("font_size", 36)
	logo.add_theme_color_override("font_color", Color(0.95, 0.9, 0.78))
	content.add_child(logo)
	var story := Label.new()
	story.text = "A equipe perdeu contato com a base.\nSuba a montanha, reacenda os três Faróis de Pedra\ne encontre o sinal de resgate no cume.\nNinguém fica para trás."
	story.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	story.add_theme_font_size_override("font_size", 15)
	story.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	content.add_child(story)
	var start_button := Button.new()
	start_button.text = "INICIAR EXPEDIÇÃO"
	start_button.custom_minimum_size = Vector2(0, 52)
	start_button.add_theme_font_size_override("font_size", 18)
	start_button.pressed.connect(_start_expedition)
	content.add_child(start_button)
	start_overlay.mouse_filter = Control.MOUSE_FILTER_STOP
	layer.add_child(start_overlay)

func _add_camera_button() -> void:
	var button := Button.new()
	button.text = "1ª / 3ª PESSOA"
	button.anchor_left = 1.0
	button.anchor_right = 1.0
	button.anchor_top = 0.0
	button.anchor_bottom = 0.0
	button.offset_left = -174
	button.offset_right = -18
	button.offset_top = 18
	button.offset_bottom = 62
	button.add_theme_font_size_override("font_size", 12)
	button.add_theme_stylebox_override("normal", _panel_style(Color(0.08, 0.17, 0.2, 0.88)))
	button.pressed.connect(player.toggle_camera_mode)
	hud_root.add_child(button)

func _add_action_button(caption: String, action: String, offset: Vector2, size: Vector2, color: Color) -> void:
	var button := Button.new()
	button.text = caption
	button.anchor_left = 1.0
	button.anchor_right = 1.0
	button.anchor_top = 1.0
	button.anchor_bottom = 1.0
	button.offset_left = offset.x
	button.offset_right = offset.x + size.x
	button.offset_top = offset.y
	button.offset_bottom = offset.y + size.y
	button.add_theme_font_size_override("font_size", 14)
	button.add_theme_color_override("font_color", Color(0.98, 0.94, 0.85))
	button.add_theme_stylebox_override("normal", _panel_style(Color(color.r, color.g, color.b, 0.88)))
	button.add_theme_stylebox_override("pressed", _panel_style(Color(color.r + 0.15, color.g + 0.12, color.b + 0.08, 1.0)))
	button.button_down.connect(func(): Input.action_press(action))
	button.button_up.connect(func(): Input.action_release(action))
	hud_root.add_child(button)

func _panel_style(color: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.corner_radius_top_left = 16
	style.corner_radius_top_right = 16
	style.corner_radius_bottom_left = 16
	style.corner_radius_bottom_right = 16
	style.border_width_left = 1
	style.border_width_right = 1
	style.border_width_top = 1
	style.border_width_bottom = 1
	style.border_color = Color(0.78, 0.83, 0.77, 0.24)
	style.content_margin_left = 16
	style.content_margin_right = 16
	style.content_margin_top = 12
	style.content_margin_bottom = 12
	return style

func _start_expedition() -> void:
	if expedition_started:
		return
	expedition_started = true
	start_overlay.visible = false
	player.set_physics_process(true)
	objective_label.text = "ALCANCE O PRIMEIRO FAROL"
	toast_label.text = "A NÉVOA ESTÁ SUBINDO. SIGA A TRILHA!"
	toast_label.visible = true
	get_tree().create_timer(3.0).timeout.connect(func(): toast_label.visible = false)
