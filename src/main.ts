import './style.css';
import * as THREE from 'three';
import { GUI } from 'lil-gui';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import { ProjectionGenerator, PlanarIntersectionGenerator } from 'three-edge-projection';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { 
  createIcons, 
  Folder, 
  FolderOpen, 
  Download, 
  Move, 
  Rotate3d, 
  Scaling, 
  Magnet, 
  Box, 
  Scissors, 
  Maximize, 
  ArrowDown,
  ArrowUp,
  Square,
  Layers,
  ChevronLeft,
  ChevronRight,
  RotateCw, 
  RotateCcw,
  Ruler, 
  Settings, 
  UploadCloud, 
  Home,
  Compass
} from 'lucide';

// --- CONFIG & STATE ---
const params = {
  displayModel: true,
  displayHiddenEdges: false,
  includeIntersectionEdges: true,
  angleThreshold: 50,
  projectionAxis: 'XZ' as 'XZ' | 'XY' | 'ZY',
  edgeColor: '#ffffff',
  hiddenEdgeColor: '#4facfe',
  modelOpacity: 0.15,
  regenerate: () => startProjectionTask(),
  // Planar Intersection
  displayPlanarIntersection: false,
  planePosition: 0,
  planarColor: '#ff0000',
  exportLayers: 'All (XZ)', 
  intersectionSource: 'Planar Tool', // Options: 'Planar Tool', 'Algorithm'
  rotateX90: () => {
    modelGroup.rotateX(Math.PI / 2);
    modelGroup.updateMatrixWorld(true);
    startProjectionTask();
    updatePlanarIntersection();
  },
  rotateY90: () => {
    modelGroup.rotateY(Math.PI / 2);
    modelGroup.updateMatrixWorld(true);
    startProjectionTask();
    updatePlanarIntersection();
  },
  rotateZ90: () => {
    modelGroup.rotateZ(Math.PI / 2);
    modelGroup.updateMatrixWorld(true);
    startProjectionTask();
    updatePlanarIntersection();
  },
  resetModel: () => {
    modelGroup.quaternion.set(0, 0, 0, 1);
    modelGroup.updateMatrixWorld(true);
    startProjectionTask();
    updatePlanarIntersection();
  },
  cameraMode: 'Perspective',
  gridVisible: true,
  snapEnabled: false,
  snapTranslation: 0.1,
  snapRotation: Math.PI / 12,
  measurementMode: false,
};

let orthoCamera: THREE.OrthographicCamera;
let activeCamera: THREE.Camera;
let gridHelper: THREE.GridHelper;
let axesHelper: THREE.AxesHelper;
let labelRenderer: CSS2DRenderer;

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let controls: OrbitControls;
let modelGroup: THREE.Group;
let currentModel: THREE.Object3D | null = null;
let visibleEdges: THREE.LineSegments;
let hiddenEdges: THREE.LineSegments;
let planarEdges: THREE.LineSegments;
let intersectionPlane: THREE.Mesh;
let measurementLine: THREE.Line;
let measurementPoints: THREE.Vector3[] = [];
let measurementLabels: CSS2DObject[] = [];
let gui: GUI;
let raycaster: THREE.Raycaster;
let mouse: THREE.Vector2;
let mergedBVH: MeshBVH | null = null;
let projectionTask: any = null;
let statusEl: HTMLElement | null;
let modelInfoEl: HTMLElement | null;
let transformControl: TransformControls;
let currentTransformTarget: 'model' | 'plane' = 'model';
let dracoLoader: DRACOLoader | null = null;
let lastFrameTime = performance.now();
let frameCount = 0;

// --- INITIALIZATION ---
async function init() {
  // Initialize icons
  try {
    createIcons({
      icons: {
        Folder,
        FolderOpen,
        Download,
        Move,
        Rotate3d,
        Scaling,
        Magnet,
        Box,
        Scissors,
        Maximize,
        ArrowDown,
        ArrowUp,
        Square,
        Layers,
        ChevronLeft,
        ChevronRight,
        RotateCw,
        RotateCcw,
        Ruler,
        Settings,
        UploadCloud,
        Home,
        Compass
      }
    });
  } catch (err) {
    console.warn('Lucide icons failed to load:', err);
  }

  statusEl = document.getElementById('status-text');
  modelInfoEl = document.getElementById('model-info');
  const canvas = document.getElementById('main-canvas') as HTMLCanvasElement;

  // Renderer
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true
  });
  renderer.setPixelRatio(window.devicePixelRatio);
  
  const container = canvas.parentElement as HTMLElement;
  const width = container.clientWidth;
  const height = container.clientHeight;
  
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);

  // Label Renderer
  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(width, height);
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.top = '0px';
  labelRenderer.domElement.style.pointerEvents = 'none';
  container.appendChild(labelRenderer.domElement);

  // Scene
  scene = new THREE.Scene();

  // Camera
  camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000);
  camera.position.set(8, 8, 8);
  
  const aspect = width / height;
  const d = 10;
  orthoCamera = new THREE.OrthographicCamera(-d * aspect, d * aspect, d, -d, 0.1, 2000);
  orthoCamera.position.set(8, 8, 8);
  
  activeCamera = camera;

  // Controls
  controls = new OrbitControls(activeCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.saveState(); // Save initial state for reset

  // Raycaster
  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  // Lights
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
  dirLight.position.set(5, 10, 7);
  scene.add(dirLight);

  // Helpers
  gridHelper = new THREE.GridHelper(20, 20, 0x444444, 0x222222);
  scene.add(gridHelper);

  axesHelper = new THREE.AxesHelper(5);
  scene.add(axesHelper);

  // Groups
  modelGroup = new THREE.Group();
  scene.add(modelGroup);

  // Edge Projections
  visibleEdges = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: params.edgeColor, depthWrite: false, transparent: true })
  );
  
  hiddenEdges = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: params.hiddenEdgeColor, depthWrite: false, transparent: true, opacity: 0.25 })
  );
  hiddenEdges.renderOrder = -1;
  hiddenEdges.visible = false;

  planarEdges = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: params.planarColor, linewidth: 2 })
  );

  scene.add(visibleEdges, hiddenEdges, planarEdges);

  // Planar Intersection Display
  intersectionPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
  );
  intersectionPlane.rotation.x = -Math.PI / 2;
  intersectionPlane.visible = false;
  
  scene.add(intersectionPlane);

  // Measurement Line
  measurementLine = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xffff00, depthTest: false })
  );
  measurementLine.frustumCulled = false;
  measurementLine.visible = false;
  scene.add(measurementLine);

  // Transform Controls
  try {
    transformControl = new TransformControls(camera, renderer.domElement);
    transformControl.addEventListener('change', () => {
      if (transformControl.object === modelGroup) {
        startProjectionTask();
        updatePlanarIntersection();
      } else if (transformControl.object === intersectionPlane) {
        updatePlanarIntersectionFromMesh();
      }
    });

    transformControl.setTranslationSnap(params.snapTranslation);
    transformControl.setRotationSnap(params.snapRotation);
    transformControl.setTranslationSnap(null);
    transformControl.setRotationSnap(null);
    
    transformControl.addEventListener('dragging-changed', (event) => {
      controls.enabled = !event.value;
    });
    
    // In Three.js r184+, we add the HELPER to the scene, not the control itself
    scene.add(transformControl.getHelper());
    transformControl.attach(modelGroup);
  } catch (e) {
    console.error('Failed to initialize TransformControls:', e);
  }

  setupUI();
  setupInteractions();

  // Load Initial Model
  await loadModel('https://raw.githubusercontent.com/gkjohnson/3d-demo-data/main/models/nasa-m2020/Perseverance.glb', 'Rover');

  // Fade out loading
  const loading = document.getElementById('loading');
  if (loading) {
    loading.style.opacity = '0';
    setTimeout(() => loading.style.display = 'none', 800);
  }

  animate();
}

function setupUI() {
  gui = new GUI({ 
    container: document.getElementById('gui-container') as HTMLElement,
    title: 'Projection Settings'
  });
  
  const folderDisplay = gui.addFolder('Display');
  folderDisplay.add(params, 'displayModel').name('Show Model').onChange(val => {
    if (currentModel) currentModel.visible = val;
  });
  folderDisplay.add(params, 'displayHiddenEdges').name('Hidden Edges').onChange(val => {
    hiddenEdges.visible = val;
  });
  folderDisplay.add(params, 'modelOpacity', 0, 1).name('Opacity').onChange(val => updateModelOpacity(val));
  folderDisplay.add(params, 'cameraMode', ['Perspective', 'Orthographic']).name('Camera').onChange(val => {
    setCameraMode(val);
  });
  folderDisplay.add(params, 'gridVisible').name('Show Grid').onChange(val => {
    gridHelper.visible = val;
    axesHelper.visible = val;
  });
  const folderEdges = gui.addFolder('Algorithm');
  folderEdges.add(params, 'angleThreshold', 0, 90).name('Angle').onFinishChange(() => startProjectionTask());
  folderEdges.add(params, 'includeIntersectionEdges').name('Intersections').onChange(() => startProjectionTask());
  folderEdges.add(params, 'projectionAxis', ['XZ', 'XY', 'ZY']).name('Projection Axis').onChange(() => {
    updateProjectionUI();
    startProjectionTask();
  });
  folderEdges.addColor(params, 'edgeColor').name('Visible Color').onChange(val => {
    (visibleEdges.material as THREE.LineBasicMaterial).color.set(val);
  });
  folderEdges.addColor(params, 'hiddenEdgeColor').name('Hidden Color').onChange(val => {
    (hiddenEdges.material as THREE.LineBasicMaterial).color.set(val);
  });

  const folderPlanar = gui.addFolder('Planar Intersection');
  folderPlanar.add(params, 'displayPlanarIntersection').name('Enable').onChange(val => {
    planarEdges.visible = val;
    intersectionPlane.visible = val;
    if (val) updatePlanarIntersection();
  });
  folderPlanar.add(params, 'planePosition', -5, 5).name('Height').onChange(() => updatePlanarIntersection());
  folderPlanar.addColor(params, 'planarColor').name('Color').onChange(val => {
    (planarEdges.material as THREE.LineBasicMaterial).color.set(val);
  });

  const folderExport = gui.addFolder('Export SVG');
  folderExport.add(params, 'exportLayers', [
    'Visible Only', 
    'Hidden Only', 
    'Planar Only', 
    'Visible + Hidden', 
    'All (XZ)', 
    'All (XY)', 
    'All (ZY)'
  ]).name('Mode');
  folderExport.add(params, 'intersectionSource', ['Planar Tool', 'Algorithm']).name('Intersection Src');
  folderExport.add({ export: () => exportToSVG() }, 'export').name('Download SVG');
  folderExport.open();

  gui.add(params, 'regenerate').name('Regenerate');
}

function updateProjectionUI() {
  ['xz', 'xy', 'zy'].forEach(axis => {
    const btn = document.getElementById(`tool-proj-${axis}`);
    if (btn) {
      if (params.projectionAxis.toLowerCase() === axis) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    }
  });
  gui?.controllers.forEach(c => {
    if (c.property === 'projectionAxis') c.updateDisplay();
  });
}

function setupInteractions() {
  // Toolbar Buttons
  document.getElementById('tool-rotate-x')?.addEventListener('click', () => params.rotateX90());
  document.getElementById('tool-rotate-y')?.addEventListener('click', () => params.rotateY90());
  document.getElementById('tool-rotate-z')?.addEventListener('click', () => params.rotateZ90());
  document.getElementById('tool-reset-model')?.addEventListener('click', () => params.resetModel());
  
  // Projection Axis Toggles
  document.getElementById('tool-proj-xz')?.addEventListener('click', () => {
    params.projectionAxis = 'XZ';
    snapCameraToAxis('XZ');
    updateProjectionUI();
    startProjectionTask();
  });
  document.getElementById('tool-proj-xy')?.addEventListener('click', () => {
    params.projectionAxis = 'XY';
    snapCameraToAxis('XY');
    updateProjectionUI();
    startProjectionTask();
  });
  document.getElementById('tool-proj-zy')?.addEventListener('click', () => {
    params.projectionAxis = 'ZY';
    snapCameraToAxis('ZY');
    updateProjectionUI();
    startProjectionTask();
  });

function snapCameraToAxis(axis: string) {
  const dist = 10;
  if (axis === 'XZ') {
    // Top View
    camera.position.set(0, dist, 0);
    camera.up.set(0, 0, -1);
  } else if (axis === 'XY') {
    // Front View
    camera.position.set(0, 0, dist);
    camera.up.set(0, 1, 0);
  } else if (axis === 'ZY') {
    // Side View
    camera.position.set(dist, 0, 0);
    camera.up.set(0, 1, 0);
  }
  controls.target.set(0, 0, 0);
  controls.update();
}
  
  const setView = (x: number, y: number, z: number, ux: number, uy: number, uz: number) => {
    camera.position.set(x, y, z);
    camera.up.set(ux, uy, uz);
    controls.target.set(0, 0, 0);
    controls.update();
  };

  document.getElementById('tool-view-top')?.addEventListener('click', () => setView(0, 15, 0, 0, 0, -1));
  document.getElementById('tool-view-bottom')?.addEventListener('click', () => setView(0, -15, 0, 0, 0, 1));
  document.getElementById('tool-view-front')?.addEventListener('click', () => setView(0, 0, 15, 0, 1, 0));
  document.getElementById('tool-view-back')?.addEventListener('click', () => setView(0, 0, -15, 0, 1, 0));
  document.getElementById('tool-view-left')?.addEventListener('click', () => setView(-15, 0, 0, 0, 1, 0));
  document.getElementById('tool-view-right')?.addEventListener('click', () => setView(15, 0, 0, 0, 1, 0));

  document.getElementById('tool-center')?.addEventListener('click', () => {
    controls.reset();
  });

  document.getElementById('tool-toggle-settings')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement;
    const panel = document.getElementById('settings');
    btn.classList.toggle('active');
    panel?.classList.toggle('hidden');
  });

  document.getElementById('tool-home-view')?.addEventListener('click', () => {
    setView(10, 10, 10, 0, 1, 0);
  });

  // Open Button
  const uploadInput = document.createElement('input');
  uploadInput.type = 'file';
  uploadInput.accept = '.glb,.gltf';
  uploadInput.style.display = 'none';
  uploadInput.onchange = (e: any) => {
    const file = e.target.files[0];
    if (file) handleFile(file);
  };
  document.body.appendChild(uploadInput);
  document.getElementById('btn-open')?.addEventListener('click', () => uploadInput.click());

  // Export Button
  document.getElementById('btn-export')?.addEventListener('click', () => exportToSVG());

  // Drag and Drop
  const dropZone = document.getElementById('drop-zone');
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone?.classList.add('active');
  });

  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) {
      dropZone?.classList.remove('active');
    }
  });

  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone?.classList.remove('active');
    const file = e.dataTransfer?.files[0];
    if (file) handleFile(file);
  });

  // Gizmo Mode Switches
  const modeButtons = {
    translate: document.getElementById('tool-mode-translate'),
    rotate: document.getElementById('tool-mode-rotate'),
    scale: document.getElementById('tool-mode-scale')
  };

  Object.entries(modeButtons).forEach(([mode, btn]) => {
    btn?.addEventListener('click', () => {
      transformControl.setMode(mode as any);
      Object.values(modeButtons).forEach(b => b?.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Ruler Button
  const toolRuler = document.getElementById('tool-ruler');
  toolRuler?.addEventListener('click', () => {
    params.measurementMode = !params.measurementMode;
    toolRuler.classList.toggle('active', params.measurementMode);
    
    if (!params.measurementMode) {
      clearMeasurements();
    } else {
      updateStatus('Measurement Mode: Click on model');
    }
  });

  // Snapping UI
  const toolSnap = document.getElementById('tool-snap');
  toolSnap?.addEventListener('click', () => {
    params.snapEnabled = !params.snapEnabled;
    toolSnap.classList.toggle('active', params.snapEnabled);
    if (params.snapEnabled) {
      transformControl.setTranslationSnap(params.snapTranslation);
      transformControl.setRotationSnap(params.snapRotation);
    } else {
      transformControl.setTranslationSnap(null);
      transformControl.setRotationSnap(null);
    }
  });

  // Gizmo Target Switches
  const targetButtons = {
    model: document.getElementById('tool-target-model'),
    plane: document.getElementById('tool-target-plane')
  };

  Object.entries(targetButtons).forEach(([target, btn]) => {
    btn?.addEventListener('click', () => {
      currentTransformTarget = target as any;
      Object.values(targetButtons).forEach(b => b?.classList.remove('active'));
      btn.classList.add('active');
      
      if (target === 'model') {
        transformControl.attach(modelGroup);
      } else {
        transformControl.attach(intersectionPlane);
        // Ensure plane is visible when editing it
        params.displayPlanarIntersection = true;
        planarEdges.visible = true;
        intersectionPlane.visible = true;
        updatePlanarIntersectionFromMesh();
        
        // Sync GUI
        gui.controllersRecursive().forEach(c => c.updateDisplay());
      }
    });
  });

  window.addEventListener('resize', onWindowResize);

  // View Cube Logic
  const viewCubeElements = document.querySelectorAll('.cube-face, .cube-edge, .cube-corner');

  viewCubeElements.forEach(el => {
    el.addEventListener('click', () => {
      const view = (el as HTMLElement).dataset.view;
      const dist = 8;
      const targetPos = new THREE.Vector3();
      
      switch(view) {
        // Faces
        case 'top': targetPos.set(0, dist, 0); break;
        case 'bottom': targetPos.set(0, -dist, 0); break;
        case 'front': targetPos.set(0, 0, dist); break;
        case 'back': targetPos.set(0, 0, -dist); break;
        case 'left': targetPos.set(-dist, 0, 0); break;
        case 'right': targetPos.set(dist, 0, 0); break;

        // Edges
        case 'top-front': targetPos.set(0, dist, dist); break;
        case 'top-back': targetPos.set(0, dist, -dist); break;
        case 'top-left': targetPos.set(-dist, dist, 0); break;
        case 'top-right': targetPos.set(dist, dist, 0); break;
        case 'bottom-front': targetPos.set(0, -dist, dist); break;
        case 'bottom-back': targetPos.set(0, -dist, -dist); break;
        case 'bottom-left': targetPos.set(-dist, -dist, 0); break;
        case 'bottom-right': targetPos.set(dist, -dist, 0); break;
        case 'front-left': targetPos.set(-dist, 0, dist); break;
        case 'front-right': targetPos.set(dist, 0, dist); break;
        case 'back-left': targetPos.set(-dist, 0, -dist); break;
        case 'back-right': targetPos.set(dist, 0, -dist); break;

        // Corners
        case 'top-front-left': targetPos.set(-dist, dist, dist); break;
        case 'top-front-right': targetPos.set(dist, dist, dist); break;
        case 'top-back-left': targetPos.set(-dist, dist, -dist); break;
        case 'top-back-right': targetPos.set(dist, dist, -dist); break;
        case 'bottom-front-left': targetPos.set(-dist, -dist, dist); break;
        case 'bottom-front-right': targetPos.set(dist, -dist, dist); break;
        case 'bottom-back-left': targetPos.set(-dist, -dist, -dist); break;
        case 'bottom-back-right': targetPos.set(dist, -dist, -dist); break;
      }
      
      // Normalize to distance
      targetPos.normalize().multiplyScalar(dist);
      transitionCamera(activeCamera.position.clone(), targetPos);
    });
  });
 
  document.getElementById('view-cube-home')?.addEventListener('click', () => {
    controls.reset();
  });

  // Toggle ViewCube Button
  const btnToggleVC = document.getElementById('tool-toggle-viewcube');
  const viewCubeWindow = document.querySelector('.view-cube-window');
  btnToggleVC?.addEventListener('click', () => {
    btnToggleVC.classList.toggle('active');
    viewCubeWindow?.classList.toggle('hidden');
  });



  // Generic Draggable Window Function
  function makeDraggable(windowEl: HTMLElement, headerEl: HTMLElement) {
    let isDragging = false;
    let startX: number, startY: number;
    let initialX: number, initialY: number;

    headerEl.addEventListener('mousedown', (e) => {
      // Don't drag if clicking buttons inside header
      if ((e.target as HTMLElement).closest('button')) return;
      
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = windowEl.getBoundingClientRect();
      initialX = rect.left;
      initialY = rect.top;
      headerEl.style.cursor = 'grabbing';
      
      // Move to front
      windowEl.style.zIndex = '201';
      // Reset other windows
      document.querySelectorAll('.view-cube-window, .settings-panel').forEach(win => {
        if (win !== windowEl) (win as HTMLElement).style.zIndex = '200';
      });
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      windowEl.style.left = `${initialX + dx}px`;
      windowEl.style.top = `${initialY + dy}px`;
      windowEl.style.bottom = 'auto';
      windowEl.style.right = 'auto';
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
      headerEl.style.cursor = 'grab';
    });
  }

  // Initialize Draggable Windows
  const vcHeader = document.querySelector('.view-cube-header') as HTMLElement;
  const vcWindow = document.querySelector('.view-cube-window') as HTMLElement;
  const settingsHeader = document.querySelector('.settings-header') as HTMLElement;
  const settingsWindow = document.querySelector('.settings-panel') as HTMLElement;

  if (vcWindow && vcHeader) makeDraggable(vcWindow, vcHeader);
  if (settingsWindow && settingsHeader) makeDraggable(settingsWindow, settingsHeader);

  // Restore Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    switch (e.key.toLowerCase()) {
      case 'w': modeButtons.translate?.click(); break;
      case 'e': modeButtons.rotate?.click(); break;
      case 'r': modeButtons.scale?.click(); break;
      case 's': toolSnap?.click(); break;
      case 'm': toolRuler?.click(); break;
      case 'v': params.displayPlanarIntersection = !params.displayPlanarIntersection; break;
      case 'c': params.cameraMode = params.cameraMode === 'Perspective' ? 'Orthographic' : 'Perspective'; setCameraMode(params.cameraMode); break;
    }
  });

  // Click to Select
  renderer.domElement.addEventListener('pointerdown', (e) => {
    // Only proceed if not clicking a UI element
    if ((e.target as HTMLElement).id !== 'main-canvas') return;
    if (e.button !== 0) return; 
    
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    
    raycaster.setFromCamera(mouse, activeCamera);
    
    if (params.measurementMode) {
      const intersects = raycaster.intersectObject(modelGroup, true);
      if (intersects.length > 0) {
        addMeasurementPoint(intersects[0].point);
      }
      return;
    }

    // Important: check both the group and the plane
    const objectsToTest = [];
    if (currentModel) objectsToTest.push(modelGroup);
    if (params.displayPlanarIntersection) objectsToTest.push(intersectionPlane);

    const intersects = raycaster.intersectObjects(objectsToTest, true);
    
    if (intersects.length > 0) {
      let clicked = intersects[0].object;
      let targetModel = false;
      let targetPlane = false;

      clicked.traverseAncestors(p => {
        if (p === modelGroup) targetModel = true;
        if (p === intersectionPlane) targetPlane = true;
      });
      if (clicked === intersectionPlane) targetPlane = true;

      if (targetModel) targetButtons.model?.click();
      else if (targetPlane) targetButtons.plane?.click();
    }
  });
}

function onWindowResize() {
  const canvas = renderer.domElement;
  const container = canvas.parentElement!;
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();

  labelRenderer.setSize(container.clientWidth, container.clientHeight);

  const aspect = container.clientWidth / container.clientHeight;
  const d = 10;
  orthoCamera.left = -d * aspect;
  orthoCamera.right = d * aspect;
  orthoCamera.top = d;
  orthoCamera.bottom = -d;
  orthoCamera.updateProjectionMatrix();

  renderer.setSize(container.clientWidth, container.clientHeight);
}

function setCameraMode(mode: string) {
  const prevCamera = activeCamera;
  if (mode === 'Perspective') {
    activeCamera = camera;
  } else {
    activeCamera = orthoCamera;
  }

  activeCamera.position.copy(prevCamera.position);
  activeCamera.quaternion.copy(prevCamera.quaternion);
  
  controls.object = activeCamera;
  transformControl.camera = activeCamera as any;
  controls.update();
}

let isTransitioning = false;
function transitionCamera(startPos: THREE.Vector3, endPos: THREE.Vector3) {
  if (isTransitioning) return;
  isTransitioning = true;
  
  const startTime = performance.now();
  const duration = 500;
  
  const animateTransition = (now: number) => {
    const elapsed = now - startTime;
    const t = Math.min(elapsed / duration, 1);
    const ease = 1 - Math.pow(1 - t, 3); // easeOutCubic
    
    activeCamera.position.lerpVectors(startPos, endPos, ease);
    controls.target.lerp(new THREE.Vector3(0, 0, 0), ease);
    controls.update();
    
    if (t < 1) {
      requestAnimationFrame(animateTransition);
    } else {
      isTransitioning = false;
    }
  };
  
  requestAnimationFrame(animateTransition);
}

function clearMeasurements() {
  measurementPoints = [];
  measurementLine.visible = false;
  measurementLabels.forEach(l => scene.remove(l));
  measurementLabels = [];
}

function addMeasurementPoint(point: THREE.Vector3) {
  measurementPoints.push(point);
  
  if (measurementPoints.length > 2) {
    clearMeasurements();
    measurementPoints.push(point);
  }

  if (measurementPoints.length === 2) {
    const p1 = measurementPoints[0];
    const p2 = measurementPoints[1];
    
    measurementLine.geometry.dispose();
    measurementLine.geometry = new THREE.BufferGeometry().setFromPoints([p1, p2]);
    measurementLine.visible = true;
    
    const dist = p1.distanceTo(p2);
    const mid = new THREE.Vector3().lerpVectors(p1, p2, 0.5);
    
    const div = document.createElement('div');
    div.className = 'measurement-label';
    div.textContent = `${dist.toFixed(3)} units`;
    
    const label = new CSS2DObject(div);
    label.position.copy(mid);
    scene.add(label);
    measurementLabels.push(label);
    
    updateStatus(`Distance: ${dist.toFixed(4)}`);
  }
}

function handleFile(file: File) {
  if (file.name.endsWith('.glb') || file.name.endsWith('.gltf')) {
    const url = URL.createObjectURL(file);
    loadModel(url, file.name);
  }
}

async function loadModel(url: string, name: string) {
  updateStatus(`Loading ${name}...`);
  
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }

  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);
  loader.setMeshoptDecoder(MeshoptDecoder);
  
  try {
    const gltf = await loader.loadAsync(url);
    if (currentModel) modelGroup.remove(currentModel);
    
    currentModel = gltf.scene;
    
    currentModel.traverse(child => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (!mesh.geometry.boundsTree) {
          mesh.geometry.boundsTree = new MeshBVH(mesh.geometry, { maxLeafSize: 1, strategy: SAH });
        }
        setupModelMaterial(mesh);
      }
    });

    const box = new THREE.Box3().setFromObject(currentModel);
    const center = new THREE.Vector3();
    box.getCenter(center);
    currentModel.position.sub(center);
    
    modelGroup.add(currentModel);
    currentModel.visible = params.displayModel;
    
    if (modelInfoEl) modelInfoEl.innerText = name;
    
    // Update header filename
    const headerFilename = document.getElementById('current-filename');
    if (headerFilename) headerFilename.innerText = name;

    updateStatus('Model Loaded');
    
    // Create merged BVH for planar intersection
    generateMergedBVH();
    
    startProjectionTask();
    if (params.displayPlanarIntersection) updatePlanarIntersection();
    
    // Auto-attach gizmo to model on load
    if (transformControl) transformControl.attach(modelGroup);
    
  } catch (err) {
    console.error('Error loading model:', err);
    updateStatus('Error loading model');
  }
}

function setupModelMaterial(mesh: THREE.Mesh) {
  if (Array.isArray(mesh.material)) {
    mesh.material.forEach(m => {
      m.transparent = true;
      m.opacity = params.modelOpacity;
    });
  } else {
    mesh.material.transparent = true;
    mesh.material.opacity = params.modelOpacity;
  }
}

function updateModelOpacity(val: number) {
  if (!currentModel) return;
  currentModel.traverse(child => {
    if ((child as THREE.Mesh).isMesh) {
      const mat = (child as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach(m => m.opacity = val);
      else mat.opacity = val;
    }
  });
}

function updateStatus(msg: string) {
  if (statusEl) statusEl.innerText = msg;
}

function startProjectionTask() {
  if (!currentModel) return;
  projectionTask = updateEdgesTask();
}

function* updateEdgesTask() {
  const startTime = performance.now();
  const generator = new ProjectionGenerator();
  generator.iterationTime = 20; 
  generator.angleThreshold = params.angleThreshold;
  generator.includeIntersectionEdges = params.includeIntersectionEdges;
  (generator as any).projectionAxis = params.projectionAxis; // Cast because types might not be updated yet

  const generateIterator = generator.generate([currentModel!], {
    onProgress: (percent, msg, edges) => {
      updateStatus(`${msg} (${(percent * 100).toFixed(0)}%)`);
      if (edges) {
        visibleEdges.geometry.dispose();
        visibleEdges.geometry = edges.visibleEdges.getLineGeometry();
      }
    }
  });

  let result = generateIterator.next();
  while (!result.done) {
    yield;
    result = generateIterator.next();
  }

  const collection = result.value;
  visibleEdges.geometry.dispose();
  visibleEdges.geometry = collection.visibleEdges.getLineGeometry();
  
  hiddenEdges.geometry.dispose();
  hiddenEdges.geometry = collection.hiddenEdges.getLineGeometry();

  const totalTime = performance.now() - startTime;
  updateStatus(`Projection Ready (${totalTime.toFixed(0)}ms)`);
}

function generateMergedBVH() {
  if (!currentModel) return;
  
  const geometries: THREE.BufferGeometry[] = [];
  modelGroup.updateMatrixWorld(true);
  const invGroupMatrix = modelGroup.matrixWorld.clone().invert();

  currentModel.traverse(c => {
    if ((c as THREE.Mesh).isMesh) {
      const mesh = c as THREE.Mesh;
      const clone = mesh.geometry.clone();
      
      // Get matrix relative to modelGroup
      const relMatrix = mesh.matrixWorld.clone().premultiply(invGroupMatrix);
      clone.applyMatrix4(relMatrix);
      
      // Clean up attributes to save memory
      for (const key in clone.attributes) {
        if (key !== 'position') clone.deleteAttribute(key);
      }
      geometries.push(clone);
    }
  });

  if (geometries.length > 0) {
    const mergedGeometry = BufferGeometryUtils.mergeGeometries(geometries, false);
    mergedBVH = new MeshBVH(mergedGeometry, { maxLeafSize: 1 });
    
    // Update plane size based on model bounds
    mergedGeometry.computeBoundingBox();
    const box = mergedGeometry.boundingBox!;
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxSize = Math.max(size.x, size.z) * 1.5;
    intersectionPlane.scale.set(maxSize, maxSize, 1);
  }
}

function updatePlanarIntersection() {
  if (!mergedBVH || !params.displayPlanarIntersection) return;
  updatePlanarIntersectionFromMesh();
}

function updatePlanarIntersectionFromMesh() {
  if (!mergedBVH || !modelGroup) return;

  const generator = new PlanarIntersectionGenerator();
  
  // 1. Calculate World Plane from intersectionPlane mesh
  const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(intersectionPlane.quaternion);
  const constant = -intersectionPlane.position.dot(normal);
  const worldPlane = new THREE.Plane(normal, constant);
  
  // 2. Transform World Plane into modelGroup's local space (where BVH lives)
  modelGroup.updateMatrixWorld(true);
  const invModelMatrix = modelGroup.matrixWorld.clone().invert();
  generator.plane.copy(worldPlane).applyMatrix4(invModelMatrix);
  
  // 3. Generate Local Geometry
  const localGeom = generator.generate(mergedBVH);
  
  // 4. Transform Local Geometry back to World Space
  localGeom.applyMatrix4(modelGroup.matrixWorld);
  
  planarEdges.geometry.dispose();
  planarEdges.geometry = localGeom;
}

function animate() {
  requestAnimationFrame(animate);
  if (projectionTask) {
    const res = projectionTask.next();
    if (res.done) projectionTask = null;
  }
  controls.update();

  // FPS Counter
  const now = performance.now();
  const delta = now - lastFrameTime;
  const fpsEl = document.getElementById('fps-counter');
  if (delta > 500) {
    const fps = Math.round(1000 / (delta / (frameCount || 1)));
    if (fpsEl) fpsEl.innerText = `${fps} FPS`;
    lastFrameTime = now;
    frameCount = 0;
  }
  frameCount++;

  renderer.render(scene, activeCamera);
  labelRenderer.render(scene, activeCamera);
}

function exportToSVG() {
  if (!visibleEdges || !hiddenEdges || !planarEdges) return;
  updateStatus('Exporting SVG...');

  const mode = params.exportLayers;
  // const isXZ = mode.includes('XZ') || !mode.includes('('); // Unused
  const isXY = mode.includes('XY');
  const isZY = mode.includes('ZY');

  const layers = {
    visible: mode.includes('Visible') || mode.includes('All'),
    hidden: mode.includes('Hidden') || mode.includes('All'),
    planar: mode.includes('Planar') || mode.includes('All')
  };

  const getPos = (obj: THREE.LineSegments) => obj.geometry.attributes.position ? obj.geometry.attributes.position.array : [];
  
  const vPos = layers.visible ? getPos(visibleEdges) : [];
  const hPos = layers.hidden ? getPos(hiddenEdges) : [];
  
  // Choose intersection source
  let pPos: any = [];
  if (layers.planar) {
    if (params.intersectionSource === 'Planar Tool') {
      pPos = getPos(planarEdges);
    } else {
      // Logic for 'Algorithm' - but algorithm output is already merged into visibleEdges 
      // if includeIntersectionEdges is on. So we don't have a separate buffer.
      // For now, we'll use planarEdges as fallback or just say it's empty if source is algorithm
      // because the algorithm edges are in visibleEdges already.
      updateStatus('Algorithm edges are in Visible layer');
    }
  }

  if (vPos.length === 0 && hPos.length === 0 && pPos.length === 0) {
    updateStatus('No data to export');
    return;
  }

  // Calculate Bounds
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  
  const updateB = (p: any, axes: 'XZ' | 'XY' | 'ZY') => {
    if (!p || p.length === 0) return;
    let xIdx = 0, yIdx = 2;
    if (axes === 'XY') { xIdx = 0; yIdx = 1; }
    if (axes === 'ZY') { xIdx = 2; yIdx = 1; }
    
    for (let i = 0; i < p.length; i += 3) {
      minX = Math.min(minX, p[i + xIdx]);
      maxX = Math.max(maxX, p[i + xIdx]);
      minZ = Math.min(minZ, p[i + yIdx]);
      maxZ = Math.max(maxZ, p[i + yIdx]);
    }
  };
  
  const axes = isXY ? 'XY' : (isZY ? 'ZY' : 'XZ');
  if (layers.visible) updateB(vPos, axes);
  if (layers.hidden) updateB(hPos, axes);
  if (layers.planar) updateB(pPos, axes);

  const w = maxX - minX;
  const h = maxZ - minZ;
  const pad = (w + h) * 0.05;

  let svg = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n`;
  svg += `<svg viewBox="${minX - pad} ${minZ - pad} ${w + pad * 2} ${h + pad * 2}" xmlns="http://www.w3.org/2000/svg">\n`;
  svg += `  <rect x="${minX - pad}" y="${minZ - pad}" width="${w + pad * 2}" height="${h + pad * 2}" fill="#ffffff" />\n`;

  const writeLayer = (p: any, color: string, width: number, opacity: number, dash?: string) => {
    if (!p || p.length === 0) return '';
    let xIdx = 0, yIdx = 2;
    if (axes === 'XY') { xIdx = 0; yIdx = 1; }
    if (axes === 'ZY') { xIdx = 2; yIdx = 1; }

    let g = `  <g stroke="${color}" stroke-width="${width}" fill="none" stroke-linecap="round" opacity="${opacity}"${dash ? ` stroke-dasharray="${dash}"` : ''}>\n`;
    for (let i = 0; i < p.length; i += 6) {
      g += `    <line x1="${p[i + xIdx]}" y1="${p[i + yIdx]}" x2="${p[i + 3 + xIdx]}" y2="${p[i + 3 + yIdx]}" />\n`;
    }
    g += `  </g>\n`;
    return g;
  };

  svg += writeLayer(hPos, params.hiddenEdgeColor, w * 0.001, 0.4, `${w * 0.005}`);
  svg += writeLayer(vPos, params.edgeColor, w * 0.0015, 1);
  svg += writeLayer(pPos, params.planarColor, w * 0.0025, 1);

  svg += `</svg>`;

  const blob = new Blob([svg], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `edge_projection_${axes}_${Date.now()}.svg`;
  link.click();
  
  updateStatus('SVG Exported');
}

init();
