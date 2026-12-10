import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as THREE from 'three';
import { Viewport } from '../Viewport';

const mockLifecycle = vi.hoisted(() => ({
  renderers: [] as any[],
  controls: [] as any[],
  failRender: false,
  renderError: new Error('Mock renderer failure'),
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
  this.position = { set: vi.fn(), x: 50, y: 50, z: 50 };
  this.lookAt = vi.fn();
  this.aspect = 1;
  this.updateProjectionMatrix = vi.fn();
  this.fov = 60;
  this.near = 0.1;
  this.far = 10000;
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
  this.minDistance = 1;
  this.maxDistance = 5000;
  this.maxPolarAngle = Math.PI / 2 - 0.01;
  this.minPolarAngle = 0.01;
  this.target = { set: vi.fn(), x: 0, y: 0, z: 0 };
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

function MockMesh(this: any) {
  this.position = { set: vi.fn(), copy: vi.fn() };
  this.castShadow = false;
  this.receiveShadow = false;
  this.userData = {};
  this.geometry = { dispose: vi.fn() };
  this.material = { dispose: vi.fn() };
  return this;
}

function MockEdgesGeometry(this: any) {
  this.dispose = vi.fn();
  return this;
}

function MockLineBasicMaterial(this: any) {
  this.dispose = vi.fn();
  return this;
}

function MockLineSegments(this: any) {
  this.position = { copy: vi.fn() };
  this.geometry = { dispose: vi.fn() };
  this.material = { dispose: vi.fn() };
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
  copy: (v: { x: number; y: number; z: number }) => void;
}

function MockVector3(this: MockVector3Type, x = 0, y = 0, z = 0) {
  this.x = x;
  this.y = y;
  this.z = z;
  this.set = vi.fn(function (this: MockVector3Type, x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  });
  this.copy = vi.fn(function (this: MockVector3Type, v: { x: number; y: number; z: number }) {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
  });
  return this;
}

vi.mock('three', () => ({
  WebGLRenderer: MockWebGLRenderer,
  PerspectiveCamera: MockPerspectiveCamera,
  Scene: MockScene,
  OrbitControls: MockOrbitControls,
  GridHelper: MockGridHelper,
  AxesHelper: MockAxesHelper,
  BoxGeometry: MockBoxGeometry,
  MeshStandardMaterial: MockMeshStandardMaterial,
  Mesh: MockMesh,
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
  PCFShadowMap: 1,
  SRGBColorSpace: 'srgb',
  ACESFilmicToneMapping: 1,
}));

vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({
  OrbitControls: MockOrbitControls,
}));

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
});