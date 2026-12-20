extends CharacterBody3D

const WALK_SPEED := 5.8
const SPRINT_SPEED := 8.0
const CLIMB_SPEED := 3.05
const JUMP_POWER := 7.0
const GRAVITY := 19.0

var stamina := 100.0
var climbing := false
var sprinting := false
var wall_normal := Vector3.FORWARD
var coyote_timer := 0.0
var jump_buffer := 0.0
var virtual_move := Vector2.ZERO
var camera_pivot: Node3D
var spring_arm: SpringArm3D
var camera: Camera3D
var first_person := false
var body_visual: Node3D
var left_arm: MeshInstance3D
var right_arm: MeshInstance3D
var left_leg: MeshInstance3D
var right_leg: MeshInstance3D
var animation_clock := 0.0
var camera_bob := 0.0
var landing_impact := 0.0

func _ready() -> void:
	floor_snap_length = 0.42
	floor_max_angle = deg_to_rad(58.0)
	for action in ["move_forward", "move_back", "move_left", "move_right", "jump", "grab", "sprint"]:
		if not InputMap.has_action(action):
			InputMap.add_action(action)
	_build_character()
	_build_camera()
	if not OS.has_feature("mobile"):
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _build_character() -> void:
	var collision := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.34
	capsule.height = 1.72
	collision.shape = capsule
	collision.position.y = 0.88
	add_child(collision)
	body_visual = Node3D.new()
	body_visual.name = "Explorador"
	add_child(body_visual)
	var jacket := _material(Color(0.12, 0.31, 0.36))
	var dark := _material(Color(0.09, 0.17, 0.2))
	var pants := _material(Color(0.18, 0.23, 0.25))
	var skin := _material(Color(0.72, 0.48, 0.34))
	var orange := _material(Color(0.88, 0.43, 0.16))
	var pack := _material(Color(0.39, 0.19, 0.13))
	_add_capsule(body_visual, Vector3(0, 0.95, 0), 0.31, 0.72, jacket)
	_add_sphere(body_visual, Vector3(0, 1.58, 0.02), 0.23, skin)
	_add_sphere(body_visual, Vector3(0, 1.72, 0.02), 0.255, orange)
	_add_box(body_visual, Vector3(0, 1.62, 0.24), Vector3(0.2, 0.055, 0.08), dark)
	var lamp := _add_sphere(body_visual, Vector3(0, 1.66, 0.285), 0.055, _glow_material(Color(1.0, 0.73, 0.31)))
	lamp.scale = Vector3(1.0, 0.8, 0.6)
	_add_box(body_visual, Vector3(0, 1.0, -0.31), Vector3(0.48, 0.58, 0.28), pack)
	_add_box(body_visual, Vector3(0, 1.31, -0.31), Vector3(0.34, 0.18, 0.3), orange)
	_add_box(body_visual, Vector3(-0.17, 1.0, -0.47), Vector3(0.1, 0.24, 0.035), dark)
	_add_box(body_visual, Vector3(0.17, 1.0, -0.47), Vector3(0.1, 0.24, 0.035), dark)
	_add_torus(body_visual, Vector3(0, 0.83, -0.48), 0.17, 0.035, orange)
	_add_torus(body_visual, Vector3(0, 0.62, 0.02), 0.29, 0.035, orange)
	for side in [-1, 1]:
		var leg := _add_capsule(body_visual, Vector3(side * 0.15, 0.32, 0), 0.12, 0.48, pants)
		if side < 0: left_leg = leg
		else: right_leg = leg
		_add_box(body_visual, Vector3(side * 0.15, 0.08, 0.08), Vector3(0.22, 0.14, 0.34), dark)
		var arm := _add_capsule(body_visual, Vector3(side * 0.37, 1.0, 0), 0.105, 0.5, jacket)
		if side < 0: left_arm = arm
		else: right_arm = arm
		_add_sphere(body_visual, Vector3(side * 0.38, 0.65, 0.02), 0.1, skin)
		_add_torus(body_visual, Vector3(side * 0.37, 1.04, 0), 0.105, 0.018, orange)

func _build_camera() -> void:
	camera_pivot = Node3D.new()
	camera_pivot.position = Vector3(0, 1.52, 0)
	add_child(camera_pivot)
	spring_arm = SpringArm3D.new()
	spring_arm.spring_length = 5.2
	spring_arm.margin = 0.28
	spring_arm.collision_mask = 1
	camera_pivot.add_child(spring_arm)
	camera = Camera3D.new()
	camera.fov = 76.0
	camera.current = true
	spring_arm.add_child(camera)

func toggle_camera_mode() -> void:
	first_person = not first_person
	spring_arm.spring_length = 0.08 if first_person else 5.2
	camera_pivot.position.y = 1.62 if first_person else 1.38
	body_visual.visible = not first_person

func _material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.82
	return material

func _glow_material(color: Color) -> StandardMaterial3D:
	var material := _material(color)
	material.emission_enabled = true
	material.emission = color
	material.emission_energy_multiplier = 1.8
	return material

func _add_capsule(parent: Node3D, pos: Vector3, radius: float, height: float, material: Material) -> MeshInstance3D:
	var mesh := CapsuleMesh.new()
	mesh.radius = radius
	mesh.height = height
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = material
	instance.position = pos
	parent.add_child(instance)
	return instance

func _add_sphere(parent: Node3D, pos: Vector3, radius: float, material: Material) -> MeshInstance3D:
	var mesh := SphereMesh.new()
	mesh.radius = radius
	mesh.height = radius * 2.0
	mesh.radial_segments = 12
	mesh.rings = 8
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = material
	instance.position = pos
	parent.add_child(instance)
	return instance

func _add_box(parent: Node3D, pos: Vector3, size: Vector3, material: Material) -> MeshInstance3D:
	var mesh := BoxMesh.new()
	mesh.size = size
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = material
	instance.position = pos
	parent.add_child(instance)
	return instance

func _add_torus(parent: Node3D, pos: Vector3, radius: float, tube: float, material: Material) -> MeshInstance3D:
	var mesh := TorusMesh.new()
	mesh.inner_radius = radius - tube
	mesh.outer_radius = radius + tube
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = material
	instance.position = pos
	instance.rotation.x = PI / 2.0
	parent.add_child(instance)
	return instance

func set_virtual_move(value: Vector2) -> void:
	virtual_move = value.limit_length(1.0)

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		_rotate_camera(event.relative)
	elif event is InputEventScreenDrag and event.position.x > get_viewport().get_visible_rect().size.x * 0.40:
		_rotate_camera(event.relative)
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_RIGHT:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _rotate_camera(delta: Vector2) -> void:
	rotate_y(-delta.x * 0.0045)
	camera_pivot.rotation.x = clampf(camera_pivot.rotation.x - delta.y * 0.0038, deg_to_rad(-58), deg_to_rad(48))

func _physics_process(delta: float) -> void:
	animation_clock += delta
	var keyboard := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var move_input := (keyboard + virtual_move).limit_length(1.0)
	var forward := -global_transform.basis.z
	var right := global_transform.basis.x
	var direction := (right * move_input.x - forward * move_input.y).normalized()
	var ray_from := global_position + Vector3.UP * 1.05
	var ray_to := ray_from + forward * 1.35
	var query := PhysicsRayQueryParameters3D.create(ray_from, ray_to)
	query.exclude = [get_rid()]
	query.collision_mask = 1
	var wall := get_world_3d().direct_space_state.intersect_ray(query)
	var wants_grab := Input.is_action_pressed("grab")
	var was_climbing := climbing
	var valid_climb_surface := not wall.is_empty() and wall.normal.y < 0.72
	climbing = wants_grab and valid_climb_surface and stamina > 0.5
	sprinting = Input.is_action_pressed("sprint") and move_input.length() > 0.15 and not climbing
	if climbing:
		wall_normal = wall.normal
		var facing_yaw := atan2(-wall_normal.x, -wall_normal.z)
		rotation.y = lerp_angle(rotation.y, facing_yaw, minf(1.0, delta * 12.0))
		var wall_right := Vector3.UP.cross(wall_normal).normalized()
		var climb_velocity := wall_right * move_input.x * CLIMB_SPEED
		climb_velocity += Vector3.UP * (-move_input.y) * CLIMB_SPEED
		velocity = climb_velocity - wall_normal * 0.35
		stamina = maxf(0.0, stamina - (15.0 if move_input.length() > 0.1 else 5.5) * delta)
		if Input.is_action_just_pressed("jump"):
			climbing = false
			velocity = wall_normal * 4.1 + Vector3.UP * (6.6 if stamina > 20.0 else 5.6)
			stamina = maxf(0.0, stamina - 8.0)
	elif was_climbing:
		velocity = wall_normal * 1.5 + Vector3.DOWN * 2.0
		if Input.is_action_just_pressed("jump"):
			velocity = wall_normal * 4.0 + Vector3.UP * 6.3
	else:
		if is_on_floor():
			coyote_timer = 0.14
		else:
			coyote_timer = maxf(0.0, coyote_timer - delta)
			velocity.y -= GRAVITY * delta
		if Input.is_action_just_pressed("jump"):
			jump_buffer = 0.16
		else:
			jump_buffer = maxf(0.0, jump_buffer - delta)
		var speed := SPRINT_SPEED if sprinting else WALK_SPEED
		var acceleration := 17.0 if is_on_floor() else 6.0
		velocity.x = move_toward(velocity.x, direction.x * speed, acceleration * delta)
		velocity.z = move_toward(velocity.z, direction.z * speed, acceleration * delta)
		if jump_buffer > 0.0 and coyote_timer > 0.0:
			velocity.y = JUMP_POWER
			jump_buffer = 0.0
			coyote_timer = 0.0
			stamina = maxf(0.0, stamina - 6.0)
	if not climbing and not is_on_floor():
		stamina = minf(100.0, stamina + 4.0 * delta)
	elif is_on_floor() and not sprinting:
		stamina = minf(100.0, stamina + 19.0 * delta)
	if sprinting:
		stamina = maxf(0.0, stamina - 10.0 * delta)
	var was_on_floor := is_on_floor()
	var fall_speed := velocity.y
	move_and_slide()
	if not was_on_floor and is_on_floor() and fall_speed < -5.0:
		landing_impact = clampf(absf(fall_speed) / 22.0, 0.0, 0.42)
	_update_animation(move_input)
	_update_camera_effects(delta, move_input)
	if global_position.y < -18.0:
		global_position = Vector3(0, 3.0, 12.0)
		velocity = Vector3.ZERO
		stamina = maxf(35.0, stamina)


func _update_camera_effects(delta: float, move_input: Vector2) -> void:
	var target_fov := 82.0 if sprinting else 76.0
	if climbing:
		target_fov = 73.0
	camera.fov = lerpf(camera.fov, target_fov, minf(1.0, delta * 4.5))
	var moving_on_ground := move_input.length() > 0.12 and is_on_floor() and not climbing
	var bob_speed := 13.0 if sprinting else 9.0
	camera_bob = lerpf(camera_bob, 0.045 if moving_on_ground else 0.0, minf(1.0, delta * 7.0))
	landing_impact = move_toward(landing_impact, 0.0, delta * 1.8)
	var base_height := 1.62 if first_person else 1.38
	camera_pivot.position.y = base_height + sin(animation_clock * bob_speed) * camera_bob - landing_impact

func _update_animation(move_input: Vector2) -> void:
	var moving := move_input.length() > 0.12
	var pace := 10.0 if sprinting else 7.0
	var swing := sin(animation_clock * pace) * (0.58 if moving else 0.06)
	if left_arm != null: left_arm.rotation.x = -swing + (-0.8 if climbing else 0.0)
	if right_arm != null: right_arm.rotation.x = swing + (-0.8 if climbing else 0.0)
	if left_leg != null: left_leg.rotation.x = swing
	if right_leg != null: right_leg.rotation.x = -swing
	body_visual.position.y = 0.04 + (absf(sin(animation_clock * pace * 2.0)) * 0.045 if moving and not climbing else 0.0)
