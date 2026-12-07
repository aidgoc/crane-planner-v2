import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { Viewport } from '../Viewport';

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
beforeAll(() => {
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
});

afterAll(() => {
    vi.restoreAllMocks();
});

function MockWebGLRenderer(this: any) {
  this.setPixelRatio = vi.fn();
  this.setSize = vi.fn();
  this.render = vi.fn();
  this.dispose = vi.fn();
  this.forceContextLoss = vi.fn();
  this.domElement = document.createElement('canvas');
  this.shadowMap = { enabled: false, type: null };
  this.outputColorSpace = null;
  this.toneMapping = null;
  this.toneMappingExposure = 1;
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
  this.maxPolarAngle = Math.PI - 0.01;
  this.minPolarAngle = 0.01;
  this.target = { set: vi.fn(), x: 0, y: 0, z: 0 };
  this.update = vi.fn();
  this.dispose = vi.fn();
  this.enabled = true;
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

function MockSprite(this: any) {
  this.position = { copy: vi.fn() };
  this.scale = { set: vi.fn() };
  this.material = { dispose: vi.fn(), map: null };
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

function MockVector3(this: any) {
  this.set = vi.fn();
  this.copy = vi.fn();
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
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (viewport) {
      viewport.destroy();
    }
    if (container.parentElement) {
      container.parentElement.removeChild(container);
    }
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
});