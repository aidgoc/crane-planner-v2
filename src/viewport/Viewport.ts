import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { appToThree } from '../utils/coordinates';
import type { SceneBoundingBoxM } from '../scene/sceneModel';
import {
  IDLE_MEASUREMENT_STATE,
  MeasurementController,
  cloneMeasurementState,
  type MeasurementState,
} from './measurement';
import { GroundDragController, type GroundDragHandler } from './groundDrag';
import { PLAN_NEAR_M, configurePlanCamera, normalizeViewportAspect } from './planCamera';

export type ViewMode = '3d' | 'plan';

export interface ViewportOptions {
  container: HTMLElement;
  onError?: (error: Error) => void;
}

export class Viewport {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private planCamera: THREE.OrthographicCamera;
  private activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;
  private planControls: OrbitControls;
  private activeControls: OrbitControls;
  private viewMode: ViewMode = '3d';
  private planHalfHeightM = 10;
  private lastBounds: SceneBoundingBoxM | null = null;
  private perspectiveNeedsFrame = false;
  private planNeedsFrame = false;
  private measurement: MeasurementController | null = null;
  private groundDrag: GroundDragController | null = null;
  private readonly measurementListeners = new Set<(state: MeasurementState) => void>();
  private readonly viewModeListeners = new Set<(mode: ViewMode) => void>();
  private animationFrameId: number | null = null;
  private isDestroyed = false;
  private isAvailable = true;
  private lastWidth = 0;
  private lastHeight = 0;
  private onError?: (error: Error) => void;
  private readonly webGLContextLostHandler = (event: Event): void => {
    if (this.isDestroyed) return;

    event.preventDefault();
    this.isAvailable = false;
    this.stopRenderLoop();
    this.onError?.(new Error('WebGL context lost'));
  };
  private readonly webGLContextRestoredHandler = (): void => {
    if (this.isDestroyed || this.isAvailable) return;

    this.onError?.(new Error('WebGL context restored, but viewport recovery is not supported'));
  };

  constructor(options: ViewportOptions) {
    this.container = options.container;
    this.onError = options.onError;

    try {
      this.renderer = this.createRenderer();
      this.scene = this.createScene();
      this.camera = this.createCamera();
      this.planCamera = this.createPlanCamera();
      this.activeCamera = this.camera;
      this.controls = this.createControls();
      this.planControls = this.createPlanControls();
      this.planControls.enabled = false;
      this.activeControls = this.controls;
      this.measurement = new MeasurementController({
        canvas: this.renderer.domElement,
        getCamera: () => this.activeCamera,
        getViewMode: () => this.viewMode,
        addObject: (object) => this.addObject(object),
        removeObject: (object) => this.removeObject(object),
        onChange: (state) => this.emitMeasurementChange(state),
      });
      this.groundDrag = new GroundDragController({
        canvas: this.renderer.domElement,
        getCamera: () => this.activeCamera,
        controls: this.planControls,
      });

      this.setupResizeHandler();
      this.renderer.domElement.addEventListener('webglcontextlost', this.webGLContextLostHandler);
      this.renderer.domElement.addEventListener('webglcontextrestored', this.webGLContextRestoredHandler);
      this.container.appendChild(this.renderer.domElement);
      this.startRenderLoop();
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }

  private createRenderer(): THREE.WebGLRenderer {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    try {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(this.container.clientWidth, this.container.clientHeight);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      return renderer;
    } catch (error) {
      this.attemptCleanup(() => renderer.dispose());
      this.attemptCleanup(() => renderer.forceContextLoss());
      throw error;
    }
  }

  private createScene(): THREE.Scene {
    const scene = new THREE.Scene();
    try {
      scene.background = new THREE.Color(0x1a1a2e);

      this.addLighting(scene);
      this.addGroundGrid(scene);
      this.addAxes(scene);
      this.addReferenceObject(scene);

      return scene;
    } catch (error) {
      this.disposeScene(scene);
      throw error;
    }
  }

  private createCamera(): THREE.PerspectiveCamera {
    const aspect = normalizeViewportAspect(this.container.clientWidth / this.container.clientHeight);
    const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 10000);
    camera.position.set(50, 50, 50);
    camera.lookAt(0, 0, 0);
    return camera;
  }

  private createPlanCamera(): THREE.OrthographicCamera {
    const aspect = this.getViewportAspect();
    const halfHeight = this.planHalfHeightM;
    const camera = new THREE.OrthographicCamera(
      -halfHeight * aspect,
      halfHeight * aspect,
      halfHeight,
      -halfHeight,
      PLAN_NEAR_M,
      10000,
    );
    camera.position.set(0, 100, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    return camera;
  }

  private getViewportAspect(): number {
    return normalizeViewportAspect(this.container.clientWidth / this.container.clientHeight);
  }

  private getViewportCssHeight(): number {
    const containerHeight = this.container.clientHeight;
    if (Number.isFinite(containerHeight) && containerHeight > 0) return containerHeight;
    return this.renderer.domElement.getBoundingClientRect().height;
  }

  private syncMeasurementMarkerScale(viewportHeightCss = this.getViewportCssHeight()): void {
    if (this.isDestroyed || this.viewMode !== 'plan' || !this.measurement) return;
    this.measurement.updatePlanMarkerScale(this.planCamera, viewportHeightCss);
  }

  private createControls(): OrbitControls {
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    try {
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      controls.enablePan = true;
      controls.panSpeed = 1.0;
      controls.enableZoom = true;
      controls.zoomSpeed = 1.0;
      controls.minDistance = 1;
      controls.maxDistance = 5000;
      controls.maxPolarAngle = Math.PI / 2 - 0.01;
      controls.minPolarAngle = 0.01;
      controls.target.set(0, 0, 0);
      controls.update();

      const MIN_CAMERA_Y = 0.1;
      controls.addEventListener('change', () => {
        if (!this.isDestroyed && this.camera.position.y < MIN_CAMERA_Y) {
          this.camera.position.y = MIN_CAMERA_Y;
        }
      });

      return controls;
    } catch (error) {
      this.attemptCleanup(() => controls.dispose());
      throw error;
    }
  }

  private createPlanControls(): OrbitControls {
    const controls = new OrbitControls(this.planCamera, this.renderer.domElement);
    try {
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      controls.enablePan = true;
      controls.panSpeed = 1.0;
      controls.enableZoom = true;
      controls.zoomSpeed = 1.0;
      controls.enableRotate = false;
      controls.screenSpacePanning = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
      controls.touches.ONE = THREE.TOUCH.PAN;
      controls.minPolarAngle = Math.PI / 2;
      controls.maxPolarAngle = Math.PI / 2;
      controls.target.set(0, 0, 0);
      controls.update();

      controls.addEventListener('change', () => {
        if (!this.isDestroyed && this.viewMode === 'plan') {
          this.syncMeasurementMarkerScale();
        }
      });

      return controls;
    } catch (error) {
      this.attemptCleanup(() => controls.dispose());
      throw error;
    }
  }

  private addLighting(scene: THREE.Scene): void {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight1.position.set(100, 100, 50);
    dirLight1.castShadow = true;
    dirLight1.shadow.mapSize.width = 2048;
    dirLight1.shadow.mapSize.height = 2048;
    dirLight1.shadow.camera.near = 1;
    dirLight1.shadow.camera.far = 500;
    dirLight1.shadow.camera.left = -100;
    dirLight1.shadow.camera.right = 100;
    dirLight1.shadow.camera.top = 100;
    dirLight1.shadow.camera.bottom = -100;
    dirLight1.shadow.bias = -0.0005;
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xffffff, 0.3);
    dirLight2.position.set(-50, 50, -100);
    scene.add(dirLight2);

    const hemiLight = new THREE.HemisphereLight(0x88ccff, 0x443322, 0.4);
    scene.add(hemiLight);
  }

  private addGroundGrid(scene: THREE.Scene): void {
    const gridSize = 200;
    const gridDivisions = 40;
    const gridHelper = new THREE.GridHelper(gridSize, gridDivisions, 0x444466, 0x2a2a4a);
    gridHelper.position.y = 0;
    scene.add(gridHelper);

    const majorGrid = new THREE.GridHelper(gridSize, gridDivisions / 4, 0x555588, 0x333355);
    majorGrid.position.y = 0.01;
    scene.add(majorGrid);
  }

  private addAxes(scene: THREE.Scene): void {
    const axesLength = 50;
    const axesHelper = new THREE.AxesHelper(axesLength);
    // Application north maps to Three.js -Z.
    axesHelper.scale.z = -1;
    scene.add(axesHelper);

    const labelPositions = [
      { pos: new THREE.Vector3(axesLength + 2, 0, 0), text: 'X East', color: 0xff4444 },
      { pos: new THREE.Vector3(0, axesLength + 2, 0), text: 'Z Up', color: 0x44ff44 },
      { pos: new THREE.Vector3(0, 0, -(axesLength + 2)), text: 'Y North', color: 0x4444ff },
    ];

    labelPositions.forEach(({ pos, text, color }) => {
      const sprite = this.createTextSprite(text, color);
      sprite.position.copy(pos);
      scene.add(sprite);
    });
  }

  private createTextSprite(text: string, color: number): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    canvas.width = 256;
    canvas.height = 64;
    context.font = 'bold 32px Arial';
    context.fillStyle = '#' + color.toString(16).padStart(6, '0');
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 128, 32);

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;

    const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(20, 5, 1);
    return sprite;
  }

  private addReferenceObject(scene: THREE.Scene): void {
    const geometry = new THREE.BoxGeometry(10, 10, 10);
    const material = new THREE.MeshStandardMaterial({
      color: 0x00aaff,
      metalness: 0.3,
      roughness: 0.6,
    });
    const cube = new THREE.Mesh(geometry, material);
    cube.position.set(0, 5, 0);
    cube.castShadow = true;
    cube.receiveShadow = true;
    cube.userData = { isReferenceObject: true, name: 'B1 Test Cube' };
    scene.add(cube);

    const edgeGeometry = new THREE.EdgesGeometry(geometry);
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x0066cc, linewidth: 2 });
    const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
    edges.position.copy(cube.position);
    edges.userData = { isReferenceObject: true, name: 'B1 Test Cube Edges' };
    scene.add(edges);
  }

  public frameBounds(bounds: SceneBoundingBoxM): void {
    // A new authoritative bounds set means a new site; the old measurement is stale.
    this.clearMeasurement();
    this.lastBounds = bounds;

    if (this.viewMode === 'plan') {
      this.applyPlanFrame(bounds);
      this.perspectiveNeedsFrame = true;
    } else {
      this.framePerspectiveCamera(bounds);
      this.planNeedsFrame = true;
    }
  }

  private framePerspectiveCamera(bounds: SceneBoundingBoxM): void {
    const center = appToThree({
      x: (bounds.min.x + bounds.max.x) / 2,
      y: (bounds.min.y + bounds.max.y) / 2,
      z: (bounds.min.z + bounds.max.z) / 2,
    });
    const width = bounds.max.x - bounds.min.x;
    const depth = bounds.max.y - bounds.min.y;
    const height = bounds.max.z - bounds.min.z;
    const radius = Math.max(Math.sqrt(width * width + depth * depth + height * height) / 2, 1);
    const verticalFov = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * this.camera.aspect);
    const distance = radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2);
    this.controls.target.copy(new THREE.Vector3(center.x, center.y, center.z));
    const offset = new THREE.Vector3(0.5, 0.65, 0.5).setLength(distance);
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  private applyPlanFrame(bounds: SceneBoundingBoxM): void {
    const fit = configurePlanCamera(this.planCamera, bounds, this.getViewportAspect());
    this.planHalfHeightM = fit.halfHeightM;
    this.planControls.target.set(fit.target.x, fit.target.y, fit.target.z);
    this.planControls.update();
    this.syncMeasurementMarkerScale();
  }

  public getViewMode(): ViewMode {
    return this.viewMode;
  }

  /**
   * Switches the active camera without recreating the scene or renderer.
   * Each camera and its controls keep their own state across switches. If a new
   * site was framed while the other mode was active, that camera is reframed
   * from the latest bounds the first time it becomes active again.
   */
  public setViewMode(mode: ViewMode): void {
    if (mode === this.viewMode) return;

    if (mode === 'plan') {
      if (this.planNeedsFrame && this.lastBounds) {
        this.applyPlanFrame(this.lastBounds);
      }
      this.planNeedsFrame = false;
      this.viewMode = 'plan';
      this.activeCamera = this.planCamera;
      this.activeControls = this.planControls;
      this.controls.enabled = false;
      this.planControls.enabled = true;
      this.planControls.update();
    } else {
      if (this.perspectiveNeedsFrame && this.lastBounds) {
        this.framePerspectiveCamera(this.lastBounds);
      }
      this.perspectiveNeedsFrame = false;
      this.viewMode = '3d';
      this.activeCamera = this.camera;
      this.activeControls = this.controls;
      this.planControls.enabled = false;
      this.controls.enabled = true;
      this.controls.update();
    }

    // Leaving plan mode must never leave a measurement armed or visible.
    this.measurement?.handleViewModeChange(mode);
    this.groundDrag?.setHandler(null);
    this.syncMeasurementMarkerScale();
    this.emitViewModeChange(mode);
  }

  public getMeasurement(): MeasurementState {
    return this.measurement?.getState() ?? IDLE_MEASUREMENT_STATE;
  }

  /** Starts a fresh plan measurement. Returns false outside plan mode. */
  public beginMeasurement(): boolean {
    if (this.isDestroyed || !this.isAvailable) return false;
    return this.measurement?.begin() ?? false;
  }

  /** Removes a partial or completed measurement and its overlay. */
  public clearMeasurement(): void {
    if (this.isDestroyed) return;
    this.measurement?.clear();
  }

  /** Sends plan-view drags to the handler instead of panning. Null restores panning. */
  public setGroundDrag(handler: GroundDragHandler | null): void {
    if (this.isDestroyed) return;
    this.groundDrag?.setHandler(this.viewMode === 'plan' ? handler : null);
  }

  public onMeasurementChange(listener: (state: MeasurementState) => void): () => void {
    this.measurementListeners.add(listener);
    return () => {
      this.measurementListeners.delete(listener);
    };
  }

  public onViewModeChange(listener: (mode: ViewMode) => void): () => void {
    this.viewModeListeners.add(listener);
    return () => {
      this.viewModeListeners.delete(listener);
    };
  }

  private emitMeasurementChange(state: MeasurementState): void {
    const snapshot = cloneMeasurementState(state);
    for (const listener of [...this.measurementListeners]) listener(snapshot);
  }

  private emitViewModeChange(mode: ViewMode): void {
    for (const listener of [...this.viewModeListeners]) listener(mode);
  }

  public removeReferenceObject(): void {
    const references = this.scene.children.filter((child) => child.userData.isReferenceObject === true);
    references.forEach((object) => {
      this.scene.remove(object);
      this.disposeObject(object);
    });
  }

  private setupResizeHandler(): void {
    const handleResize = (): void => {
      if (this.isDestroyed) return;

      const width = this.container.clientWidth;
      const height = this.container.clientHeight;

      if (width === this.lastWidth && height === this.lastHeight) return;
      if (width <= 0 || height <= 0) return;

      this.lastWidth = width;
      this.lastHeight = height;

      const aspect = normalizeViewportAspect(width / height);
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();

      this.planCamera.left = -this.planHalfHeightM * aspect;
      this.planCamera.right = this.planHalfHeightM * aspect;
      this.planCamera.top = this.planHalfHeightM;
      this.planCamera.bottom = -this.planHalfHeightM;
      this.planCamera.updateProjectionMatrix();

      this.renderer.setSize(width, height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.syncMeasurementMarkerScale(height);
    };

    window.addEventListener('resize', handleResize);
    this.resizeHandler = handleResize;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(handleResize);
      this.resizeObserver.observe(this.container);
    }
  }

  private resizeHandler: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private startRenderLoop(): void {
    const animate = (): void => {
      if (this.isDestroyed || !this.isAvailable) {
        this.animationFrameId = null;
        return;
      }

      this.animationFrameId = requestAnimationFrame(animate);

      this.activeControls.update();
      this.syncMeasurementMarkerScale();

      this.renderer.render(this.scene, this.activeCamera);
    };

    animate();
  }

  private stopRenderLoop(): void {
    if (this.animationFrameId === null) return;

    const animationFrameId = this.animationFrameId;
    this.animationFrameId = null;
    this.attemptCleanup(() => cancelAnimationFrame(animationFrameId));
  }

  /**
   * Adds an object to the viewport scene.
   * @param object - Three.js Object3D in Three.js coordinates (X-East, Y-Up, Z-South).
   *   Application coordinates (X-East, Y-North, Z-Up) must be converted using
   *   the coordinate conversion utility (appToThree) before being assigned to the object.
   */
  public addObject(object: THREE.Object3D): void {
    this.scene.add(object);
  }

  /**
   * Removes an object from the viewport scene and disposes its geometries and materials.
   * @param object - The exact Three.js Object3D instance previously added via addObject().
   *   The object must be in Three.js coordinates (X-East, Y-Up, Z-South).
   */
  public removeObject(object: THREE.Object3D): void {
    this.scene.remove(object);
    this.disposeObject(object);
  }

  public getScene(): THREE.Scene {
    return this.scene;
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  /** Returns the camera currently used for rendering. */
  public getActiveCamera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.activeCamera;
  }

  /** Returns the controls attached to the active camera. */
  public getControls(): OrbitControls {
    return this.activeControls;
  }

  public getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  public setCameraPosition(x: number, y: number, z: number): void {
    const threePos = appToThree({ x, y, z });
    this.camera.position.set(threePos.x, threePos.y, threePos.z);
  }

  public setTarget(x: number, y: number, z: number): void {
    const threePos = appToThree({ x, y, z });
    this.controls.target.set(threePos.x, threePos.y, threePos.z);
    this.controls.update();
  }

  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      } else if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      } else if (child instanceof THREE.Sprite) {
        child.material.dispose();
        if ((child.material as THREE.SpriteMaterial).map) {
          (child.material as THREE.SpriteMaterial).map!.dispose();
        }
      }
    });
  }

  public destroy(): void {
    if (this.isDestroyed) return;
    this.cleanup();
  }

  private cleanup(): void {
    this.isDestroyed = true;
    this.isAvailable = false;

    if (this.renderer) {
      this.attemptCleanup(() =>
        this.renderer.domElement.removeEventListener('webglcontextlost', this.webGLContextLostHandler),
      );
      this.attemptCleanup(() =>
        this.renderer.domElement.removeEventListener('webglcontextrestored', this.webGLContextRestoredHandler),
      );
    }

    this.stopRenderLoop();

    const measurement = this.measurement;
    this.measurement = null;
    if (measurement) {
      this.attemptCleanup(() => measurement.destroy());
    }
    const groundDrag = this.groundDrag;
    this.groundDrag = null;
    if (groundDrag) {
      this.attemptCleanup(() => groundDrag.destroy());
    }
    this.measurementListeners.clear();
    this.viewModeListeners.clear();

    if (this.resizeHandler) {
      const resizeHandler = this.resizeHandler;
      this.resizeHandler = null;
      this.attemptCleanup(() => window.removeEventListener('resize', resizeHandler));
    }

    if (this.resizeObserver) {
      const resizeObserver = this.resizeObserver;
      this.resizeObserver = null;
      this.attemptCleanup(() => resizeObserver.disconnect());
    }

    if (this.controls) {
      this.attemptCleanup(() => this.controls.dispose());
    }

    if (this.planControls) {
      this.attemptCleanup(() => this.planControls.dispose());
    }

    if (this.scene) {
      this.disposeScene(this.scene);
    }

    if (this.renderer) {
      this.attemptCleanup(() => this.renderer.dispose());
      this.attemptCleanup(() => this.renderer.forceContextLoss());

      if (this.renderer.domElement.parentElement) {
        this.attemptCleanup(() =>
          this.renderer.domElement.parentElement?.removeChild(this.renderer.domElement),
        );
      }
    }
  }

  private disposeScene(scene: THREE.Scene): void {
    this.attemptCleanup(() => {
      scene.traverse((child) => this.attemptCleanup(() => this.disposeObject(child)));
    });
  }

  private attemptCleanup(action: () => void): void {
    try {
      action();
    } catch (error) {
      console.error('Viewport cleanup failed:', error);
    }
  }
}
