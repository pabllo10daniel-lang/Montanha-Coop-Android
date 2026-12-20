extends CharacterBody3D

const SPEED := 5.0
const JUMP_VELOCITY := 6.0
const CLIMB_SPEED := 3.2
const GRAVITY := 18.0

var climbing := false
var camera: Camera3D
var camera_pivot: Node3D

func _ready() -> void:
	var capsule := CapsuleMesh.new()
	capsule.radius = 0.38
	capsule.height = 1.65
	var visual := MeshInstance3D.new()
	visual.mesh = capsule
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.9, 0.48, 0.19)
	mat.roughness = 0.72
	visual.material_override = mat
	visual.position.y = 0.85
	add_child(visual)

	var collision := CollisionShape3D.new()
	var shape := CapsuleShape3D.new()
	shape.radius = 0.38
	shape.height = 1.65
	collision.shape = shape
	collision.position.y = 0.85
	add_child(collision)

	camera_pivot = Node3D.new()
	camera_pivot.position = Vector3(0, 1.25, 0)
	add_child(camera_pivot)
	camera = Camera3D.new()
	camera.position = Vector3(0, 3.0, 7.5)
	camera.rotation_degrees = Vector3(-14, 0, 0)
	camera.current = true
	camera_pivot.add_child(camera)

	for action in ["move_forward", "move_back", "move_left", "move_right", "jump", "grab"]:
		if not InputMap.has_action(action):
			InputMap.add_action(action)

func _physics_process(delta: float) -> void:
	var input_dir := Vector2(
		Input.get_action_strength("move_right") - Input.get_action_strength("move_left"),
		Input.get_action_strength("move_back") - Input.get_action_strength("move_forward")
	)
	input_dir = input_dir.normalized()
	var forward := -global_transform.basis.z
	var right := global_transform.basis.x
	var direction := (right * input_dir.x + forward * -input_dir.y).normalized()

	var space_state := get_world_3d().direct_space_state
	var query := PhysicsRayQueryParameters3D.create(global_position + Vector3.UP * 0.9, global_position + Vector3.UP * 0.9 + forward * 1.0)
	query.exclude = [get_rid()]
	var wall := space_state.intersect_ray(query)
	climbing = Input.is_action_pressed("grab") and not wall.is_empty()

	if climbing:
		velocity.y = 0
		velocity.x = direction.x * CLIMB_SPEED
		velocity.z = direction.z * CLIMB_SPEED
		if Input.is_action_pressed("move_forward"):
			velocity.y = CLIMB_SPEED
		elif Input.is_action_pressed("move_back"):
			velocity.y = -CLIMB_SPEED
	else:
		if not is_on_floor():
			velocity.y -= GRAVITY * delta
		else:
			if Input.is_action_just_pressed("jump"):
				velocity.y = JUMP_VELOCITY
		velocity.x = direction.x * SPEED
		velocity.z = direction.z * SPEED

	move_and_slide()
	if not wall.is_empty() and Input.is_action_pressed("grab"):
		var normal: Vector3 = wall.normal
		velocity.x = -normal.x * 0.4
		velocity.z = -normal.z * 0.4
