import * as THREE from 'three';
import { CoopNetwork, PlayerState } from './network';

type GameOptions = {
  container: HTMLElement; name: string; room: string;
  onStatus: (status: string, count: number) => void;
  onStamina: (value: number) => void;
  onHint: (message: string) => void;
  onCheckpoint: (message: string) => void;
  onToast: (message: string) => void;
  onCameraMode: (mode: 'first' | 'third') => void;
  onBeacon: (lit: number, total: number) => void;
  onVictory: (seconds: number) => void;
};

type ClimbSurface = THREE.Mesh & { userData: { climbable?: boolean; checkpoint?: boolean } };
type StoneBeacon = { position: THREE.Vector3; mesh: THREE.Mesh; light: THREE.PointLight; lit: boolean; pulse: number };

export class MountainGame {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(76, 1, 0.08, 180);
  private renderer: THREE.WebGLRenderer;
  private clock = new THREE.Clock();
  private keys = new Set<string>();
  private raycaster = new THREE.Raycaster();
  private climbables: ClimbSurface[] = [];
  private walkables: THREE.Object3D[] = [];
  private cameraObstacles: THREE.Object3D[] = [];
  private solidBounds: THREE.Box3[] = [];
  private materialCache = new Map<string, THREE.MeshStandardMaterial>();
  private floorRaycaster = new THREE.Raycaster();
  private remotes = new Map<string, { root: THREE.Group; target: THREE.Vector3; yaw: number; name: THREE.Sprite; limbs: THREE.Mesh[] }>();
  private network: CoopNetwork;
  private position = new THREE.Vector3(0, 1.7, 9);
  private velocity = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private stamina = 100;
  private sprintBlend = 0;
  private climbing = false;
  private fallen = false;
  private grounded = false;
  private checkpoint = new THREE.Vector3(0, 1.7, 9);
  private checkpointReached = false;
  private summitReached = false;
  private running = false;
  private frame = 0;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private dragging = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchGrab = false;
  private touchSprint = false;
  private jumpQueued = false;
  private disposed = false;
  private options: GameOptions;
  private lastHint = '';
  private sun = new THREE.DirectionalLight(0xffe5b5, 2.2);
  private cameraMode: 'first' | 'third' = 'first';
  private localAvatar = new THREE.Group();
  private localArms: THREE.Mesh[] = [];
  private localLegs: THREE.Mesh[] = [];
  private beacons: StoneBeacon[] = [];
  private jumpBuffer = 0;
  private coyoteTimer = 0;
  private grabCandidate = false;
  private grabGrace = 0;
  private climbNormal = new THREE.Vector3(0, 0, 1);
  private climbWallPoint = new THREE.Vector3();
  private touchGrabButton: HTMLButtonElement | null = null;
  private elapsed = 0;
  private won = false;
  private touchLookId: number | null = null;
  private audioContext: AudioContext | null = null;
  private muted = false;
  private lastStepSound = 0;
  private lookYawVelocity = 0;
  private lookPitchVelocity = 0;
  private windOscillator: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private mantle: { from: THREE.Vector3; to: THREE.Vector3; elapsed: number; duration: number } | null = null;
  private ridgeCollider: THREE.Mesh | null = null;
  private ambientParticles: THREE.Points | null = null;
  private particlePositions: Float32Array | null = null;
  private cameraShake = 0;
  private fallStartY = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private fpsVisible = false;
  private fpsWidget: HTMLButtonElement | null = null;
  private windWarningCooldown = 0;
  private lastWindSide = 1;

  constructor(options: GameOptions) {
    this.options = options;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'low-power', alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, navigator.maxTouchPoints > 0 ? 1.5 : 2));
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.options.container.appendChild(this.renderer.domElement);
    this.createTouchControls();
    this.createFpsWidget();
    this.network = new CoopNetwork({
      room: options.room, name: options.name,
      onPlayers: players => this.updateRemotes(players),
      onStatus: options.onStatus
    });
    this.buildWorld();
    this.createLocalAvatar();
    // Em telas touch, a terceira pessoa é o padrão: o jogador enxerga o corpo,
    // os apoios e a distância até a próxima plataforma sem precisar adivinhar.
    if (navigator.maxTouchPoints > 0) {
      this.cameraMode = 'third';
      this.localAvatar.visible = true;
      this.options.onCameraMode('third');
    }
    this.camera.rotation.order = 'YXZ';
    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    this.renderer.domElement.addEventListener('click', this.requestPointer);
    this.renderer.domElement.addEventListener('contextmenu', this.preventMenu);
    this.renderer.domElement.addEventListener('mousedown', this.mouseDown);
    window.addEventListener('mouseup', this.mouseUp);
    window.addEventListener('mousemove', this.mouseMove);
    this.renderer.domElement.addEventListener('touchstart', this.touchStart, { passive: false });
    this.renderer.domElement.addEventListener('touchmove', this.touchMove, { passive: false });
    this.renderer.domElement.addEventListener('touchend', this.touchEnd);
    this.renderer.domElement.addEventListener('touchcancel', this.touchEnd);
    document.addEventListener('pointerlockchange', this.pointerLockChanged);
  }

  start() {
    this.running = true;
    this.network.connect();
    this.network.start();
    this.startWind();
    this.animate();
    this.options.onToast('Expedição iniciada. Segure CORRER para ganhar velocidade; use AGARRAR nas beiradas.');
  }

  private hitWorldNormal(hit: THREE.Intersection): THREE.Vector3 {
    const normal = hit.face?.normal.clone() ?? new THREE.Vector3(0, 0, 1);
    const worldMatrix = new THREE.Matrix4();
    if (hit.object instanceof THREE.InstancedMesh && hit.instanceId !== undefined) {
      const instanceMatrix = new THREE.Matrix4();
      hit.object.getMatrixAt(hit.instanceId, instanceMatrix);
      worldMatrix.multiplyMatrices(hit.object.matrixWorld, instanceMatrix);
    } else {
      worldMatrix.copy(hit.object.matrixWorld);
    }
    return normal.applyMatrix3(new THREE.Matrix3().getNormalMatrix(worldMatrix)).normalize();
  }

  private material(color: number, roughness = 0.92) {
    const key = color.toString(16) + ':' + roughness.toFixed(2);
    let cached = this.materialCache.get(key);
    if (!cached) {
      cached = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
      this.materialCache.set(key, cached);
    }
    return cached;
  }

  private addBlock(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, climbable = false) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.material(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.userData.climbable = climbable;
    this.scene.add(mesh);
    this.cameraObstacles.push(mesh);
    this.solidBounds.push(new THREE.Box3().setFromObject(mesh));
    if (climbable) { this.climbables.push(mesh as ClimbSurface); this.walkables.push(mesh); }
    return mesh;
  }

  private buildWorld() {
    const sky = new THREE.Color(0x9fc8d6);
    this.scene.background = sky;
    // Domo de céu em gradiente: substitui a cor chapada sem custo de pós-processamento.
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(88, 18, 10),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          zenith: { value: new THREE.Color(0x397da2) },
          horizon: { value: new THREE.Color(0xc5e0df) },
          haze: { value: new THREE.Color(0xe0d9c4) }
        },
        vertexShader: `
          varying float skyHeight;
          void main() {
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            skyHeight = normalize(worldPosition.xyz - cameraPosition).y;
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
          }
        `,
        fragmentShader: `
          uniform vec3 zenith;
          uniform vec3 horizon;
          uniform vec3 haze;
          varying float skyHeight;
          void main() {
            float h = clamp(skyHeight * 0.5 + 0.5, 0.0, 1.0);
            vec3 color = mix(horizon, zenith, smoothstep(0.18, 0.92, h));
            color = mix(color, haze, (1.0 - smoothstep(0.02, 0.22, abs(skyHeight))) * 0.22);
            gl_FragColor = vec4(color, 1.0);
          }
        `
      })
    );
    skyDome.renderOrder = -10;
    this.scene.add(skyDome);
    this.scene.fog = new THREE.FogExp2(0xa9cbd2, 0.0095);
    this.scene.add(new THREE.HemisphereLight(0xd9f2ff, 0x4c5140, 2.0));
    this.sun.position.set(-18, 35, 16);
    this.scene.add(this.sun);

    // Partículas leves de vento/neve: uma única geometria reutilizada.
    const particleCount = 84;
    this.particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      this.particlePositions[i * 3] = (Math.random() - 0.5) * 42;
      this.particlePositions[i * 3 + 1] = 1 + Math.random() * 29;
      this.particlePositions[i * 3 + 2] = -35 + Math.random() * 52;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: 0xe8f3ef, size: 0.105, transparent: true, opacity: 0.48,
      depthWrite: false, sizeAttenuation: true
    });
    this.ambientParticles = new THREE.Points(particleGeometry, particleMaterial);
    this.scene.add(this.ambientParticles);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), this.material(0x536b4b));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.15; this.scene.add(ground);
    this.walkables.push(ground);
    this.cameraObstacles.push(ground);

    // MASSIF V2 — terreno contínuo em malha de altura, sem cone ou pirâmide.
    // A silhueta é formada por ombros, cristas e vales com ruído determinístico.
    const terrainWidth = 76;
    const terrainDepth = 92;
    const terrainSegmentsX = 84;
    const terrainSegmentsZ = 104;
    const terrainGeometry = new THREE.PlaneGeometry(terrainWidth, terrainDepth, terrainSegmentsX, terrainSegmentsZ);
    terrainGeometry.rotateX(-Math.PI / 2);
    const terrainPositions = terrainGeometry.attributes.position;
    const terrainColors: number[] = [];
    const lowRock = new THREE.Color(0x52634b);
    const forestRock = new THREE.Color(0x65715b);
    const bareRock = new THREE.Color(0x77766d);
    const snowRock = new THREE.Color(0xd7dedb);
    const fract = (v: number) => v - Math.floor(v);
    const noise = (x: number, z: number) =>
      Math.sin(x * 0.31 + Math.sin(z * 0.17) * 1.8) * 0.48 +
      Math.sin(z * 0.47 - x * 0.13) * 0.31 +
      Math.sin((x + z) * 0.91) * 0.14 +
      (fract(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) - 0.5) * 0.14;
    for (let i = 0; i < terrainPositions.count; i++) {
      const x = terrainPositions.getX(i);
      const z = terrainPositions.getZ(i) - 43;
      const nx = x / 22.5;
      const nz = z / 29.0;
      const radial = nx * nx * 0.78 + nz * nz;
      const massif = Math.exp(-radial * 0.92);
      const ridgeNoise = noise(x, z);
      const shoulder = Math.pow(Math.max(0, massif), 0.78);
      const spine = Math.max(0, Math.sin(x * 0.19 + z * 0.075 + ridgeNoise * 1.7));
      const brokenRidge = Math.pow(spine, 5) * shoulder * 2.15;
      const gullies = Math.abs(Math.sin(x * 0.23 - z * 0.11 + ridgeNoise)) * shoulder * 0.9;
      const height = Math.max(0, shoulder * (22.8 + ridgeNoise * 1.45) + brokenRidge - gullies);
      terrainPositions.setY(i, height - 0.18);
      const altitude = THREE.MathUtils.clamp(height / 23.5, 0, 1);
      const color = altitude < 0.22
        ? lowRock.clone().lerp(forestRock, altitude / 0.22)
        : altitude < 0.66
          ? forestRock.clone().lerp(bareRock, (altitude - 0.22) / 0.44)
          : bareRock.clone().lerp(snowRock, (altitude - 0.66) / 0.34);
      const variation = 0.92 + (ridgeNoise + 0.7) * 0.085;
      color.multiplyScalar(variation);
      terrainColors.push(color.r, color.g, color.b);
    }
    terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(terrainColors, 3));
    terrainGeometry.computeVertexNormals();
    const massif = new THREE.Mesh(
      terrainGeometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0.0 })
    );
    massif.position.set(0, 0, 0);
    massif.receiveShadow = false;
    massif.castShadow = false;
    this.scene.add(massif);
    massif.updateMatrixWorld(true);
    this.ridgeCollider = massif;
    this.cameraObstacles.push(massif);
    this.climbables.push(massif as ClimbSurface);

    // Contrafortes laterais quebram a silhueta e criam rotas alternativas.
    const spurMaterial = new THREE.MeshStandardMaterial({ color: 0x77766d, roughness: 0.98, flatShading: true });
    const spurs = [
      { x: -18, y: 7.0, z: -24, sx: 9.0, sy: 15.0, sz: 13.0, rot: -0.22 },
      { x: 17, y: 9.0, z: -32, sx: 10.0, sy: 19.0, sz: 15.0, rot: 0.31 },
      { x: -11, y: 12.0, z: -47, sx: 8.0, sy: 17.0, sz: 11.0, rot: 0.18 },
      { x: 11, y: 14.0, z: -52, sx: 8.5, sy: 18.0, sz: 12.0, rot: -0.28 }
    ];
    for (const spur of spurs) {
      const rock = new THREE.DodecahedronGeometry(1, 1);
      const mesh = new THREE.Mesh(rock, spurMaterial);
      mesh.position.set(spur.x, spur.y, spur.z);
      mesh.scale.set(spur.sx, spur.sy, spur.sz);
      mesh.rotation.y = spur.rot;
      this.scene.add(mesh);
      this.cameraObstacles.push(mesh);
      this.climbables.push(mesh as ClimbSurface);
    }

    // SETOR 1 — trilha inicial: degraus largos para ensinar corrida, salto e agarrar.
    // SETOR 2 — paredão com desvios: alternância lateral de apoios, sem saltos cegos.
    // SETOR 3 — ponte/cornija de vento: travessia estreita com duas linhas possíveis.
    // SETOR 4 — subida final: plataformas largas antes do farol do cume.
    const route = [
      [0, 0.85, 4.0, 9.0, 1.7, 5.0, 0x77786b],
      [-2.4, 2.45, 0.2, 7.2, 1.65, 4.6, 0x827e72],
      [1.9, 4.35, -3.1, 7.6, 1.7, 4.8, 0x74776d],
      [-1.7, 6.35, -6.8, 7.8, 1.7, 4.8, 0x888477],
      [1.9, 8.45, -10.6, 8.0, 1.7, 5.0, 0x77776c],
      [-1.5, 10.55, -14.5, 7.8, 1.7, 4.8, 0x8a8374],
      [1.8, 12.7, -18.4, 8.0, 1.7, 5.0, 0x77786d],
      [0, 15.0, -22.5, 9.5, 1.8, 6.0, 0x8b897c]
    ] as const;
    for (const [x,y,z,sx,sy,sz,color] of route) {
      this.addBlock(x,y,z,sx,sy,sz,color,true);
      const ledge = this.addBlock(x, y + sy / 2 + 0.12, z + sz / 2 + 0.35, sx * 0.82, 0.24, 1.05, 0xb5a98e);
      ledge.userData.climbable = true;
      this.climbables.push(ledge as ClimbSurface);
    }

    // Side boulders and a narrow bridge make route choices visible.
    this.addBlock(-8, 2.0, -4, 3.8, 3.8, 3.8, 0x77766e, true);
    this.addBlock(7.2, 5.4, -9, 3.2, 4.5, 3.0, 0x77766e, true);
    // Cornija de vento (setor 3): dois apoios escalonados formam uma travessia
    // curta. Cada intervalo é inferior a 1,3 m de altura e tem área de aterrissagem.
    this.addBlock(-1.45, 16.55, -24.35, 2.8, 0.42, 3.0, 0xb5b2a5, true);
    this.addBlock(1.35, 17.15, -25.15, 2.8, 0.42, 3.0, 0xaaa99f, true);
    // Linha alternativa pela cornija direita: mais larga, mas exige um salto lateral.
    this.addBlock(4.15, 17.45, -25.55, 2.1, 0.38, 2.7, 0x989b91, true);
    // SETOR 4 — plataforma final ampla; salto de entrada validado por folga vertical.
    this.addBlock(0, 18.2, -26.4, 8.5, 0.7, 5.0, 0xd1c7aa, true);
    this.addBlock(0, 19.0, -28.8, 5.2, 0.35, 1.2, 0x7e9b75, true);

    // Faróis de Pedra: cada um é um marco de progressão e ponto de recuperação.
    const beaconSites = [
      new THREE.Vector3(1.9, 9.8, -10.6),
      new THREE.Vector3(0, 16.3, -22.5),
      new THREE.Vector3(0, 19.0, -28.2)
    ];
    for (let i = 0; i < beaconSites.length; i++) {
      const p = beaconSites[i];
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.6, 0.42, 8), this.material(0x657b70));
      plinth.position.set(p.x, p.y - 0.35, p.z); this.scene.add(plinth);
      this.walkables.push(plinth); this.cameraObstacles.push(plinth);
      this.solidBounds.push(new THREE.Box3().setFromObject(plinth));
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 2.7, 6), new THREE.MeshStandardMaterial({ color: 0x514d42, emissive: 0x000000, roughness: 0.75 }));
      mesh.position.copy(p).add(new THREE.Vector3(0, 1.15, 0)); this.scene.add(mesh);
      const light = new THREE.PointLight(0xffc66f, 0, 11, 2); light.position.copy(p).add(new THREE.Vector3(0, 1.8, 0)); this.scene.add(light);
      this.beacons.push({ position: p.clone(), mesh, light, lit: false, pulse: 0 });
    }

    // Afloramentos rochosos instanciados: silhueta alpina mais natural com poucas draw calls.
    const outcropGeometry = new THREE.DodecahedronGeometry(1, 0);
    const outcropMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
    const outcrops = new THREE.InstancedMesh(outcropGeometry, outcropMaterial, 34);
    const dummy = new THREE.Object3D();
    const rockLow = new THREE.Color(0x66685f);
    const rockHigh = new THREE.Color(0xb8c4c0);
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.399963;
      const altitude = 0.8 + ((i * 7) % 17) * 0.88;
      const coneRadius = THREE.MathUtils.clamp((30.3 - altitude) / 31 * 16, 2.2, 15.5);
      const radius = coneRadius + 1.0 + (i % 3) * 0.55;
      const x = Math.cos(angle) * radius;
      const z = -13 + Math.sin(angle) * radius;
      const scale = 0.72 + ((i * 11) % 9) * 0.105;
      dummy.position.set(x, altitude, z);
      dummy.rotation.set((i % 5) * 0.19, angle, (i % 7) * 0.11);
      dummy.scale.set(scale * (0.85 + (i % 3) * 0.18), scale * 0.72, scale * (0.9 + (i % 4) * 0.12));
      dummy.updateMatrix();
      outcrops.setMatrixAt(i, dummy.matrix);
      outcrops.setColorAt(i, rockLow.clone().lerp(rockHigh, THREE.MathUtils.clamp((altitude - 8) / 12, 0, 0.8)));
    }
    outcrops.instanceMatrix.needsUpdate = true;
    if (outcrops.instanceColor) outcrops.instanceColor.needsUpdate = true;
    this.scene.add(outcrops);
    this.cameraObstacles.push(outcrops);

    // Apoios naturais de escalada nas laterais da rota principal.
    // Cada rocha é uma superfície real de agarrar, com colisão e obstrução de câmera,
    // não apenas decoração. Geometria low-poly simples para manter poucas chamadas.
    const climbingOutcrops = [
      [-5.4, 3.2, -2.6, 1.65, 1.25, 1.35, 0.24, -0.38, 0.16],
      [5.1, 6.1, -7.8, 1.55, 1.5, 1.25, -0.18, 0.52, -0.22],
      [-5.0, 9.0, -12.8, 1.8, 1.35, 1.45, 0.31, -0.44, 0.18],
      [4.8, 12.0, -17.3, 1.7, 1.45, 1.35, -0.22, 0.36, -0.28]
    ] as const;
    // Os quatro apoios compartilham geometria/material: uma única chamada de desenho.
    const holdGeometry = new THREE.DodecahedronGeometry(1, 0);
    const holdMaterial = this.material(0x77786f);
    const holdInstances = new THREE.InstancedMesh(holdGeometry, holdMaterial, climbingOutcrops.length);
    const holdDummy = new THREE.Object3D();
    for (let i = 0; i < climbingOutcrops.length; i++) {
      const [x, y, z, sx, sy, sz] = climbingOutcrops[i];
      holdDummy.position.set(x, y, z);
      holdDummy.scale.set(sx, sy, sz);
      holdDummy.rotation.set(0, 0, 0);
      holdDummy.updateMatrix();
      holdInstances.setMatrixAt(i, holdDummy.matrix);
      this.solidBounds.push(new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(sx * 2, sy * 2, sz * 2)
      ));
    }
    holdInstances.instanceMatrix.needsUpdate = true;
    holdInstances.computeBoundingSphere();
    holdInstances.userData.climbable = true;
    this.scene.add(holdInstances);
    this.climbables.push(holdInstances as unknown as ClimbSurface);
    this.cameraObstacles.push(holdInstances);

    // Árvores do acampamento em duas malhas instanciadas: oito objetos viram duas chamadas.
    const treeSites = [[-8,5],[8,4],[-11,-8],[11,-13]] as const;
    const trunkInstances = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.18,0.28,2.2,5), this.material(0x5a4633), treeSites.length
    );
    const crownInstances = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.5,3.4,6), this.material(0x355d49), treeSites.length
    );
    const treeMatrix = new THREE.Object3D();
    for (let i = 0; i < treeSites.length; i++) {
      const [x,z] = treeSites[i];
      treeMatrix.position.set(x,1.1,z);
      treeMatrix.rotation.set(0, (i % 4) * 0.72, 0);
      treeMatrix.scale.setScalar(1);
      treeMatrix.updateMatrix();
      trunkInstances.setMatrixAt(i, treeMatrix.matrix);
      treeMatrix.position.set(x,3.2,z);
      treeMatrix.scale.set(1 + (i % 2) * 0.08, 1, 1 + (i % 3) * 0.06);
      treeMatrix.updateMatrix();
      crownInstances.setMatrixAt(i, treeMatrix.matrix);
    }
    trunkInstances.instanceMatrix.needsUpdate = true;
    crownInstances.instanceMatrix.needsUpdate = true;
    this.scene.add(trunkInstances, crownInstances);

    // Simple summit flag.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,4,6), this.material(0x55483b));
    pole.position.set(0,21,-28.5); this.scene.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2,1.1), new THREE.MeshBasicMaterial({ color: 0xf0a34c, side: THREE.DoubleSide }));
    flag.position.set(1,22.1,-28.5); this.scene.add(flag);
  }

  private createLocalAvatar() {
    // Explorador com silhueta legível: jaqueta, calça, capacete, mochila,
    // arnês e equipamento de escalada. Geometrias simples para manter o mobile leve.
    const jacket = this.material(0x2f6870, 0.78);
    const jacketDark = this.material(0x24474f, 0.84);
    const skin = this.material(0xd49a73, 0.88);
    const trousers = this.material(0x35454a, 0.94);
    const gear = this.material(0xc58b48, 0.76);
    const packMat = this.material(0x9b563b, 0.86);
    const metal = new THREE.MeshStandardMaterial({ color: 0xb9c5bd, roughness: 0.45, metalness: 0.48 });
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
      this.localAvatar.add(mesh); return mesh;
    };

    const torso = add(new THREE.CapsuleGeometry(0.31, 0.66, 4, 8), jacket, 0, 0.91, 0);
    torso.rotation.z = -0.025;
    add(new THREE.SphereGeometry(0.235, 12, 9), skin, 0, 1.53, 0.015);
    // Capacete de resgate e lanterna frontal.
    add(new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), gear, 0, 1.69, 0.015);
    add(new THREE.BoxGeometry(0.22, 0.055, 0.12), metal, 0, 1.59, 0.205);
    const lamp = add(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffe4a3, emissive: 0xffb34c, emissiveIntensity: 1.8 }), 0, 1.63, 0.25);
    lamp.scale.set(1, 0.8, 0.65);

    // Mochila técnica com bolso superior, fivelas e corda enrolada.
    add(new THREE.BoxGeometry(0.48, 0.59, 0.27), packMat, 0, 0.98, -0.29);
    add(new THREE.BoxGeometry(0.34, 0.2, 0.29), gear, 0, 1.29, -0.3);
    add(new THREE.BoxGeometry(0.12, 0.25, 0.035), jacketDark, -0.16, 0.99, -0.435);
    add(new THREE.BoxGeometry(0.12, 0.25, 0.035), jacketDark, 0.16, 0.99, -0.435);
    const rope = add(new THREE.TorusGeometry(0.17, 0.035, 5, 12), gear, 0, 0.88, -0.48);
    rope.rotation.x = Math.PI / 2;
    // Arnês e mosquetões visíveis no peito/cintura.
    add(new THREE.TorusGeometry(0.3, 0.035, 5, 14, Math.PI), gear, 0, 0.58, 0.02);
    add(new THREE.BoxGeometry(0.11, 0.08, 0.06), metal, -0.16, 0.62, 0.18);
    add(new THREE.BoxGeometry(0.11, 0.08, 0.06), metal, 0.16, 0.62, 0.18);

    for (const side of [-1, 1]) {
      const leg = add(new THREE.CapsuleGeometry(0.125, 0.48, 3, 7), trousers, side * 0.15, 0.29, 0);
      this.localLegs.push(leg);
      add(new THREE.BoxGeometry(0.22, 0.14, 0.34), jacketDark, side * 0.15, 0.075, 0.055);
      const arm = add(new THREE.CapsuleGeometry(0.105, 0.49, 3, 7), jacket, side * 0.37, 0.98, 0);
      arm.rotation.z = side * -0.2;
      this.localArms.push(arm);
      add(new THREE.SphereGeometry(0.105, 8, 6), skin, side * 0.38, 0.62, 0.02);
      // Luva, cotoveleira e faixa refletiva.
      add(new THREE.SphereGeometry(0.105, 8, 6), jacketDark, side * 0.38, 0.57, 0.02);
      add(new THREE.TorusGeometry(0.11, 0.018, 4, 8), gear, side * 0.37, 1.02, 0);
    }
    this.localAvatar.visible = false;
    this.scene.add(this.localAvatar);
  }

  toggleCamera() {
    this.cameraMode = this.cameraMode === 'first' ? 'third' : 'first';
    this.localAvatar.visible = this.cameraMode === 'third';
    this.options.onCameraMode(this.cameraMode);
    this.options.onToast(this.cameraMode === 'third' ? 'Câmera em terceira pessoa' : 'Câmera em primeira pessoa');
    return this.cameraMode;
  }

  private resize = () => {
    const width = Math.max(1, this.options.container.clientWidth);
    const height = Math.max(1, this.options.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private createFpsWidget() {
    const widget = document.createElement('button');
    widget.type = 'button';
    widget.textContent = 'FPS · OFF';
    widget.setAttribute('aria-label', 'Mostrar contador de FPS');
    Object.assign(widget.style, {
      position: 'absolute', right: '12px', top: '12px', zIndex: '6',
      border: '1px solid #ffffff35', borderRadius: '9px',
      background: '#10201dcc', color: '#e6e2d8', padding: '7px 10px',
      font: '700 10px system-ui', letterSpacing: '.06em',
      pointerEvents: 'auto', cursor: 'pointer'
    });
    widget.addEventListener('click', () => this.setFpsVisible(!this.fpsVisible));
    this.options.container.appendChild(widget);
    this.fpsWidget = widget;
  }

  private setFpsVisible(visible: boolean) {
    this.fpsVisible = visible;
    if (this.fpsWidget) {
      this.fpsWidget.textContent = visible ? 'FPS · --' : 'FPS · OFF';
      this.fpsWidget.setAttribute('aria-label', visible ? 'Ocultar contador de FPS' : 'Mostrar contador de FPS');
    }
  }

  private createTouchControls() {
    const controls = document.createElement('div');
    controls.className = 'touch-controls';
    controls.innerHTML = '<div class="touch-stick" aria-label="Movimentação"><div class="touch-stick-knob"></div></div><div class="touch-actions"><button class="touch-sprint" type="button">CORRER</button><button class="touch-grab" type="button">AGARRAR</button><button class="touch-jump" type="button">PULAR</button></div>';
    this.options.container.appendChild(controls);
    const stick = controls.querySelector('.touch-stick') as HTMLDivElement;
    const knob = controls.querySelector('.touch-stick-knob') as HTMLDivElement;
    const updateStick = (event: PointerEvent) => {
      const rect = stick.getBoundingClientRect();
      const radius = rect.width * 0.34;
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const length = Math.hypot(dx, dy) || 1;
      const scale = Math.min(1, radius / length);
      this.touchMoveX = (dx * scale) / radius;
      this.touchMoveY = (dy * scale) / radius;
      knob.style.transform = `translate(${this.touchMoveX * radius}px, ${this.touchMoveY * radius}px)`;
    };
    const resetStick = () => {
      this.touchMoveX = 0; this.touchMoveY = 0;
      knob.style.transform = 'translate(0, 0)';
    };
    stick.addEventListener('pointerdown', event => {
      event.preventDefault(); stick.setPointerCapture(event.pointerId); updateStick(event);
    });
    stick.addEventListener('pointermove', event => { if (stick.hasPointerCapture(event.pointerId)) updateStick(event); });
    stick.addEventListener('pointerup', resetStick);
    stick.addEventListener('pointercancel', resetStick);
    stick.addEventListener('lostpointercapture', resetStick);
    const grab = controls.querySelector('.touch-grab') as HTMLButtonElement;
    this.touchGrabButton = grab;
    grab.addEventListener('pointerdown', event => { event.preventDefault(); this.touchGrab = true; grab.setPointerCapture(event.pointerId); });
    const releaseGrab = () => { this.touchGrab = false; };
    grab.addEventListener('pointerup', releaseGrab); grab.addEventListener('pointercancel', releaseGrab); grab.addEventListener('lostpointercapture', releaseGrab);
    const sprint = controls.querySelector('.touch-sprint') as HTMLButtonElement;
    sprint.addEventListener('pointerdown', event => { event.preventDefault(); this.touchSprint = true; sprint.setPointerCapture(event.pointerId); });
    const releaseSprint = () => { this.touchSprint = false; };
    sprint.addEventListener('pointerup', releaseSprint); sprint.addEventListener('pointercancel', releaseSprint); sprint.addEventListener('lostpointercapture', releaseSprint);
    const jump = controls.querySelector('.touch-jump') as HTMLButtonElement;
    jump.addEventListener('pointerdown', event => { event.preventDefault(); this.jumpQueued = true; });
  }

  private keyDown = (event: KeyboardEvent) => {
    if (['KeyW','KeyA','KeyS','KeyD','Space','KeyE','KeyV','ShiftLeft','ShiftRight'].includes(event.code)) event.preventDefault();
    if (event.code === 'KeyV' && !event.repeat) this.toggleCamera();
    if (event.code === 'F3' && !event.repeat) this.setFpsVisible(!this.fpsVisible);
    this.keys.add(event.code);
    if (event.code === 'Space' && !event.repeat) this.jumpQueued = true;
  };
  private keyUp = (event: KeyboardEvent) => { this.keys.delete(event.code); };

  private requestPointer = () => {
    if (this.renderer.domElement.requestPointerLock && !('ontouchstart' in window)) {
      this.renderer.domElement.requestPointerLock();
    }
  };
  private pointerLockChanged = () => { /* Pointer lock is optional; drag fallback remains enabled. */ };
  private preventMenu = (event: Event) => event.preventDefault();
  private mouseDown = (event: MouseEvent) => {
    if (event.button === 2) { this.dragging = true; this.lastMouseX = event.clientX; this.lastMouseY = event.clientY; }
  };
  private mouseUp = () => { this.dragging = false; };
  private mouseMove = (event: MouseEvent) => {
    if (document.pointerLockElement === this.renderer.domElement) this.look(event.movementX, event.movementY);
    else if (this.dragging) {
      this.look(event.clientX - this.lastMouseX, event.clientY - this.lastMouseY);
      this.lastMouseX = event.clientX; this.lastMouseY = event.clientY;
    }
  };
  private touchStart = (event: TouchEvent) => {
    const touch = Array.from(event.changedTouches).find(t => t.clientX >= window.innerWidth * 0.42);
    if (!touch || this.touchLookId !== null) return;
    event.preventDefault(); this.touchLookId = touch.identifier; this.dragging = true;
    this.lastMouseX = touch.clientX; this.lastMouseY = touch.clientY;
  };
  private touchMove = (event: TouchEvent) => {
    if (this.touchLookId === null) return;
    const touch = Array.from(event.changedTouches).find(t => t.identifier === this.touchLookId);
    if (!touch) return;
    event.preventDefault();
    this.look(touch.clientX - this.lastMouseX, touch.clientY - this.lastMouseY);
    this.lastMouseX = touch.clientX; this.lastMouseY = touch.clientY;
  };
  private touchEnd = (event: TouchEvent) => {
    if (Array.from(event.changedTouches).some(t => t.identifier === this.touchLookId)) {
      this.touchLookId = null; this.dragging = false;
    }
  };
  private look(dx: number, dy: number) {
    this.lookYawVelocity -= dx * 0.0022;
    this.lookPitchVelocity -= dy * 0.0020;
  }

  private startWind() {
    try {
      const AudioCtor = window.AudioContext;
      if (!AudioCtor) return;
      this.audioContext ??= new AudioCtor();
      this.windOscillator = this.audioContext.createOscillator();
      this.windGain = this.audioContext.createGain();
      this.windOscillator.type = 'sine'; this.windOscillator.frequency.value = 58;
      this.windGain.gain.value = this.muted ? 0 : 0.006;
      this.windOscillator.connect(this.windGain); this.windGain.connect(this.audioContext.destination);
      this.windOscillator.start();
    } catch { /* vento é apenas ambiente opcional */ }
  }

  private playTone(frequency: number, duration: number) {
    if (this.muted) return;
    try {
      const AudioCtor = window.AudioContext;
      if (!AudioCtor) return;
      this.audioContext ??= new AudioCtor();
      if (this.audioContext.state === 'suspended') void this.audioContext.resume();
      const oscillator = this.audioContext.createOscillator();
      const gain = this.audioContext.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, this.audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.07, this.audioContext.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.audioContext.currentTime + duration);
      oscillator.connect(gain); gain.connect(this.audioContext.destination);
      oscillator.start(); oscillator.stop(this.audioContext.currentTime + duration);
    } catch { /* áudio é opcional; falha não pode interromper a partida */ }
  }

  setMuted(value: boolean) {
    this.muted = value;
    if (this.windGain && this.audioContext) this.windGain.gain.setTargetAtTime(value ? 0 : 0.006, this.audioContext.currentTime, 0.08);
  }

  private updateRemotes(players: PlayerState[]) {
    const ids = new Set(players.map(player => player.id));
    for (const [id, remote] of this.remotes) if (!ids.has(id)) {
      this.scene.remove(remote.root); this.scene.remove(remote.name); this.remotes.delete(id);
    }
    for (const player of players.slice(0, 3)) {
      let remote = this.remotes.get(player.id);
      if (!remote) {
        const root = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 3, 6), this.material(0xe08b4d));
        body.position.y = 0.82; root.add(body);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), this.material(0xf1c7a2));
        head.position.y = 1.48; root.add(head);
        const pack = new THREE.Mesh(new THREE.BoxGeometry(0.48,0.58,0.25), this.material(0x3e6270));
        pack.position.set(0,0.9,-0.28); root.add(pack);
        const limbMaterial = this.material(0xd78a59);
        const pantsMaterial = this.material(0x354d55);
        const limbs: THREE.Mesh[] = [];
        for (const side of [-1, 1]) {
          const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.48, 2, 5), limbMaterial);
          arm.position.set(side * 0.39, 0.98, 0); arm.rotation.z = side * -0.18; root.add(arm); limbs.push(arm);
          const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.48, 2, 5), pantsMaterial);
          leg.position.set(side * 0.16, 0.30, 0); root.add(leg); limbs.push(leg);
        }
        const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
        const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#102326'; ctx.fillRect(0,0,256,64);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(player.name.slice(0,16),128,42);
        const texture = new THREE.CanvasTexture(canvas);
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
        label.scale.set(2.5,0.62,1);
        this.scene.add(root,label);
        remote = { root, target: new THREE.Vector3(), yaw: player.yaw, name: label, limbs };
        this.remotes.set(player.id, remote);
      }
      remote.target.set(player.x, player.y - 1.7, player.z);
      remote.yaw = player.yaw;
      remote.root.userData.climbing = player.climbing;
      remote.root.userData.fallen = player.fallen;
    }
  }

  private resolveHorizontalCollision() {
    const radius = 0.36;
    // Colisão com o novo terreno contínuo: consulta a altura real da malha
    // no ponto do jogador. A antiga fórmula radial do cone foi removida.
    if (this.ridgeCollider && !this.climbing) {
      this.ridgeCollider.updateMatrixWorld(true);
      this.floorRaycaster.set(
        new THREE.Vector3(this.position.x, 42, this.position.z),
        new THREE.Vector3(0, -1, 0)
      );
      this.floorRaycaster.far = 48;
      const terrainHit = this.floorRaycaster.intersectObject(this.ridgeCollider, false)[0];
      if (terrainHit) {
        const feetHeight = this.position.y - 1.7;
        if (feetHeight < terrainHit.point.y + 0.08 && feetHeight > terrainHit.point.y - 2.4) {
          this.position.y = terrainHit.point.y + 1.7;
          if (this.velocity.y < 0) this.velocity.y = 0;
          this.grounded = true;
        }
      }
    }
    const feet = this.position.y - 1.7;
    const head = this.position.y + 0.12;
    for (const bounds of this.solidBounds) {
      // Let the downward floor probe handle landing on a block's top face.
      if (feet >= bounds.max.y - 0.42 || head <= bounds.min.y + 0.04) continue;
      const overlapX = Math.min(bounds.max.x - (this.position.x - radius), (this.position.x + radius) - bounds.min.x);
      const overlapZ = Math.min(bounds.max.z - (this.position.z - radius), (this.position.z + radius) - bounds.min.z);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      if (overlapX < overlapZ) this.position.x += this.position.x < (bounds.min.x + bounds.max.x) / 2 ? -overlapX : overlapX;
      else this.position.z += this.position.z < (bounds.min.z + bounds.max.z) / 2 ? -overlapZ : overlapZ;
      this.velocity.x = 0;
      this.velocity.z = 0;
    }
  }

  private hasMantleClearance(destination: THREE.Vector3): boolean {
    const radius = 0.38;
    const feet = destination.y - 1.7 + 0.08;
    const head = destination.y + 0.12;
    return !this.solidBounds.some(bounds => {
      if (feet >= bounds.max.y - 0.06 || head <= bounds.min.y + 0.04) return false;
      const overlapX = destination.x + radius > bounds.min.x && destination.x - radius < bounds.max.x;
      const overlapZ = destination.z + radius > bounds.min.z && destination.z - radius < bounds.max.z;
      return overlapX && overlapZ;
    });
  }

  private findMantleTarget(hit: THREE.Intersection): THREE.Vector3 | null {
    const normal = this.hitWorldNormal(hit);
    const feetHeight = this.position.y - 1.7;
    const probe = hit.point.clone().addScaledVector(normal, -0.55).add(new THREE.Vector3(0, 3.0, 0));
    this.floorRaycaster.set(probe, new THREE.Vector3(0, -1, 0));
    this.floorRaycaster.far = 5.2;
    const candidates = this.floorRaycaster.intersectObjects(this.walkables, false);
    for (const candidate of candidates) {
      if (!candidate.face) continue;
      const up = candidate.face.normal.clone().transformDirection(candidate.object.matrixWorld).y;
      const rise = candidate.point.y - feetHeight;
      if (up <= 0.68 || rise <= 0.12 || rise >= 2.35) continue;
      const destination = candidate.point.clone()
        .addScaledVector(normal, 0.58)
        .add(new THREE.Vector3(0, 1.7, 0));
      if (this.hasMantleClearance(destination)) return destination;
    }
    return null;
  }

  private update(dt: number) {
    if (this.grounded) this.fallStartY = this.position.y;
    const damping = Math.exp(-13 * dt);
    const appliedLook = 1 - damping;
    this.yaw += this.lookYawVelocity * appliedLook;
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.lookPitchVelocity * appliedLook, -1.28, 1.28);
    this.lookYawVelocity *= damping; this.lookPitchVelocity *= damping;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    if (this.keys.has('KeyW')) wish.add(forward);
    if (this.keys.has('KeyS')) wish.sub(forward);
    if (this.keys.has('KeyD')) wish.add(right);
    if (this.keys.has('KeyA')) wish.sub(right);
    wish.addScaledVector(forward, -this.touchMoveY);
    wish.addScaledVector(right, this.touchMoveX);
    if (wish.lengthSq() > 0) wish.normalize();

    const eye = this.position.clone();
    const viewDirection = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    ).normalize();
    this.raycaster.set(eye, viewDirection);
    this.raycaster.far = 2.15;
    let hit = this.raycaster.intersectObjects(this.climbables, false)[0];
    // Depois de agarrar, a leitura da parede não depende mais da direção da câmera.
    // Olhar para cima ou para o lado não deve fazer o personagem perder a pegada.
    if (this.climbing) {
      this.raycaster.set(this.position, this.climbNormal.clone().negate());
      this.raycaster.far = 1.8;
      const wallContact = this.raycaster.intersectObjects(this.climbables, false)[0];
      if (wallContact) hit = wallContact;
    }
    // O botão CORRER do celular precisa continuar funcionando mesmo quando a mira
    // cruza a encosta agarrável. Só o Shift do teclado vira atalho de agarrar na parede.
    const keyboardSprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const sprinting = (this.touchSprint || (keyboardSprint && !hit)) && !this.climbing;
    const wantsGrab = this.touchGrab || this.keys.has('KeyE') || (keyboardSprint && Boolean(hit));
    this.elapsed += dt;
    // SETOR 3 — rajadas de vento na cornija. A direção alterna e a força
    // cresce/recua em ondas previsíveis para o jogador poder antecipar o salto.
    this.windWarningCooldown = Math.max(0, this.windWarningCooldown - dt);
    const inWindCorridor = this.position.z < -22.0 && this.position.z > -27.8
      && this.position.y > 15.0 && this.position.y < 20.2;
    const windWave = inWindCorridor ? Math.max(0, Math.sin(this.elapsed * 1.35 + 0.4)) : 0;
    const windStrength = windWave * windWave;
    if (inWindCorridor && windStrength > 0.68 && this.windWarningCooldown <= 0) {
      this.lastWindSide = Math.sin(this.elapsed * 0.34) >= 0 ? 1 : -1;
      this.windWarningCooldown = 3.8;
      this.options.onToast(this.lastWindSide > 0 ? 'RAJADA LATERAL · firme-se à direita!' : 'RAJADA LATERAL · firme-se à esquerda!');
      this.playTone(145, 0.11);
    }
    if (inWindCorridor && !this.climbing && !this.mantle && !this.fallen) {
      // Empurrão lateral limitado: cria risco real sem roubar o controle do jogador.
      this.velocity.x += this.lastWindSide * windStrength * 2.15 * dt;
      this.velocity.x = THREE.MathUtils.clamp(this.velocity.x, -7.2, 7.2);
    }
    if (this.jumpQueued) this.jumpBuffer = 0.16;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.grounded) this.coyoteTimer = 0.13;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    this.grabCandidate = Boolean(hit && hit.distance < 2.0);
    if (this.touchGrabButton) {
      this.touchGrabButton.classList.toggle('available', this.grabCandidate);
      this.touchGrabButton.setAttribute('aria-label', this.grabCandidate ? 'Agarrar: beirada ao alcance' : 'Agarrar');
    }
    if (wantsGrab) this.grabGrace = 0.28;
    else this.grabGrace = Math.max(0, this.grabGrace - dt);
    // Preserve a short grip grace when the raycast flickers at a ledge corner.
    const holdingEdge = wantsGrab || (this.climbing && this.grabGrace > 0);
    const wallJump = this.jumpBuffer > 0 && this.climbing;
    if (wallJump) {
      const mantleTarget = hit ? this.findMantleTarget(hit) : null;
      this.climbing = false;
      this.stamina = Math.max(0, this.stamina - 9);
      this.jumpBuffer = 0;
      if (mantleTarget) {
        this.mantle = { from: this.position.clone(), to: mantleTarget, elapsed: 0, duration: 0.32 };
        this.velocity.set(0, 0, 0);
        this.options.onToast('PUXADA! Subindo pela beirada.');
      } else {
        // Sem uma borda livre para içar o corpo, o salto de parede precisa
        // afastar o jogador da rocha e dar altura suficiente para procurar
        // outro apoio — não lançá-lo na direção arbitrária da câmera.
        this.velocity.copy(this.climbNormal).multiplyScalar(2.25);
        this.velocity.addScaledVector(forward, 0.45);
        const gripJumpPower = this.stamina >= 45 ? 7.05 : 6.35;
        this.velocity.y = gripJumpPower;
        this.velocity.addScaledVector(this.climbNormal, 0.28);
        this.position.addScaledVector(this.climbNormal, 0.2);
        this.position.y += 0.22;
        this.options.onToast('IMPULSO DE PAREDE · procure outro apoio!');
      }
    }

    if (this.mantle) {
      this.mantle.elapsed += dt;
      const t = THREE.MathUtils.clamp(this.mantle.elapsed / this.mantle.duration, 0, 1);
      const eased = t * t * (3 - 2 * t);
      this.position.lerpVectors(this.mantle.from, this.mantle.to, eased);
      // Pequeno arco vertical dá espaço visual ao corpo ao passar pela quina,
      // sem alterar os pontos inicial/final nem atravessar a plataforma no fim.
      this.position.y += Math.sin(Math.PI * t) * 0.24;
      this.velocity.set(0, 0, 0);
      this.climbing = false;
      this.grounded = t >= 1;
      if (t >= 1) this.mantle = null;
    } else if (holdingEdge && (hit || this.climbing) && this.stamina > 1 && !this.jumpQueued) {
      const wasClimbing = this.climbing;
      if (!wasClimbing) { this.options.onToast('AGARRADO! Puxe para cima.'); this.playTone(240, 0.09); }
      this.climbing = true;
      if (hit) {
        const targetNormal = hit.face ? this.hitWorldNormal(hit) : forward.clone().negate();
        const targetWallPoint = hit.point.clone().addScaledVector(targetNormal, 0.62);
        if (wasClimbing) {
          // Suaviza a troca entre faces e quinas para a pegada não dar trancos.
          const gripBlend = 1 - Math.exp(-10 * dt);
          this.climbNormal.lerp(targetNormal, gripBlend).normalize();
          this.climbWallPoint.lerp(targetWallPoint, gripBlend);
        } else {
          this.climbNormal.copy(targetNormal);
          this.climbWallPoint.copy(targetWallPoint);
        }
      }
      // Zona morta subcentimétrica: pequenas variações do raycast não vibram o corpo.
      const anchorDx = this.climbWallPoint.x - this.position.x;
      const anchorDz = this.climbWallPoint.z - this.position.z;
      if (Math.hypot(anchorDx, anchorDz) > 0.035) {
        const anchorBlend = 1 - Math.exp(-9.5 * dt);
        this.position.x += anchorDx * anchorBlend;
        this.position.z += anchorDz * anchorBlend;
      }

      // Escalada com apoio validado: o jogador pode contornar a face, mas não
      // continua avançando lateralmente quando já passou da borda da superfície.
      const climbUp = THREE.MathUtils.clamp((this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) - this.touchMoveY, -1, 1);
      const climbSide = THREE.MathUtils.clamp((this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + this.touchMoveX, -1, 1);
      const wallTangent = new THREE.Vector3(-this.climbNormal.z, 0, this.climbNormal.x).normalize();
      const previousClimbPosition = this.position.clone();
      this.position.y += climbUp * 2.85 * dt;
      this.position.addScaledVector(wallTangent, climbSide * 2.05 * dt);
      this.raycaster.set(this.position, this.climbNormal.clone().negate());
      this.raycaster.far = 1.85;
      const supportHit = this.raycaster.intersectObjects(this.climbables, false)[0];
      if (supportHit) {
        const supportNormal = supportHit.face ? this.hitWorldNormal(supportHit) : this.climbNormal;
        const supportBlend = 1 - Math.exp(-7.5 * dt);
        this.climbNormal.lerp(supportNormal, supportBlend).normalize();
        const supportPoint = supportHit.point.clone().addScaledVector(this.climbNormal, 0.62);
        this.climbWallPoint.lerp(supportPoint, supportBlend);
        const supportDx = this.climbWallPoint.x - this.position.x;
        const supportDz = this.climbWallPoint.z - this.position.z;
        if (Math.hypot(supportDx, supportDz) > 0.035) {
          const correction = 1 - Math.exp(-8.5 * dt);
          this.position.x += supportDx * correction;
          this.position.z += supportDz * correction;
        }
      } else {
        // Sem parede alcançável, cancela o passo lateral/vertical em vez de deixar
        // o personagem "escalar o ar" na quina.
        this.position.copy(previousClimbPosition);
      }
      this.velocity.set(0, 0, 0);
      const climbingInput = Math.abs(climbUp) + Math.abs(climbSide);
      this.stamina = Math.max(0, this.stamina - (climbingInput > 0.08 ? 20 : 5) * dt);
    } else {
      if (this.climbing) {
        // Perder a pegada deve provocar uma queda legível para fora da parede,
        // nunca um impulso automático para cima.
        this.velocity.addScaledVector(this.climbNormal, 1.35);
        this.velocity.y = Math.min(this.velocity.y, -1.9);
        this.options.onToast(this.stamina <= 1 ? 'FÔLEGO ESGOTADO · você perdeu a pegada!' : 'PEGADA SOLTA · agarre novamente!');
        this.playTone(105, 0.09);
      }
      this.climbing = false;
      const wantsToSprint = wish.lengthSq() > 0.02 && sprinting && this.stamina > 4;
      // A corrida ganha velocidade progressivamente, em vez de trocar de marcha
      // instantaneamente. Ao soltar o botão, o personagem desacelera com controle.
      this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, wantsToSprint ? 1 : 0, wantsToSprint ? 5.5 : 8.5, dt);
      if (this.sprintBlend > 0.02) this.stamina = Math.max(0, this.stamina - 10 * this.sprintBlend * dt);
      else if (this.grounded || this.beacons.some(beacon => this.position.distanceTo(beacon.position) < 3.8)) this.stamina = Math.min(100, this.stamina + 23 * dt);
      else this.stamina = Math.min(100, this.stamina + 8 * dt);
      if (!wallJump) {
        // Aceleração separada no chão e no ar: controle responsivo sem sensação de gelo.
        const onGround = this.grounded;
        const speed = 6.0 + 2.35 * this.sprintBlend;
        const acceleration = onGround ? 15 + this.sprintBlend * 3 : 5.5 + this.sprintBlend * 1.2;
        const targetX = wish.x * speed;
        const targetZ = wish.z * speed;
        this.velocity.x = THREE.MathUtils.damp(this.velocity.x, targetX, acceleration, dt);
        this.velocity.z = THREE.MathUtils.damp(this.velocity.z, targetZ, acceleration, dt);
        if (wish.lengthSq() < 0.002 && onGround) {
          this.velocity.x = THREE.MathUtils.damp(this.velocity.x, 0, 20, dt);
          this.velocity.z = THREE.MathUtils.damp(this.velocity.z, 0, 20, dt);
        }
        if (this.jumpBuffer > 0 && (this.grounded || this.coyoteTimer > 0)) {
          // Salto mais previsível, com buffer e coyote time reais.
          const jumpPower = this.stamina >= 8 ? 7.8 : 6.4;
          this.stamina = Math.max(0, this.stamina - 7);
          this.velocity.y = jumpPower;
          this.grounded = false; this.coyoteTimer = 0; this.jumpBuffer = 0;
          this.playTone(180, 0.07);
        }
      }
      this.velocity.y -= 18 * dt;
      this.position.addScaledVector(this.velocity, dt);
      this.resolveHorizontalCollision();
      if (this.grounded && Math.hypot(this.velocity.x, this.velocity.z) > 1.0 && this.elapsed - this.lastStepSound > 0.38) {
        this.lastStepSound = this.elapsed; this.playTone(92, 0.045);
      }

      // Land on the top faces of ledges and checkpoint platforms; falling off still matters.
      this.grounded = false;
      if (this.velocity.y <= 0) {
        this.floorRaycaster.set(this.position, new THREE.Vector3(0, -1, 0));
        this.floorRaycaster.far = 2.05;
        const floorHit = this.floorRaycaster.intersectObjects(this.walkables, false)
          .find(candidate => candidate.face && candidate.face.normal.clone().transformDirection(candidate.object.matrixWorld).y > 0.65);
        if (floorHit && this.position.y - floorHit.point.y <= 2.15) {
          const fallSpeed = Math.abs(this.velocity.y);
          const fallDistance = Math.max(0, this.fallStartY - floorHit.point.y);
          this.position.y = floorHit.point.y + 1.7;
          this.velocity.y = 0;
          this.grounded = true;
          if (fallSpeed > 8.5) {
            this.options.onToast('POUSO PESADO · cuidado com as quedas!');
            this.cameraShake = THREE.MathUtils.clamp(0.08 + fallDistance * 0.025 + fallSpeed * 0.008, 0.1, 0.42);
            this.playTone(72, 0.12);
          }
        }
      }
    }

    this.jumpQueued = false;
    if (this.position.y < 0.92 && this.position.z > 1) {
      this.position.y = 1.55; this.velocity.y = 0; this.grounded = true;
    }
    if (this.position.y < -12 || this.fallen) {
      this.fallen = true;
      this.velocity.set(0,0,0);
      this.options.onHint('Você caiu! Voltando ao último checkpoint…');
      this.position.lerp(this.checkpoint, Math.min(1, dt * 2.2));
      if (this.position.distanceTo(this.checkpoint) < 0.25) {
        this.fallen = false; this.options.onToast('De volta à trilha!');
      }
    }

    for (const beacon of this.beacons) {
      const distance = this.position.distanceTo(beacon.position);
      if (!beacon.lit && distance < 2.15 && this.grounded) {
        beacon.lit = true;
        (beacon.mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xffa936);
        (beacon.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.35;
        beacon.light.intensity = 2.0;
        beacon.pulse = 1;
        this.stamina = Math.min(100, this.stamina + 38);
        this.checkpoint.copy(beacon.position).add(new THREE.Vector3(0, 1.7, 0));
        const lit = this.beacons.filter(item => item.lit).length;
        this.options.onBeacon(lit, this.beacons.length);
        this.options.onCheckpoint(`FAROL ${String(lit).padStart(2,'0')} ACESO · PRÓXIMA TRILHA ILUMINADA`);
        this.options.onToast('FAROL DE PEDRA ACESO · +FÔLEGO');
        this.playTone(520, 0.22);
      }
    }
    if (!this.won && this.beacons.every(beacon => beacon.lit) && this.grounded && this.position.y > 19.5 && this.position.z < -25 && Math.abs(this.position.x) < 3.5) {
      this.won = true; this.options.onVictory(this.elapsed);
      this.options.onToast('ECO DO PICO · EXPEDIÇÃO CONCLUÍDA!');
    }
    if (this.cameraMode === 'first') {
      this.camera.position.copy(this.position);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    } else {
      const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const target = this.position.clone().add(new THREE.Vector3(0, -0.45, 0));
      const desired = this.position.clone().addScaledVector(back, 4.2).add(new THREE.Vector3(0, 1.35 + Math.sin(this.pitch) * 1.2, 0));
      const cameraOffset = desired.clone().sub(target);
      const cameraDistance = cameraOffset.length();
      cameraOffset.normalize();
      // Quatro raios curtos em torno do eixo central aproximam o volume da câmera
      // e evitam que a visão atravesse quinas ou paredes em terceira pessoa.
      const cameraRight = new THREE.Vector3().crossVectors(cameraOffset, new THREE.Vector3(0, 1, 0)).normalize();
      const cameraUp = new THREE.Vector3().crossVectors(cameraRight, cameraOffset).normalize();
      const probeOffsets = [
        new THREE.Vector3(),
        cameraRight.clone().multiplyScalar(0.22),
        cameraRight.clone().multiplyScalar(-0.22),
        cameraUp.clone().multiplyScalar(0.18)
      ];
      let safeDistance = cameraDistance;
      for (const offset of probeOffsets) {
        this.raycaster.set(target.clone().add(offset), cameraOffset);
        this.raycaster.far = cameraDistance;
        const obstruction = this.raycaster.intersectObjects(this.cameraObstacles, false)[0];
        if (obstruction) safeDistance = Math.min(safeDistance, obstruction.distance - 0.32);
      }
      safeDistance = THREE.MathUtils.clamp(safeDistance, 0.72, cameraDistance);
      const cameraPosition = target.clone().addScaledVector(cameraOffset, safeDistance);
      this.camera.position.lerp(cameraPosition, 1 - Math.exp(-dt * 13.5));
      this.camera.lookAt(target);
      this.localAvatar.position.set(this.position.x, this.position.y - 1.7, this.position.z);
      this.localAvatar.rotation.y = this.yaw;
      this.localAvatar.rotation.z = this.fallen ? 1.2 : 0;
    }
    // Impacto curto de câmera ao aterrissar: comunica peso sem tremer continuamente.
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.35);
      const trauma = this.cameraShake * this.cameraShake;
      this.camera.position.x += Math.sin(this.elapsed * 31) * trauma * 0.045;
      this.camera.position.y += Math.abs(Math.cos(this.elapsed * 27)) * trauma * 0.055;
      this.camera.rotation.z += Math.sin(this.elapsed * 22) * trauma * 0.012;
    }
    this.options.onStamina(this.stamina);
    const touchDevice = navigator.maxTouchPoints > 0;
    const hint = this.climbing
      ? (touchDevice ? 'AGARRADO · joystick move · PULAR para impulsionar' : 'AGARRADO · WASD move · Espaço para impulsionar')
      : this.grabCandidate
        ? 'BEIRADA AO ALCANCE · AGARRE PARA SEGURAR'
        : (touchDevice ? 'Joystick move · arraste para olhar · CORRER acelera' : 'WASD mover · Mouse olhar · E agarrar · Espaço saltar');
    if (hint !== this.lastHint) { this.lastHint = hint; this.options.onHint(hint); }

    this.network.update({
      x: this.position.x, y: this.position.y, z: this.position.z,
      yaw: this.yaw, pitch: this.pitch, climbing: this.climbing, fallen: this.fallen
    });
  }

  private animate = () => {
    if (!this.running || this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.04);
    this.update(dt);
    if (this.cameraMode === 'third') {
      const motion = performance.now() * 0.009;
      const climbEffort = this.climbing
        ? Math.min(1, Math.abs((this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) - this.touchMoveY)
          + Math.abs((this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + this.touchMoveX))
        : 0;
      const walkEffort = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 5.2);
      const stride = climbEffort * 0.78 + walkEffort * 0.42;
      this.localLegs.forEach((leg, index) => {
        const phase = motion + (index === 0 ? Math.PI : 0);
        leg.rotation.x = Math.sin(phase) * (this.climbing ? 0.34 : stride * 0.78);
        leg.rotation.z = 0;
      });
      this.localArms.forEach((arm, index) => {
        const phase = motion + (index === 0 ? Math.PI : 0);
        // Na corrida os braços contrabalançam as pernas; agarrado, alternam puxadas.
        arm.rotation.x = this.climbing
          ? -0.72 - Math.max(0.12, climbEffort) * (0.24 + Math.max(0, Math.sin(phase)) * 0.48)
          : -Math.sin(phase) * stride * 0.82;
        arm.rotation.z = (index === 0 ? 1 : -1) * (this.climbing ? 0.28 : 0.08);
      });
      this.localAvatar.position.y = this.position.y - 1.7 + (this.grounded && !this.climbing ? Math.abs(Math.sin(motion * 2)) * stride * 0.035 : 0);
      this.localAvatar.rotation.z = this.fallen ? 1.2 : this.climbing ? Math.sin(motion * 1.5) * 0.08 * climbEffort : 0;
    }
    for (const remote of this.remotes.values()) {
      const travel = remote.root.position.distanceTo(remote.target);
      const moving = Math.min(1, travel / Math.max(0.001, dt * 5));
      remote.root.position.lerp(remote.target, Math.min(1, dt * 12));
      remote.root.rotation.y = remote.yaw;
      remote.name.position.copy(remote.root.position).add(new THREE.Vector3(0,2.15,0));
      const motion = performance.now() * 0.009 + remote.yaw;
      const climbing = Boolean(remote.root.userData.climbing);
      const wobble = climbing && moving > 0.08 ? Math.sin(motion * 1.7) * 0.12 : 0;
      remote.root.rotation.z = remote.root.userData.fallen ? 1.35 : wobble;
      const stride = moving * (climbing ? 0.78 : 0.42);
      remote.limbs.forEach((limb, index) => {
        const swing = Math.sin(motion + (index % 2 ? Math.PI : 0)) * stride;
        limb.rotation.x = swing;
        if (index % 2 === 0) limb.rotation.z = (index < 2 ? -1 : 1) * (climbing ? 0.78 : 0.08) * Math.max(0.15, moving);
      });
    }
    // Faróis acesos respiram suavemente; o pulso inicial destaca a ativação do checkpoint.
    for (const beacon of this.beacons) {
      if (!beacon.lit) continue;
      beacon.pulse = Math.max(0, beacon.pulse - dt * 1.7);
      beacon.light.intensity = 1.55 + Math.sin(this.elapsed * 2.2) * 0.18 + beacon.pulse * 1.25;
      (beacon.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 + beacon.pulse * 1.1;
    }
    if (this.particlePositions && this.ambientParticles) {
      for (let i = 0; i < this.particlePositions.length; i += 3) {
        this.particlePositions[i] += Math.sin(this.elapsed * 0.32 + i) * dt * 0.12 + dt * 0.16;
        this.particlePositions[i + 1] -= dt * (0.18 + (i % 5) * 0.012);
        this.particlePositions[i + 2] += dt * 0.08;
        if (this.particlePositions[i + 1] < 0.5) {
          this.particlePositions[i] = (Math.random() - 0.5) * 42;
          this.particlePositions[i + 1] = 25 + Math.random() * 8;
          this.particlePositions[i + 2] = -35 + Math.random() * 52;
        }
      }
      (this.ambientParticles.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
    if (this.fpsVisible) {
      this.fpsFrames++;
      this.fpsElapsed += dt;
      if (this.fpsElapsed >= 0.5 && this.fpsWidget) {
        const fps = Math.round(this.fpsFrames / this.fpsElapsed);
        this.fpsWidget.textContent = 'FPS · ' + fps + ' · ' + this.renderer.info.render.calls + ' CALLS';
        this.fpsFrames = 0;
        this.fpsElapsed = 0;
      }
    }
  };

  dispose() {
    this.disposed = true; this.running = false; cancelAnimationFrame(this.frame);
    this.network.dispose();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    window.removeEventListener('mouseup', this.mouseUp);
    window.removeEventListener('mousemove', this.mouseMove);
    document.removeEventListener('pointerlockchange', this.pointerLockChanged);
    this.renderer.domElement.removeEventListener('click', this.requestPointer);
    this.renderer.domElement.removeEventListener('contextmenu', this.preventMenu);
    this.renderer.domElement.removeEventListener('mousedown', this.mouseDown);
    this.renderer.domElement.removeEventListener('touchstart', this.touchStart);
    this.renderer.domElement.removeEventListener('touchmove', this.touchMove);
    this.renderer.domElement.removeEventListener('touchend', this.touchEnd);
    this.renderer.domElement.removeEventListener('touchcancel', this.touchEnd);
    this.fpsWidget?.remove();
    this.windOscillator?.stop();
    this.audioContext?.close();
    this.renderer.dispose();
    this.options.container.innerHTML = '';
  }
}