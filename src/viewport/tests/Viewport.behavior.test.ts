import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as THREE from 'three';
import { Viewport } from '../Viewport';

const mockLifecycle = vi.hoisted(() => ({
  renderers: [] as any[],
  controls: [] as any[],
  failRender: false,
  renderError: new Error('Mock renderer failure'),
  raycastMiss: false,
}));

// Mock canvas 2D context for happy-dom (which doesn't implement it)
// Use a minimal mock with type assertion to satisfy TypeScript
const mockCanvasContext = {
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    fillText: vi.fn(),
} as unknown as CanvasRenderingContext2D;

const originalCreateElement = document.createElement.bind(document);
function mockDocumentCreateElement(): void {
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        if (tag === 'canvas') {
            const canvas = originalCreateElement('canvas') as HTMLCanvasElement;
            const originalGetContext = canvas.getContext.bind(canvas);
            canvas.getContext = vi.fn((type: string, _attrs?: any) => {
                if (type === '2d') return mockCanvasContext;
                return originalGetContext(type as '2d' | 'webgl' | 'webgl2' | 'bitmaprenderer', _attrs);
            }) as HTMLCanvasElement['getContext'];
            return canvas;
        }
        return originalCreateElement(tag);
    });
}

function MockWebGLRenderer(this: any) {
  this.setPixelRatio = vi.fn();
  this.setSize = vi.fn();
  this.render = vi.fn(() => {
    if (mockLifecycle.failRender) throw mockLifecycle.renderError;
  });
  this.dispose = vi.fn();
  this.forceContextLoss = vi.fn(() => {
    this.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  });
  this.domElement = document.createElement('canvas');
  this.shadowMap = { enabled: false, type: null };
  this.outputColorSpace = null;
  this.toneMapping = null;
  this.toneMappingExposure = 1;
  mockLifecycle.renderers.push(this);
  return this;
}

function MockPerspectiveCamera(this: any) {
  this.position = MockVector3(50, 50, 50);
  this.up = MockVector3(0, 1, 0);
  this.lookAt = vi.fn();
  this.aspect = 1;
  this.updateProjectionMatrix = vi.fn();
  this.updateMatrixWorld = vi.fn();
  this.fov = 60;
  this.near = 0.1;
  this.far = 10000;
  return this;
}

function MockOrthographicCamera(this: any, left: number, right: number, top: number, bottom: number, near: number, far: number) {
  this.position = MockVector3(0, 100, 0);
  this.up = MockVector3(0, 1, 0);
  this.lookAt = vi.fn();
  this.updateProjectionMatrix = vi.fn();
  this.updateMatrixWorld = vi.fn();
  this.left = left;
  this.right = right;
  this.top = top;
  this.bottom = bottom;
  this.near = near;
  this.far = far;
  this.zoom = 1;
  return this;
}

function MockScene(this: any) {
  this.background = null;
  this.children = [];
  this.add = vi.fn();
  this.remove = vi.fn();
  this.traverse = vi.fn();
  return this;
}

function MockOrbitControls(this: any) {
  this.enableDamping = true;
  this.dampingFactor = 0.05;
  this.enablePan = true;
  this.panSpeed = 1.0;
  this.enableZoom = true;
  this.zoomSpeed = 1.0;
  this.enableRotate = true;
  this.screenSpacePanning = false;
  this.mouseButtons = { LEFT: 0, MIDDLE: 1, RIGHT: 2 };
  this.touches = { ONE: 0, TWO: 2 };
  this.minZoom = 0;
  this.maxZoom = Infinity;
  this.minDistance = 1;
  this.maxDistance = 5000;
  this.maxPolarAngle = Math.PI / 2 - 0.01;
  this.minPolarAngle = 0.01;
  this.target = MockVector3(0, 0, 0);
  this.update = vi.fn();
  this.dispose = vi.fn();
  this.enabled = true;
  this._listeners = new Map<string, Function[]>();
  this.addEventListener = vi.fn((event: string, listener: Function) => {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, []);
    }
    this._listeners.get(event)!.push(listener);
  });
  this.removeEventListener = vi.fn((event: string, listener: Function) => {
    const listeners = this._listeners.get(event);
    if (listeners) {
      const idx = listeners.indexOf(listener);
      if (idx >= 0) listeners.splice(idx, 1);
    }
  });
  this.dispatchEvent = vi.fn((event: { type: string }) => {
    const listeners = this._listeners.get(event.type);
    if (listeners) {
      listeners.forEach((listener: Function) => listener(event));
    }
  });
  mockLifecycle.controls.push(this);
  return this;
}

function MockGridHelper(this: any, size: number, divisions: number) {
  this.position = { y: 0 };
  this.userData = { gridSize: size, gridDivisions: divisions };
  return this;
}

function MockAxesHelper(this: any) {
  this.scale = MockVector3(1, 1, 1);
  this.userData = {};
  return this;
}

function MockBoxGeometry(this: any) {
  this.dispose = vi.fn();
  return this;
}

function MockMeshStandardMaterial(this: any) {
  this.dispose = vi.fn();
  return this;
}

function MockMeshBasicMaterial(this: any, parameters: Record<string, unknown> = {}) {
  Object.assign(this, parameters);
  this.dispose = vi.fn();
  return this;
}

function MockSphereGeometry(this: any, radius: number, widthSegments: number, heightSegments: number) {
  this.parameters = { radius, widthSegments, heightSegments };
  this.dispose = vi.fn();
  return this;
}

function MockBufferGeometry(this: any) {
  const attributes = new Map<string, any>();
  this.setAttribute = vi.fn((name: string, attribute: any) => {
    attributes.set(name, attribute);
  });
  this.getAttribute = vi.fn((name: string) => attributes.get(name));
  this.dispose = vi.fn();
  return this;
}

function MockFloat32BufferAttribute(this: any, array: number[], itemSize: number) {
  this.array = array;
  this.itemSize = itemSize;
  this.count = array.length / itemSize;
  this.getX = vi.fn((index: number) => array[index * itemSize] ?? 0);
  this.getY = vi.fn((index: number) => array[index * itemSize + 1] ?? 0);
  this.getZ = vi.fn((index: number) => array[index * itemSize + 2] ?? 0);
  return this;
}

function MockMesh(this: any, geometry?: any, material?: any) {
  this.position = MockVector3(0, 0, 0);
  this.scale = {
    x: 1,
    y: 1,
    z: 1,
    setScalar: vi.fn((value: number) => {
      this.scale.x = value;
      this.scale.y = value;
      this.scale.z = value;
      return this.scale;
    }),
  };
  this.castShadow = false;
  this.receiveShadow = false;
  this.renderOrder = 0;
  this.userData = {};
  this.geometry = geometry ?? { dispose: vi.fn() };
  this.material = material ?? { dispose: vi.fn() };
  this.traverse = vi.fn((callback: (child: any) => void) => callback(this));
  return this;
}

function MockGroup(this: any) {
  this.name = '';
  this.userData = {};
  this.children = [];
  this.add = vi.fn((...objects: any[]) => {
    this.children.push(...objects);
    return this;
  });
  this.traverse = vi.fn((callback: (child: any) => void) => {
    const visit = (node: any): void => {
      callback(node);
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child);
      }
    };
    visit(this);
  });
  return this;
}

function MockPlane(this: any, normal: any, constant: number) {
  this.normal = normal;
  this.constant = constant;
  return this;
}

function MockVector2(this: any, x = 0, y = 0) {
  this.x = x;
  this.y = y;
  return this;
}

function MockRaycaster(this: any) {
  this.ndc = { x: 0, y: 0 };
  this.ray = {
    intersectPlane: vi.fn((_plane: any, target: MockVector3Type) => {
      if (mockLifecycle.raycastMiss) return null;
      target.set(this.ndc.x * 20, 0, -this.ndc.y * 20);
      return target;
    }),
  };
  this.setFromCamera = vi.fn((coordinates: { x: number; y: number }) => {
    this.ndc = { x: coordinates.x, y: coordinates.y };
  });
  return this;
}

function MockEdgesGeometry(this: any) {
  this.dispose = vi.fn();
  return this;
}

function MockLineBasicMaterial(this: any, parameters: Record<string, unknown> = {}) {
  Object.assign(this, parameters);
  this.dispose = vi.fn();
  return this;
}

function MockLineSegments(this: any, geometry?: any, material?: any) {
  this.position = MockVector3(0, 0, 0);
  this.renderOrder = 0;
  this.userData = {};
  this.geometry = geometry ?? { dispose: vi.fn() };
  this.material = material ?? { dispose: vi.fn() };
  this.traverse = vi.fn((callback: (child: any) => void) => callback(this));
  return this;
}

function MockAmbientLight(this: any) {
  this.intensity = 0.5;
  this.color = 0xffffff;
  return this;
}

function MockDirectionalLight(this: any) {
  this.position = { set: vi.fn() };
  this.intensity = 0.8;
  this.castShadow = true;
  this.shadow = {
    mapSize: { width: 2048, height: 2048 },
    camera: { near: 1, far: 500, left: -100, right: 100, top: 100, bottom: -100 },
    bias: -0.0005,
  };
  return this;
}

function MockHemisphereLight(this: any) {
  this.intensity = 0.4;
  return this;
}

interface MockPosition {
  x: number;
  y: number;
  z: number;
  copy: (v: { x: number; y: number; z: number }) => void;
}

function MockSprite(this: any) {
  const position: MockPosition = { x: 0, y: 0, z: 0, copy: vi.fn() };
  position.copy = vi.fn((v: { x: number; y: number; z: number }) => {
    position.x = v.x;
    position.y = v.y;
    position.z = v.z;
  });
  this.position = position;
  this.scale = { set: vi.fn() };
  this.material = { dispose: vi.fn(), map: null };
  this.userData = { labelText: '' };
  return this;
}

function MockCanvasTexture(this: any) {
  this.needsUpdate = false;
  this.dispose = vi.fn();
  return this;
}

function MockSpriteMaterial(this: any) {
  this.dispose = vi.fn();
  this.map = null;
  return this;
}

function MockColor(this: any) {
  return this;
}

interface MockVector3Type {
  x: number;
  y: number;
  z: number;
  set: (x: number, y: number, z: number) => void;
  copy: (v: { x: number; y: number; z: number }) => MockVector3Type;
  add: (v: { x: number; y: number; z: number }) => MockVector3Type;
  setLength: (length: number) => MockVector3Type;
}

function MockVector3(x = 0, y = 0, z = 0): MockVector3Type {
  const vector = {
    x,
    y,
    z,
    set: vi.fn((nextX: number, nextY: number, nextZ: number) => {
      vector.x = nextX;
      vector.y = nextY;
      vector.z = nextZ;
    }),
    copy: vi.fn((v: { x: number; y: number; z: number }) => {
      vector.x = v.x;
      vector.y = v.y;
      vector.z = v.z;
      return vector;
    }),
    add: vi.fn((v: { x: number; y: number; z: number }) => {
      vector.x += v.x;
      vector.y += v.y;
      vector.z += v.z;
      return vector;
    }),
    setLength: vi.fn((length: number) => {
      const current = Math.hypot(vector.x, vector.y, vector.z) || 1;
      const scale = length / current;
      vector.x *= scale;
      vector.y *= scale;
      vector.z *= scale;
      return vector;
    }),
  } as MockVector3Type;
  return vector;
}

vi.mock('three', () => ({
  WebGLRenderer: MockWebGLRenderer,
  PerspectiveCamera: MockPerspectiveCamera,
  OrthographicCamera: MockOrthographicCamera,
  Scene: MockScene,
  OrbitControls: MockOrbitControls,
  GridHelper: MockGridHelper,
  AxesHelper: MockAxesHelper,
  BoxGeometry: MockBoxGeometry,
  MeshStandardMaterial: MockMeshStandardMaterial,
  MeshBasicMaterial: MockMeshBasicMaterial,
  SphereGeometry: MockSphereGeometry,
  BufferGeometry: MockBufferGeometry,
  Float32BufferAttribute: MockFloat32BufferAttribute,
  Mesh: MockMesh,
  Group: MockGroup,
  Plane: MockPlane,
  Raycaster: MockRaycaster,
  Vector2: MockVector2,
  EdgesGeometry: MockEdgesGeometry,
  LineBasicMaterial: MockLineBasicMaterial,
  LineSegments: MockLineSegments,
  AmbientLight: MockAmbientLight,
  DirectionalLight: MockDirectionalLight,
  HemisphereLight: MockHemisphereLight,
  Sprite: MockSprite,
  CanvasTexture: MockCanvasTexture,
  SpriteMaterial: MockSpriteMaterial,
  Color: MockColor,
  Vector3: MockVector3,
  MOUSE: { LEFT: 0, MIDDLE: 1, RIGHT: 2, ROTATE: 0, DOLLY: 1, PAN: 2 },
  TOUCH: { ROTATE: 0, PAN: 1, DOLLY_PAN: 2, DOLLY_ROTATE: 3 },
  MathUtils: { degToRad: (degrees: number) => (degrees * Math.PI) / 180 },
  PCFShadowMap: 1,
  SRGBColorSpace: 'srgb',
  ACESFilmicToneMapping: 1,
}));

vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({
  OrbitControls: MockOrbitControls,
}));

const CANVAS_WIDTH = 800;
const CANVAS_HEIGHT = 600;

function stubCanvasRect(
  canvas: HTMLCanvasElement,
  width = CANVAS_WIDTH,
  height = CANVAS_HEIGHT,
): void {
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
    toJSON: () => ({}),
  } as DOMRect);
}

function pointerEvent(
  type: string,
  clientX: number,
  clientY: number,
  pointerId = 1,
  button = 0,
  pointerType = 'mouse',
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
}

function clickCanvas(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  pointerId = 1,
  button = 0,
): void {
  canvas.dispatchEvent(pointerEvent('pointerdown', clientX, clientY, pointerId, button));
  canvas.dispatchEvent(pointerEvent('pointerup', clientX, clientY, pointerId, button));
}

function measurementOverlays(scene: any): any[] {
  const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
  return addCalls
    .flat()
    .filter((object: any) => object?.name === 'Plan measurement');
}

function removedObjects(scene: any): any[] {
  return (scene.remove as ReturnType<typeof vi.fn>).mock.calls.flat();
}

describe('Viewport Behavior', () => {
  let container: HTMLDivElement;
  let viewport: Viewport;

  beforeEach(() => {
    container = document.createElement('div');
    container.style.width = '800px';
    container.style.height = '600px';
    document.body.appendChild(container);
    mockDocumentCreateElement();
    mockLifecycle.renderers.length = 0;
    mockLifecycle.controls.length = 0;
    mockLifecycle.failRender = false;
    mockLifecycle.raycastMiss = false;
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (viewport) {
      viewport.destroy();
    }
    if (container.parentElement) {
      container.parentElement.removeChild(container);
    }
    vi.restoreAllMocks();
  });

  describe('Grid', () => {
    it('adds two grid helpers at Y=0', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const gridHelpers = addCalls
        .flat()
        .filter((obj: any) => obj && obj.userData?.gridSize !== undefined);
      expect(gridHelpers.length).toBe(2);
      expect(gridHelpers[0].userData.gridSize).toBe(200);
      expect(gridHelpers[0].userData.gridDivisions).toBe(40);
      expect(gridHelpers[1].userData.gridDivisions).toBe(10);
      expect(gridHelpers[0].position.y).toBe(0);
      expect(gridHelpers[1].position.y).toBe(0.01);
    });

    it('does not add a reference cube to the initial scene', () => {
      viewport = new Viewport({ container });

      expect(viewport.getScene().children.filter(
        (child: THREE.Object3D) => child.userData.isReferenceObject === true,
      )).toHaveLength(0);
    });
  });

  describe('Lighting', () => {
    it('adds ambient, two directional, and hemisphere lights', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const lights = addCalls
        .flat()
        .filter((obj: any) => obj && (obj.intensity !== undefined));
      expect(lights.length).toBeGreaterThanOrEqual(4);
      const ambient = lights.find((l: any) => l.intensity === 0.5 && l.color === 0xffffff);
      expect(ambient).toBeDefined();
      const dirLights = lights.filter((l: any) => l.intensity !== undefined && l.castShadow);
      expect(dirLights.length).toBeGreaterThanOrEqual(2);
      const hemiLight = lights.find((l: any) => l.intensity === 0.4);
      expect(hemiLight).toBeDefined();
    });

    it('configures primary directional light shadows', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const dirLights = addCalls
        .flat()
        .filter((obj: any) => obj && obj.castShadow === true && obj.intensity === 0.8);
      // Both directional lights use the same mock, so we get 2 matching objects.
      // We verify at least one has the correct shadow configuration.
      expect(dirLights.length).toBeGreaterThanOrEqual(1);
      const dl = dirLights[0];
      expect(dl.shadow.mapSize.width).toBe(2048);
      expect(dl.shadow.mapSize.height).toBe(2048);
      expect(dl.shadow.camera.near).toBe(1);
      expect(dl.shadow.camera.far).toBe(500);
      expect(dl.shadow.bias).toBe(-0.0005);
    });
  });

  describe('Resize handling', () => {
    it('updates camera aspect and renderer size on resize', () => {
      viewport = new Viewport({ container });

      const renderer = viewport.getRenderer();
      const camera = viewport.getCamera();

      // Mock clientWidth/clientHeight since jsdom doesn't update them from style
      Object.defineProperty(container, 'clientWidth', { value: 1024, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 768, configurable: true });
      window.dispatchEvent(new Event('resize'));

      expect(renderer.setSize).toHaveBeenCalledWith(1024, 768);
      expect(camera.updateProjectionMatrix).toHaveBeenCalled();
      expect(camera.aspect).toBeCloseTo(1024 / 768);
    });

    it('does not resize if dimensions unchanged', () => {
      viewport = new Viewport({ container });

      const renderer = viewport.getRenderer();
      const camera = viewport.getCamera();

      vi.clearAllMocks();
      window.dispatchEvent(new Event('resize'));

      expect(renderer.setSize).not.toHaveBeenCalled();
      expect(camera.updateProjectionMatrix).not.toHaveBeenCalled();
    });
  });

  describe('Destroy lifecycle', () => {
    it('reports WebGL context loss through the error callback', () => {
      const onError = vi.fn();
      viewport = new Viewport({ container, onError });

      const event = new Event('webglcontextlost', { cancelable: true });
      viewport.getRenderer().domElement.dispatchEvent(event);

      expect(onError).toHaveBeenCalledWith(new Error('WebGL context lost'));
      expect(event.defaultPrevented).toBe(true);
    });

    it('removes WebGL listeners before intentional context loss', () => {
      const onError = vi.fn();
      viewport = new Viewport({ container, onError });
      const canvas = viewport.getRenderer().domElement;
      const removeListener = vi.spyOn(canvas, 'removeEventListener');

      viewport.destroy();

      expect(removeListener).toHaveBeenCalledWith('webglcontextlost', expect.any(Function));
      expect(removeListener).toHaveBeenCalledWith('webglcontextrestored', expect.any(Function));
      expect(onError).not.toHaveBeenCalled();
      const listenerRemovalOrder = removeListener.mock.invocationCallOrder[0];
      const contextLossOrder = vi.mocked(viewport.getRenderer().forceContextLoss).mock.invocationCallOrder[0];
      expect(listenerRemovalOrder).toBeDefined();
      expect(contextLossOrder).toBeDefined();
      if (listenerRemovalOrder !== undefined && contextLossOrder !== undefined) {
        expect(listenerRemovalOrder).toBeLessThan(contextLossOrder);
      }

      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      expect(onError).not.toHaveBeenCalled();
    });

    it('keeps the viewport unavailable after context restoration', () => {
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
      const onError = vi.fn();
      viewport = new Viewport({ container, onError });
      const renderer = viewport.getRenderer();
      const canvas = renderer.domElement;
      vi.mocked(renderer.render).mockClear();

      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      const firstFrame = frames[0];
      expect(firstFrame).toBeDefined();
      firstFrame?.(0);

      expect(onError).toHaveBeenNthCalledWith(1, new Error('WebGL context lost'));
      expect(onError).toHaveBeenNthCalledWith(
        2,
        new Error('WebGL context restored, but viewport recovery is not supported'),
      );
      expect(renderer.render).not.toHaveBeenCalled();
    });

    it('cleans up partial resources and rethrows the initialization error', () => {
      const cancelAnimationFrameSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
      const removeWindowListener = vi.spyOn(window, 'removeEventListener');
      const removeCanvasListener = vi.spyOn(HTMLCanvasElement.prototype, 'removeEventListener');
      mockLifecycle.failRender = true;

      expect(() => new Viewport({ container })).toThrow(mockLifecycle.renderError);

      const renderer = mockLifecycle.renderers[0];
      const controls = mockLifecycle.controls[0];
      expect(renderer.dispose).toHaveBeenCalledOnce();
      expect(renderer.forceContextLoss).toHaveBeenCalledOnce();
      expect(controls.dispose).toHaveBeenCalledOnce();
      expect(cancelAnimationFrameSpy).toHaveBeenCalledOnce();
      expect(removeWindowListener).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(removeCanvasListener).toHaveBeenCalledWith('webglcontextlost', expect.any(Function));
      expect(removeCanvasListener).toHaveBeenCalledWith('webglcontextrestored', expect.any(Function));
      expect(container.querySelector('canvas')).toBeNull();
    });

    it('removes canvas from container', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      expect(container.contains(canvas)).toBe(true);

      viewport.destroy();
      expect(container.contains(canvas)).toBe(false);
    });

    it('disposes renderer and forces context loss', () => {
      viewport = new Viewport({ container });
      const renderer = viewport.getRenderer();

      viewport.destroy();
      expect(renderer.dispose).toHaveBeenCalled();
      expect(renderer.forceContextLoss).toHaveBeenCalled();
    });

    it('disposes controls', () => {
      viewport = new Viewport({ container });
      const controls = viewport.getControls();

      viewport.destroy();
      expect(controls.dispose).toHaveBeenCalled();
    });

    it('disposes scene object geometries and materials', () => {
      viewport = new Viewport({ container });
      const scene = viewport.getScene();

      viewport.destroy();
      expect(scene.traverse).toHaveBeenCalled();
    });

    it('cancels animation frame', () => {
      viewport = new Viewport({ container });

      const cancelSpy = vi.spyOn(global, 'cancelAnimationFrame');
      viewport.destroy();
      expect(cancelSpy).toHaveBeenCalled();
    });

    it('removes resize event listener', () => {
      viewport = new Viewport({ container });
      const removeSpy = vi.spyOn(window, 'removeEventListener');

      viewport.destroy();
      expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
    });
  });

  describe('Axis labels (application coordinate convention)', () => {
    it('points the Y North axis toward negative Z without changing X East or Z Up', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const axesHelper = addCalls
        .flat()
        .find((obj: any) => obj instanceof THREE.AxesHelper);
      if (!axesHelper) throw new Error('Axes helper was not added to the scene');

      expect(axesHelper.scale.x).toBe(1);
      expect(axesHelper.scale.y).toBe(1);
      expect(axesHelper.scale.z).toBe(-1);
    });

    it('adds three axis labels', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const sprites = addCalls
        .flat()
        .filter((obj: any) => obj && obj instanceof THREE.Sprite);
      expect(sprites.length).toBe(3);
    });

    it('places first label (X East) at positive X axis (application X-East)', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const sprites = addCalls
        .flat()
        .filter((obj: any) => obj && obj instanceof THREE.Sprite);
      const xLabel = sprites[0];
      expect(xLabel.position.x).toBeGreaterThan(50);
      expect(Math.abs(xLabel.position.y)).toBeLessThan(1);
      expect(Math.abs(xLabel.position.z)).toBeLessThan(1);
    });

    it('places second label (Z Up) at positive Y axis (application Z-Up = Three.js Y-Up)', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const sprites = addCalls
        .flat()
        .filter((obj: any) => obj && obj instanceof THREE.Sprite);
      const zLabel = sprites[1];
      expect(Math.abs(zLabel.position.x)).toBeLessThan(1);
      expect(zLabel.position.y).toBeGreaterThan(50);
      expect(Math.abs(zLabel.position.z)).toBeLessThan(1);
    });

    it('places third label (Y North) at negative Z axis (application Y-North = Three.js -Z)', () => {
      viewport = new Viewport({ container });

      const scene = viewport.getScene();
      const addCalls = (scene.add as ReturnType<typeof vi.fn>).mock.calls;
      const sprites = addCalls
        .flat()
        .filter((obj: any) => obj && obj instanceof THREE.Sprite);
      const yLabel = sprites[2];
      expect(Math.abs(yLabel.position.x)).toBeLessThan(1);
      expect(Math.abs(yLabel.position.y)).toBeLessThan(1);
      expect(yLabel.position.z).toBeLessThan(-50);
    });
  });

  describe('OrbitControls ground plane constraint', () => {
    it('sets maxPolarAngle to prevent camera from going below ground plane (Y=0)', () => {
      viewport = new Viewport({ container });

      const controls = viewport.getControls();
      expect(controls.maxPolarAngle).toBeLessThanOrEqual(Math.PI / 2);
      expect(controls.maxPolarAngle).toBeGreaterThan(Math.PI / 2 - 0.1);
    });

    it('initial camera position is valid with the polar angle constraint', () => {
      viewport = new Viewport({ container });

      const camera = viewport.getCamera();
      const controls = viewport.getControls();

      const dx = camera.position.x - controls.target.x;
      const dy = camera.position.y - controls.target.y;
      const dz = camera.position.z - controls.target.z;
      const polarAngle = Math.acos(dy / Math.sqrt(dx * dx + dy * dy + dz * dz));

      expect(polarAngle).toBeLessThan(controls.maxPolarAngle);
    });

    it('registers a change event listener to enforce camera Y >= 0.1', () => {
      viewport = new Viewport({ container });

      const controls = viewport.getControls();
      expect(controls.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });
  });

  describe('Camera ground plane constraint during panning', () => {
    const MIN_Y = 0.1;

    it('clamps camera Y to MIN_Y when target is panned below ground (plane near top of viewport)', () => {
      viewport = new Viewport({ container });

      const camera = viewport.getCamera();
      const controls = viewport.getControls();

      camera.position.set(10, 5, 10);
      controls.target.set(0, -10, 0);

      const changeListener = (controls.addEventListener as ReturnType<typeof vi.fn>).mock.calls
        .find((call: any) => call[0] === 'change')?.[1];
      expect(changeListener).toBeDefined();

      changeListener!({ type: 'change' });

      expect(camera.position.y).toBeGreaterThanOrEqual(MIN_Y);
    });

    it('clamps camera Y to MIN_Y when target is panned far below ground', () => {
      viewport = new Viewport({ container });

      const camera = viewport.getCamera();
      const controls = viewport.getControls();

      camera.position.set(20, -5, 20);
      controls.target.set(0, -50, 0);

      const changeListener = (controls.addEventListener as ReturnType<typeof vi.fn>).mock.calls
        .find((call: any) => call[0] === 'change')?.[1];
      expect(changeListener).toBeDefined();

      changeListener!({ type: 'change' });

      expect(camera.position.y).toBeGreaterThanOrEqual(MIN_Y);
    });

    it('does not modify camera Y when already above ground plane (plane near bottom/middle)', () => {
      viewport = new Viewport({ container });

      const camera = viewport.getCamera();
      const controls = viewport.getControls();

      camera.position.set(10, 20, 10);
      controls.target.set(0, 5, 0);

      const changeListener = (controls.addEventListener as ReturnType<typeof vi.fn>).mock.calls
        .find((call: any) => call[0] === 'change')?.[1];
      expect(changeListener).toBeDefined();

      const originalY = camera.position.y;
      changeListener!({ type: 'change' });

      expect(camera.position.y).toBe(originalY);
    });

    it('preserves orbit and zoom functionality after constraint is applied', () => {
      viewport = new Viewport({ container });

      const controls = viewport.getControls();
      expect(controls.enablePan).toBe(true);
      expect(controls.enableZoom).toBe(true);
      expect(controls.enableDamping).toBe(true);
      expect(controls.maxDistance).toBe(5000);
      expect(controls.minDistance).toBe(1);
    });
  });

  describe('View mode', () => {
    it('starts in 3D mode with the perspective camera active', () => {
      viewport = new Viewport({ container });

      expect(viewport.getViewMode()).toBe('3d');
      expect(viewport.getActiveCamera()).toBe(viewport.getCamera());
      expect(viewport.getCamera()).toBeInstanceOf(THREE.PerspectiveCamera);
    });

    it('switches to an orthographic camera and reuses the scene and renderer', () => {
      viewport = new Viewport({ container });
      const scene = viewport.getScene();
      const renderer = viewport.getRenderer();

      viewport.setViewMode('plan');

      expect(viewport.getViewMode()).toBe('plan');
      expect(viewport.getActiveCamera()).toBeInstanceOf(THREE.OrthographicCamera);
      expect(viewport.getScene()).toBe(scene);
      expect(viewport.getRenderer()).toBe(renderer);
      expect(mockLifecycle.renderers).toHaveLength(1);
    });

    it('orients the plan camera vertically downward with north up', () => {
      viewport = new Viewport({ container });

      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      expect(planCamera.position.x).toBe(0);
      expect(planCamera.position.z).toBe(0);
      expect(planCamera.position.y).toBeGreaterThan(0);
      expect(planCamera.up.x).toBe(0);
      expect(planCamera.up.y).toBe(0);
      expect(planCamera.up.z).toBe(-1);
      expect(planCamera.lookAt).toHaveBeenCalledWith(0, 0, 0);
    });

    it('disables rotation while keeping pan and zoom in plan mode', () => {
      viewport = new Viewport({ container });

      viewport.setViewMode('plan');
      const controls = viewport.getControls();

      expect(controls.enableRotate).toBe(false);
      expect(controls.enablePan).toBe(true);
      expect(controls.enableZoom).toBe(true);
      expect(controls.minPolarAngle).toBeCloseTo(Math.PI / 2);
      expect(controls.maxPolarAngle).toBeCloseTo(Math.PI / 2);
    });

    it('preserves the perspective camera state across mode switches', () => {
      viewport = new Viewport({ container });
      const camera = viewport.getCamera();
      const controls = viewport.getControls();
      const position = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      const target = { x: controls.target.x, y: controls.target.y, z: controls.target.z };

      viewport.setViewMode('plan');
      viewport.setViewMode('3d');

      expect(viewport.getActiveCamera()).toBe(camera);
      expect(camera.position.x).toBe(position.x);
      expect(camera.position.y).toBe(position.y);
      expect(camera.position.z).toBe(position.z);
      expect(controls.target.x).toBe(target.x);
      expect(controls.target.y).toBe(target.y);
      expect(controls.target.z).toBe(target.z);
    });

    it('treats repeated selection of the current mode as a no-op', () => {
      viewport = new Viewport({ container });
      const controls = viewport.getControls();
      const updateCalls = (controls.update as ReturnType<typeof vi.fn>).mock.calls.length;

      viewport.setViewMode('3d');

      expect(viewport.getViewMode()).toBe('3d');
      expect(viewport.getControls()).toBe(controls);
      expect((controls.update as ReturnType<typeof vi.fn>).mock.calls.length).toBe(updateCalls);
    });

    it('does not create additional renderers or controls when modes change repeatedly', () => {
      viewport = new Viewport({ container });

      viewport.setViewMode('plan');
      viewport.setViewMode('3d');
      viewport.setViewMode('plan');
      viewport.setViewMode('3d');

      expect(mockLifecycle.renderers).toHaveLength(1);
      expect(mockLifecycle.controls).toHaveLength(2);
    });

    it('renders with the active camera', () => {
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);

      viewport = new Viewport({ container });
      const renderer = viewport.getRenderer();
      viewport.setViewMode('plan');

      const frame = frames[frames.length - 1];
      frame?.(0);

      expect(renderer.render).toHaveBeenLastCalledWith(viewport.getScene(), viewport.getActiveCamera());
      expect(viewport.getActiveCamera()).toBeInstanceOf(THREE.OrthographicCamera);
    });
  });

  describe('Plan camera fitting', () => {
    const bounds = (
      minX: number,
      minY: number,
      minZ: number,
      maxX: number,
      maxY: number,
      maxZ: number,
    ) => ({ min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } });

    function setContainerSize(widthPx: number, heightPx: number): void {
      Object.defineProperty(container, 'clientWidth', { value: widthPx, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: heightPx, configurable: true });
    }

    it('frames the site centre and ground-plane target', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const controls = viewport.getControls();

      viewport.frameBounds(bounds(90, 190, 0, 110, 210, 30));

      expect(planCamera.position.x).toBeCloseTo(100);
      expect(planCamera.position.z).toBeCloseTo(-200);
      expect(planCamera.position.y).toBeGreaterThan(30);
      expect(controls.target.x).toBeCloseTo(100);
      expect(controls.target.y).toBe(0);
      expect(controls.target.z).toBeCloseTo(-200);
    });

    it('fits wide bounds and preserves the viewport aspect ratio', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      viewport.frameBounds(bounds(0, 0, 0, 100, 10, 0));

      expect(planCamera.top).toBeCloseTo(28.75);
      expect(planCamera.bottom).toBeCloseTo(-28.75);
      expect(planCamera.right).toBeCloseTo(57.5);
      expect(planCamera.left).toBeCloseTo(-57.5);
      expect(planCamera.right / planCamera.top).toBeCloseTo(2);
    });

    it('fits tall bounds and preserves the viewport aspect ratio', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      viewport.frameBounds(bounds(0, 0, 0, 10, 100, 0));

      expect(planCamera.top).toBeCloseTo(57.5);
      expect(planCamera.right).toBeCloseTo(115);
    });

    it('produces finite frustum values for degenerate bounds', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      viewport.frameBounds(bounds(0, 0, 0, 0, 0, 0));

      for (const value of [planCamera.left, planCamera.right, planCamera.top, planCamera.bottom, planCamera.near, planCamera.far]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(planCamera.top).toBeGreaterThan(0);
      expect(planCamera.far).toBeGreaterThan(planCamera.near);
    });

    it('reframes the inactive camera when a new site is loaded in the other mode', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      viewport.frameBounds(bounds(0, 0, 0, 40, 20, 0));
      expect(planCamera.position.x).toBeCloseTo(20);
      expect(planCamera.position.z).toBeCloseTo(-10);

      viewport.setViewMode('3d');
      viewport.frameBounds(bounds(100, 200, 0, 140, 220, 0));
      viewport.setViewMode('plan');

      expect(planCamera.position.x).toBeCloseTo(120);
      expect(planCamera.position.z).toBeCloseTo(-210);
    });

    it('keeps plan pan and zoom when toggling modes without a new site', () => {
      setContainerSize(400, 200);
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;

      viewport.frameBounds(bounds(0, 0, 0, 40, 20, 0));
      const position = { x: planCamera.position.x, y: planCamera.position.y, z: planCamera.position.z };
      const zoom = planCamera.zoom;

      viewport.setViewMode('3d');
      viewport.setViewMode('plan');

      expect(planCamera.position.x).toBe(position.x);
      expect(planCamera.position.y).toBe(position.y);
      expect(planCamera.position.z).toBe(position.z);
      expect(planCamera.zoom).toBe(zoom);
    });
  });

  describe('Plan resize handling', () => {
    it('updates the orthographic frustum for the new aspect ratio', () => {
      Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 200, configurable: true });
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const perspectiveCamera = viewport.getCamera();
      const renderer = viewport.getRenderer();

      // HAND CHECK: initial 400x200 resize starts with plan half-height 10 m
      // (the constructor default). Resizing to 1024x512 keeps aspect 2, so the
      // expected frustum is left=-10*2=-20, right=20, top=10, bottom=-10.
      Object.defineProperty(container, 'clientWidth', { value: 1024, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 512, configurable: true });
      window.dispatchEvent(new Event('resize'));

      expect(renderer.setSize).toHaveBeenCalledWith(1024, 512);
      expect(planCamera.updateProjectionMatrix).toHaveBeenCalled();
      expect(planCamera.left).toBeCloseTo(-20);
      expect(planCamera.right).toBeCloseTo(20);
      expect(planCamera.top).toBeCloseTo(10);
      expect(planCamera.bottom).toBeCloseTo(-10);
      expect(planCamera.left).toBeCloseTo(-planCamera.right);
      expect(planCamera.top).toBeCloseTo(-planCamera.bottom);
      expect(planCamera.right / planCamera.top).toBeCloseTo(2);
      expect(planCamera.top).toBeCloseTo(10);
      expect(perspectiveCamera.aspect).toBeCloseTo(2);
    });

    it('updates all four frustum bounds for a meaningful aspect-ratio change while preserving zoom and target', () => {
      Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 200, configurable: true });
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const planControls = viewport.getControls();
      const renderer = viewport.getRenderer();

      // HAND CHECK: bounds 40x20 m at aspect 2 -> fit extent max(20, 40/2) = 20 m,
      // half-height = (20/2) * 1.15 = 11.5 m, half-width = 11.5 * 2 = 23 m,
      // so the initial frustum is left=-23, right=23, top=11.5, bottom=-11.5.
      viewport.frameBounds({ min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 20, z: 0 } });
      expect(planCamera.left).toBeCloseTo(-23);
      expect(planCamera.right).toBeCloseTo(23);
      expect(planCamera.top).toBeCloseTo(11.5);
      expect(planCamera.bottom).toBeCloseTo(-11.5);

      planCamera.zoom = 1.75;
      planControls.target.set(12, 0, -34);
      planCamera.updateProjectionMatrix.mockClear();
      vi.mocked(renderer.setSize).mockClear();

      // Resize to 300x600 -> aspect 0.5. Vertical half-height stays 11.5 m and
      // the horizontal half-width becomes 11.5 * 0.5 = 5.75 m:
      // left=-5.75, right=5.75, top=11.5, bottom=-11.5.
      Object.defineProperty(container, 'clientWidth', { value: 300, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
      window.dispatchEvent(new Event('resize'));

      expect(renderer.setSize).toHaveBeenCalledWith(300, 600);
      expect(planCamera.updateProjectionMatrix).toHaveBeenCalledTimes(1);
      expect(planCamera.left).toBeCloseTo(-5.75);
      expect(planCamera.right).toBeCloseTo(5.75);
      expect(planCamera.top).toBeCloseTo(11.5);
      expect(planCamera.bottom).toBeCloseTo(-11.5);
      expect(planCamera.left).toBeCloseTo(-planCamera.right);
      expect(planCamera.top).toBeCloseTo(-planCamera.bottom);
      expect(planCamera.right - planCamera.left).toBeCloseTo(11.5);
      expect(planCamera.top - planCamera.bottom).toBeCloseTo(23);
      expect(planCamera.right / planCamera.top).toBeCloseTo(0.5);
      expect(planCamera.zoom).toBe(1.75);
      expect(planControls.target.x).toBeCloseTo(12);
      expect(planControls.target.y).toBe(0);
      expect(planControls.target.z).toBeCloseTo(-34);
    });

    it('resizes the renderer and plan frustum when the container changes without a window resize', () => {
      const callbacks: ResizeObserverCallback[] = [];
      class FakeResizeObserver {
        constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
      vi.stubGlobal('ResizeObserver', FakeResizeObserver as unknown as typeof ResizeObserver);
      try {
        Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
        Object.defineProperty(container, 'clientHeight', { value: 200, configurable: true });
        viewport = new Viewport({ container });
        viewport.setViewMode('plan');
        const planCamera = viewport.getActiveCamera() as any;
        const renderer = viewport.getRenderer();
        viewport.frameBounds({ min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 20, z: 0 } });
        expect(callbacks).toHaveLength(1);
        expect(callbacks[0]).toBeTypeOf('function');
        planCamera.updateProjectionMatrix.mockClear();
        vi.mocked(renderer.setSize).mockClear();

        // HAND CHECK: mobile toolbar visibility changes the container to 300x600
        // (aspect 0.5) without a window resize. The half-height stays 11.5 m and
        // half-width becomes 11.5 * 0.5 = 5.75 m: left=-5.75, right=5.75.
        Object.defineProperty(container, 'clientWidth', { value: 300, configurable: true });
        Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
        callbacks[0]?.([], {} as ResizeObserver);

        expect(renderer.setSize).toHaveBeenCalledWith(300, 600);
        expect(planCamera.updateProjectionMatrix).toHaveBeenCalledTimes(1);
        expect(planCamera.left).toBeCloseTo(-5.75);
        expect(planCamera.right).toBeCloseTo(5.75);
        expect(planCamera.top).toBeCloseTo(11.5);
        expect(planCamera.bottom).toBeCloseTo(-11.5);
      } finally {
        viewport?.destroy();
        viewport = undefined as unknown as Viewport;
        vi.unstubAllGlobals();
      }
    });

    it('ignores zero-sized resize events instead of producing an invalid frustum', () => {
      viewport = new Viewport({ container });
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const before = { left: planCamera.left, right: planCamera.right, top: planCamera.top, bottom: planCamera.bottom };

      Object.defineProperty(container, 'clientWidth', { value: 0, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 0, configurable: true });
      window.dispatchEvent(new Event('resize'));

      expect(planCamera.left).toBe(before.left);
      expect(planCamera.right).toBe(before.right);
      expect(planCamera.top).toBe(before.top);
      expect(planCamera.bottom).toBe(before.bottom);
    });
  });

  describe('Plan controls lifecycle', () => {
    it('configures Plan mouse and touch panning without changing 3D mappings', () => {
      viewport = new Viewport({ container });
      const perspectiveControls = viewport.getControls();

      expect(perspectiveControls.mouseButtons).toEqual({
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      });
      expect(perspectiveControls.touches).toEqual({
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      });

      viewport.setViewMode('plan');
      const planControls = viewport.getControls();

      expect(planControls.mouseButtons.LEFT).toBe(THREE.MOUSE.PAN);
      expect(planControls.mouseButtons.MIDDLE).toBe(THREE.MOUSE.DOLLY);
      expect(planControls.mouseButtons.RIGHT).toBe(THREE.MOUSE.PAN);
      expect(planControls.touches.ONE).toBe(THREE.TOUCH.PAN);
      expect(planControls.touches.TWO).toBe(THREE.TOUCH.DOLLY_PAN);
      expect(planControls.enableRotate).toBe(false);
      expect(planControls.enablePan).toBe(true);
      expect(planControls.enableZoom).toBe(true);
      expect(planControls.screenSpacePanning).toBe(true);
      expect(planControls.minPolarAngle).toBeCloseTo(Math.PI / 2);
      expect(planControls.maxPolarAngle).toBeCloseTo(Math.PI / 2);

      viewport.setViewMode('3d');

      expect(perspectiveControls.mouseButtons.LEFT).toBe(THREE.MOUSE.ROTATE);
      expect(perspectiveControls.touches.ONE).toBe(THREE.TOUCH.ROTATE);
      expect(planControls.mouseButtons.LEFT).toBe(THREE.MOUSE.PAN);
      expect(planControls.touches.ONE).toBe(THREE.TOUCH.PAN);
    });

    it('disposes both controls instances on destroy', () => {
      viewport = new Viewport({ container });
      const perspectiveControls = viewport.getControls();
      viewport.setViewMode('plan');
      const planControls = viewport.getControls();

      expect(planControls).not.toBe(perspectiveControls);

      viewport.destroy();

      expect(perspectiveControls.dispose).toHaveBeenCalledOnce();
      expect(planControls.dispose).toHaveBeenCalledOnce();
    });

    it('enables only the active controls instance', () => {
      viewport = new Viewport({ container });
      const perspectiveControls = viewport.getControls();
      viewport.setViewMode('plan');
      const planControls = viewport.getControls();

      expect(perspectiveControls.enabled).toBe(false);
      expect(planControls.enabled).toBe(true);

      viewport.setViewMode('3d');

      expect(perspectiveControls.enabled).toBe(true);
      expect(planControls.enabled).toBe(false);
    });
  });

  describe('Plan measurement', () => {
    it('cannot start measuring outside plan mode', () => {
      viewport = new Viewport({ container });

      expect(viewport.beginMeasurement()).toBe(false);
      expect(viewport.getMeasurement().status).toBe('idle');
    });

    it('measures the horizontal distance between two plan clicks', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      const states: string[] = [];
      viewport.onMeasurementChange((state) => states.push(state.status));

      viewport.setViewMode('plan');
      expect(viewport.beginMeasurement()).toBe(true);
      expect(viewport.getMeasurement()).toEqual({ status: 'awaiting-first' });

      clickCanvas(canvas, 400, 300);

      const awaiting = viewport.getMeasurement();
      expect(awaiting.status).toBe('awaiting-second');
      if (awaiting.status === 'awaiting-second') {
        expect(awaiting.first.x).toBeCloseTo(0);
        expect(awaiting.first.y).toBeCloseTo(0);
      }
      expect(measurementOverlays(scene)).toHaveLength(1);

      clickCanvas(canvas, 600, 300);

      const completed = viewport.getMeasurement();
      expect(completed.status).toBe('completed');
      if (completed.status === 'completed') {
        expect(completed.second.x).toBeCloseTo(10);
        expect(completed.second.y).toBeCloseTo(0);
        expect(completed.distanceM).toBeCloseTo(10);
      }
      expect(measurementOverlays(scene)).toHaveLength(2);
      expect(removedObjects(scene)).toContain(measurementOverlays(scene)[0]);

      clickCanvas(canvas, 500, 300);
      expect(viewport.getMeasurement()).toEqual(completed);
      expect(measurementOverlays(scene)).toHaveLength(2);
      expect(states).toEqual(['awaiting-first', 'awaiting-second', 'completed']);
    });

    it('selects one point for a touch tap but ignores a touch swipe', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();

      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300, 7, 0, 'touch'));
      canvas.dispatchEvent(pointerEvent('pointerup', 400, 300, 7, 0, 'touch'));

      expect(viewport.getMeasurement().status).toBe('awaiting-second');
      expect(measurementOverlays(scene)).toHaveLength(1);

      viewport.clearMeasurement();
      viewport.beginMeasurement();
      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300, 8, 0, 'touch'));
      canvas.dispatchEvent(pointerEvent('pointermove', 440, 300, 8, 0, 'touch'));
      canvas.dispatchEvent(pointerEvent('pointerup', 440, 300, 8, 0, 'touch'));

      expect(viewport.getMeasurement().status).toBe('awaiting-first');
      expect(measurementOverlays(scene)).toHaveLength(1);
    });

    it('ignores pan drags, right clicks, multi-pointer gestures and wheel events', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();

      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300));
      canvas.dispatchEvent(pointerEvent('pointermove', 406, 300));
      canvas.dispatchEvent(pointerEvent('pointerup', 406, 300));
      expect(viewport.getMeasurement().status).toBe('awaiting-first');

      clickCanvas(canvas, 400, 300, 1, 2);
      expect(viewport.getMeasurement().status).toBe('awaiting-first');

      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300, 1));
      canvas.dispatchEvent(pointerEvent('pointerdown', 500, 300, 2));
      canvas.dispatchEvent(pointerEvent('pointerup', 500, 300, 2));
      canvas.dispatchEvent(pointerEvent('pointerup', 400, 300, 1));
      expect(viewport.getMeasurement().status).toBe('awaiting-first');

      canvas.dispatchEvent(new Event('wheel', { bubbles: true }));
      expect(viewport.getMeasurement().status).toBe('awaiting-first');
      expect(measurementOverlays(scene)).toHaveLength(0);
    });

    it('ignores pointercancel and pointerleave before release', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();

      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300));
      canvas.dispatchEvent(pointerEvent('pointercancel', 400, 300));
      canvas.dispatchEvent(pointerEvent('pointerup', 400, 300));
      expect(viewport.getMeasurement().status).toBe('awaiting-first');

      canvas.dispatchEvent(pointerEvent('pointerdown', 400, 300));
      canvas.dispatchEvent(pointerEvent('pointerleave', 400, 300));
      canvas.dispatchEvent(pointerEvent('pointerup', 400, 300));
      expect(viewport.getMeasurement().status).toBe('awaiting-first');
    });

    it('rejects clicks outside the canvas and rays that miss the ground plane', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();

      clickCanvas(canvas, -1, 300);
      expect(viewport.getMeasurement().status).toBe('awaiting-first');

      mockLifecycle.raycastMiss = true;
      clickCanvas(canvas, 400, 300);

      expect(viewport.getMeasurement().status).toBe('awaiting-first');
      expect(measurementOverlays(scene)).toHaveLength(0);
    });

    it('clears a measurement on request and disposes its overlay', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      const overlay = measurementOverlays(scene)[0];
      expect(overlay).toBeDefined();

      viewport.clearMeasurement();

      expect(viewport.getMeasurement().status).toBe('idle');
      expect(removedObjects(scene)).toContain(overlay);
      expect(overlay.traverse).toHaveBeenCalled();
      for (const child of overlay.children) {
        expect(child.geometry.dispose).toHaveBeenCalled();
        expect(child.material.dispose).toHaveBeenCalled();
      }
    });

    it('clears the measurement when leaving plan mode and notifies mode subscribers', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      const modes: string[] = [];
      viewport.onViewModeChange((mode) => modes.push(mode));

      viewport.setViewMode('plan');
      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      const overlay = measurementOverlays(scene)[0];

      viewport.setViewMode('3d');

      expect(viewport.getMeasurement().status).toBe('idle');
      expect(removedObjects(scene)).toContain(overlay);
      expect(modes).toEqual(['plan', '3d']);

      const subscribed = vi.fn();
      const unsubscribe = viewport.onViewModeChange(subscribed);
      unsubscribe();
      viewport.setViewMode('plan');
      expect(subscribed).not.toHaveBeenCalled();
    });

    it('clears a measurement when new site bounds are framed', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      clickCanvas(canvas, 600, 300);
      expect(viewport.getMeasurement().status).toBe('completed');
      const overlay = measurementOverlays(scene).at(-1);

      viewport.frameBounds({
        min: { x: 100, y: 200, z: 0 },
        max: { x: 140, y: 220, z: 10 },
      });

      expect(viewport.getMeasurement().status).toBe('idle');
      expect(removedObjects(scene)).toContain(overlay);
    });

    it('keeps plan pan and zoom controls active while measuring', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      const controls = viewport.getControls();

      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);

      expect(controls.enableRotate).toBe(false);
      expect(controls.enablePan).toBe(true);
      expect(controls.enableZoom).toBe(true);
      expect(viewport.getControls()).toBe(controls);
    });

    it('keeps marker diameter at 10 CSS px across Plan frustum, zoom, resize and control changes', () => {
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
      Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 500, configurable: true });
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas, 800, 500);
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const planControls = viewport.getControls();
      viewport.frameBounds({
        min: { x: 0, y: 0, z: 0 },
        max: { x: 160, y: 100, z: 0 },
      });

      // HAND-WORKED: container 800x500 has aspect 1.6. Bounds 160x100 fit
      // extent max(100, 160 / 1.6) = 100 m, so half-height is (100 / 2) * 1.15
      // = 57.5 m and the frustum spans 115 m. At zoom 1 and 500 CSS px height,
      // units per CSS px = 115 / 500 = 0.23 m and the 10 CSS px target is
      // 2.3 m in world space.
      expect(planCamera.top).toBeCloseTo(57.5);
      expect(planCamera.bottom).toBeCloseTo(-57.5);

      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 250);
      clickCanvas(canvas, 600, 250);
      const completed = viewport.getMeasurement();
      expect(completed.status).toBe('completed');
      if (completed.status !== 'completed') throw new Error('Expected completion');
      expect(completed.distanceM).toBeCloseTo(10);

      const overlays = measurementOverlays(scene);
      expect(overlays).toHaveLength(2);
      const overlay = overlays.at(-1);
      expect(overlay.children).toHaveLength(3);
      const firstMarker = overlay.children[0];
      const secondMarker = overlay.children[1];
      const line = overlay.children[2];
      const firstGeometry = firstMarker.geometry;
      const firstMaterial = firstMarker.material;
      const secondGeometry = secondMarker.geometry;
      const secondMaterial = secondMarker.material;
      const lineGeometry = line.geometry;
      const lineMaterial = line.material;
      const linePositions = line.geometry.getAttribute('position');
      const lineStart = {
        x: linePositions.getX(0),
        y: linePositions.getY(0),
        z: linePositions.getZ(0),
      };
      const lineEnd = {
        x: linePositions.getX(1),
        y: linePositions.getY(1),
        z: linePositions.getZ(1),
      };
      const markerDiameter = (marker: any): number =>
        marker.geometry.parameters.radius * 2 * marker.scale.x;
      const projectedCssPx = (marker: any): number =>
        markerDiameter(marker) /
        ((planCamera.top - planCamera.bottom) / planCamera.zoom / container.clientHeight);

      expect(markerDiameter(firstMarker)).toBeCloseTo(2.3);
      expect(markerDiameter(secondMarker)).toBeCloseTo(2.3);
      expect(projectedCssPx(firstMarker)).toBeCloseTo(10);
      expect(projectedCssPx(secondMarker)).toBeCloseTo(10);

      // Zoom 2 through a Plan controls change event: visible world height is
      // 115 / 2 = 57.5 m, so 10 CSS px = 10 * (57.5 / 500) = 1.15 m.
      planCamera.zoom = 2;
      planCamera.updateProjectionMatrix();
      planControls.dispatchEvent({ type: 'change' });
      expect(markerDiameter(firstMarker)).toBeCloseTo(1.15);
      expect(markerDiameter(secondMarker)).toBeCloseTo(1.15);
      expect(projectedCssPx(firstMarker)).toBeCloseTo(10);

      // Programmatic camera change picked up by the existing render loop:
      // zoom 1.5 -> visible height 115 / 1.5 = 76.666... m, 10 CSS px = 1.5333... m.
      planCamera.zoom = 1.5;
      const frame = frames.at(-1);
      expect(frame).toBeDefined();
      frame?.(0);
      expect(markerDiameter(firstMarker)).toBeCloseTo((115 / 1.5 / 500) * 10);
      expect(projectedCssPx(firstMarker)).toBeCloseTo(10);

      // Resize to 400x250 keeps vertical half-height 57.5 m (aspect stays 1.6)
      // and zoom 1.5, but halves CSS height: visible height 76.666... m over
      // 250 CSS px -> 10 CSS px = 10 * (76.666... / 250) = 3.0666... m.
      Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 250, configurable: true });
      stubCanvasRect(canvas, 400, 250);
      window.dispatchEvent(new Event('resize'));
      expect(planCamera.top).toBeCloseTo(57.5);
      expect(planCamera.bottom).toBeCloseTo(-57.5);
      expect(planCamera.zoom).toBe(1.5);
      expect(markerDiameter(firstMarker)).toBeCloseTo((115 / 1.5 / 250) * 10);
      expect(markerDiameter(secondMarker)).toBeCloseTo((115 / 1.5 / 250) * 10);
      expect(projectedCssPx(firstMarker)).toBeCloseTo(10);
      expect(projectedCssPx(secondMarker)).toBeCloseTo(10);

      expect(viewport.getMeasurement()).toEqual(completed);
      expect(measurementOverlays(scene)).toHaveLength(2);
      expect(overlay.children[0]).toBe(firstMarker);
      expect(overlay.children[1]).toBe(secondMarker);
      expect(firstMarker.geometry).toBe(firstGeometry);
      expect(firstMarker.material).toBe(firstMaterial);
      expect(secondMarker.geometry).toBe(secondGeometry);
      expect(secondMarker.material).toBe(secondMaterial);
      expect(line.geometry).toBe(lineGeometry);
      expect(line.material).toBe(lineMaterial);
      expect(linePositions.getX(0)).toBe(lineStart.x);
      expect(linePositions.getY(0)).toBe(lineStart.y);
      expect(linePositions.getZ(0)).toBe(lineStart.z);
      expect(linePositions.getX(1)).toBe(lineEnd.x);
      expect(linePositions.getY(1)).toBe(lineEnd.y);
      expect(linePositions.getZ(1)).toBe(lineEnd.z);

      viewport.clearMeasurement();
      expect(removedObjects(scene)).toContain(overlay);
      const addCallsBeforeFrame = (scene.add as ReturnType<typeof vi.fn>).mock.calls.length;
      frame?.(0);
      expect((scene.add as ReturnType<typeof vi.fn>).mock.calls.length).toBe(addCallsBeforeFrame);
    });

    it('keeps CSS marker size unchanged when devicePixelRatio changes', () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      try {
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
        Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true });
        Object.defineProperty(container, 'clientHeight', { value: 500, configurable: true });
        viewport = new Viewport({ container });
        const canvas = viewport.getRenderer().domElement;
        const scene = viewport.getScene();
        stubCanvasRect(canvas, 800, 500);
        viewport.setViewMode('plan');
        viewport.frameBounds({
          min: { x: 0, y: 0, z: 0 },
          max: { x: 160, y: 100, z: 0 },
        });
        viewport.beginMeasurement();
        clickCanvas(canvas, 400, 250);
        const overlay = measurementOverlays(scene).at(-1);
        const marker = overlay.children[0];
        const scaleBefore = marker.scale.x;
        expect(marker.geometry.parameters.radius * 2 * scaleBefore).toBeCloseTo(2.3);

        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 4 });
        viewport.getControls().dispatchEvent({ type: 'change' });
        window.dispatchEvent(new Event('resize'));

        expect(marker.scale.x).toBe(scaleBefore);
        expect(marker.geometry.parameters.radius * 2 * marker.scale.x).toBeCloseTo(2.3);
      } finally {
        if (descriptor) Object.defineProperty(window, 'devicePixelRatio', descriptor);
      }
    });

    it('cancels armed measurements with Escape while preserving camera state and completed results', () => {
      Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      const planCamera = viewport.getActiveCamera() as any;
      const planControls = viewport.getControls();
      viewport.frameBounds({
        min: { x: 0, y: 0, z: 0 },
        max: { x: 40, y: 20, z: 0 },
      });
      planCamera.position.set(12, 80, -34);
      planCamera.zoom = 1.75;
      planCamera.updateProjectionMatrix();
      planControls.target.set(12, 0, -34);
      const cameraState = {
        x: planCamera.position.x,
        y: planCamera.position.y,
        z: planCamera.position.z,
        zoom: planCamera.zoom,
        targetX: planControls.target.x,
        targetY: planControls.target.y,
        targetZ: planControls.target.z,
      };

      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      const firstOverlay = measurementOverlays(scene).at(-1);
      expect(viewport.getMeasurement().status).toBe('awaiting-second');

      const button = document.createElement('button');
      button.id = 'measure-distance';
      document.body.appendChild(button);
      button.focus();
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      button.remove();

      expect(viewport.getMeasurement().status).toBe('idle');
      expect(removedObjects(scene)).toContain(firstOverlay);
      expect(planCamera.position.x).toBe(cameraState.x);
      expect(planCamera.position.y).toBe(cameraState.y);
      expect(planCamera.position.z).toBe(cameraState.z);
      expect(planCamera.zoom).toBe(cameraState.zoom);
      expect(planControls.target.x).toBe(cameraState.targetX);
      expect(planControls.target.y).toBe(cameraState.targetY);
      expect(planControls.target.z).toBe(cameraState.targetZ);

      viewport.beginMeasurement();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(viewport.getMeasurement().status).toBe('idle');

      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      clickCanvas(canvas, 600, 300);
      const completed = viewport.getMeasurement();
      const completedOverlay = measurementOverlays(scene).at(-1);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(viewport.getMeasurement()).toEqual(completed);
      expect(measurementOverlays(scene).at(-1)).toBe(completedOverlay);
      expect(removedObjects(scene)).not.toContain(completedOverlay);

      const removeDocumentListener = vi.spyOn(document, 'removeEventListener');
      viewport.destroy();
      expect(removeDocumentListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(viewport.getMeasurement().status).toBe('idle');
    });

    it('removes measurement listeners and overlays on destroy', () => {
      viewport = new Viewport({ container });
      const canvas = viewport.getRenderer().domElement;
      const scene = viewport.getScene();
      stubCanvasRect(canvas);
      viewport.setViewMode('plan');
      viewport.beginMeasurement();
      clickCanvas(canvas, 400, 300);
      const overlay = measurementOverlays(scene)[0];
      const removeListener = vi.spyOn(canvas, 'removeEventListener');
      const removeDocumentListener = vi.spyOn(document, 'removeEventListener');

      viewport.destroy();

      for (const type of [
        'pointerdown',
        'pointermove',
        'pointerup',
        'pointercancel',
        'pointerleave',
        'wheel',
      ]) {
        expect(removeListener).toHaveBeenCalledWith(type, expect.any(Function));
      }
      expect(removeDocumentListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      expect(viewport.getMeasurement().status).toBe('idle');
      expect(removedObjects(scene)).toContain(overlay);

      clickCanvas(canvas, 600, 300);
      expect(viewport.getMeasurement().status).toBe('idle');
    });
  });
});
