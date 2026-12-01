/**
 * 自实现 Live2D Cubism 2 运行时封装 — 不依赖任何 loader 库，直接驱动
 * 自托管的 Cubism 2 core（/live2d/core/live2d.min.js）：
 *
 *  - 模型加载：index.json → .moc / 贴图 / .mtn 动作 / physics.json
 *  - 渲染循环：动作队列(空闲随机 idle、点击插播) → 注视叠加 → 物理 → draw
 *  - 交互：全页注视、按头部与身体命中区切换表情或动作
 *
 * 完全掌控每一帧的参数管线，不再受第三方 adapter 的 loadParam 顺序约束。
 *
 * Ported from AdingApkgg/i (apps/web/src/lib/live2d); keep the two in sync.
 */

/* biome-ignore-all lint/suspicious/noExplicitAny: Cubism 2 core has no types */

interface CoreGlobals {
  Live2D: any;
  Live2DModelWebGL: any;
  Live2DMotion: any;
  AMotion: any;
  MotionQueueManager: any;
  PhysicsHair: any;
  UtSystem: any;
}
const core = () => window as unknown as CoreGlobals & Window;

let corePromise: Promise<void> | null = null;

/** Load the self-hosted Cubism 2 core script once. */
export function loadCore(src = "/live2d/core/live2d.min.js"): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (core().Live2DModelWebGL) return Promise.resolve();
  if (!corePromise) {
    corePromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => {
        s.remove();
        corePromise = null; // 允许下次挂载重试（否则整个会话永久失败）
        reject(new Error("live2d core load failed"));
      };
      document.head.appendChild(s);
    });
  }
  return corePromise;
}

interface ModelJson {
  model: string;
  textures: string[];
  physics?: string;
  motions?: Record<string, { file: string; fade_in?: number; fade_out?: number }[]>;
  expressions?: { file: string }[];
  hit_areas?: { name: string; id: string }[];
  /** head_x/body_x 是左上角，head_y/body_y 是右下角。自定义命中矩形（bilibili-22/33、少前等模型），逻辑视图坐标(≈clip, y 朝上)。 */
  hit_areas_custom?: Record<string, [number, number]>;
  layout?: Record<string, number>;
}

type HitArea = { name: "head" | "body"; custom: boolean };

interface ExpressionJson {
  fade_in?: number;
  fade_out?: number;
  params?: { id: string; calc?: "add" | "mult" | "set"; val: number; def?: number }[];
}

/** Use the core's own motion fading for Cubism 2 expression parameter blends. */
function createExpression({ fade_in, fade_out, params }: ExpressionJson) {
  const motion = new (core().AMotion)();
  motion.setFadeIn(fade_in && fade_in > 0 ? fade_in : 1000);
  motion.setFadeOut(fade_out && fade_out > 0 ? fade_out : 1000);
  const parameters = [...(params ?? [])].reverse();
  motion.updateParamExe = (model: any, _time: number, weight: number) => {
    for (const { id, calc, val, def } of parameters) {
      if (calc === "set") model.setParamFloat(id, val, weight);
      else if (calc === "mult") model.multParamFloat(id, val / (def || 1), weight);
      else model.addToParamFloat(id, val - (def ?? 0), weight);
    }
  };
  return motion;
}

interface PhysicsJson {
  physics_hair?: {
    setup: { length: number; regist: number; mass: number };
    src: { id: string; ptype: string; scale: number; weight: number }[];
    targets: { id: string; ptype: string; scale: number; weight: number }[];
  }[];
}

async function fetchBuf(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // CDN 贴图需带 CORS，否则 texImage2D 因画布污染抛错
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`texture ${url}`));
    img.src = url;
  });
}

export interface TapResult {
  hitArea: string | null;
}

/**
 * model matrix：contain-fit 到画布（L2Dwidget 式，忽略 json layout — 那是旧框架
 * viewMatrix 语义，直接当 clip 变换会放大裁切）。带纵横比补偿，模型像素保持正方；
 * 水平居中、垂直贴顶（看板娘露头身，底边裁脚）。
 */
function fitMatrix(modelCanvasWidth: number, aspect: number): Float32Array<ArrayBuffer> {
  // x 方向铺满：sx=2/cw；y 保持正方形像素：sy = sx * aspect
  const sx = 2 / modelCanvasWidth;
  const sy = sx * aspect;
  const tx = -(sx * modelCanvasWidth) / 2; // 水平居中
  const ty = 1; // 模型顶(y_m=0)贴 clip 顶(+1)
  // 列主序：x' = sx·x + tx，y' = -sy·y + ty（模型画布 y 向下 → clip y 向上）
  return new Float32Array([sx, 0, 0, 0, 0, -sy, 0, 0, 0, 0, 1, 0, tx, ty, 0, 1]);
}

/** Everything one model needs, built off to the side and swapped in whole. */
interface LoadedModel {
  model: any;
  settings: ModelJson;
  base: string;
  textures: WebGLTexture[];
  physics: any[];
  motionMgr: any;
}

/** Redraws at most this often; motions and physics are time-based, so fewer frames only means less GPU work. */
const FRAME_INTERVAL_MS = 1000 / 30;
/** Alpha (0–255) above which a pixel counts as part of the character for hit testing. */
const HIT_ALPHA = 16;

export class Cubism2Mascot {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private model: any = null;
  private settings: ModelJson | null = null;
  private base = "";
  private motionMgr: any = null;
  private expressionMgr: any = null;
  private expressionCache = new Map<string, Promise<any>>();
  private expressionRequest = 0;
  private pointerLeftAt: number | null = null;
  /** url → Promise<motion>：并发未命中也只 fetch 一次。 */
  private motionCache = new Map<string, Promise<any>>();
  /** Motion files that failed once: skipped for the rest of the session instead of refetched every frame. */
  private failedMotions = new Set<string>();
  private physics: any[] = [];
  private textures: WebGLTexture[] = [];
  /** Rebuilt per commit and per resize, so the model on screen never shares one with the next. */
  private matrix = new Float32Array(16);
  /** Drawing-buffer size to switch to on the next drawn frame (see resize). */
  private pendingSize: { width: number; height: number } | null = null;
  private raf = 0;
  private lastDraw = 0;
  private dead = false;
  /** Loop stopped on purpose (see setSuspended); distinct from dead. */
  private suspended = false;
  /** An interactive request may supersede pending idle, but not another tap. */
  private pendingMotion: { interactive: boolean } | null = null;
  private interactiveMotion = false;
  /** 注视目标与当前值（-1..1），loop 内做平滑插值。 */
  private gazeTarget = { x: 0, y: 0 };
  private gazeNow = { x: 0, y: 0 };

  private onContextLost = (e: Event) => {
    // 上下文丢失后 gl 全变 no-op，停掉循环省电；恢复需重挂组件。
    e.preventDefault();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.settleRequests();
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("webgl unavailable");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", this.onContextLost);
  }

  /** Pending photo callbacks, all answered by the next drawn frame. */
  private photoRequests: ((dataUrl: string) => void)[] = [];
  /** The latest hit-test probe; a newer one supersedes it. */
  private hitProbe: { x: number; y: number; resolve: (hit: boolean) => void } | null = null;

  async load(src: string): Promise<void> {
    await loadCore();
    if (this.dead) return;
    const w = core();
    w.Live2D.init();
    w.Live2D.setGL(this.gl);
    const loaded = await this.loadModelAssets(src);
    if (!loaded) return;
    this.commit(loaded);
    if (!this.raf && !this.suspended) this.startLoop();
  }

  /**
   * Stops the render loop entirely — no frames, no rAF callbacks — until
   * resumed. The last drawn frame stays on screen. Used while the chart
   * preview plays, which needs every frame it can get.
   */
  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended || this.dead) return;
    this.suspended = suspended;
    if (suspended) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.settleRequests();
    } else if (this.model && !this.raf) {
      this.startLoop();
    }
  }

  /**
   * 热切换模型（换装/换人）：同一 canvas/GL。The new model is built while the
   * old one keeps animating and swapped in only once complete, so the loop
   * never draws a half-loaded model, and a failed load (rejected here) leaves
   * the old one in place.
   */
  async switchModel(src: string): Promise<void> {
    if (this.dead) return;
    const loaded = await this.loadModelAssets(src);
    if (!loaded) return;
    for (const t of this.textures) this.gl.deleteTexture(t);
    this.motionCache.clear();
    this.commit(loaded);
  }

  private commit(loaded: LoadedModel): void {
    this.model = loaded.model;
    this.settings = loaded.settings;
    this.base = loaded.base;
    this.textures = loaded.textures;
    this.physics = loaded.physics;
    this.motionMgr = loaded.motionMgr;
    this.pendingMotion = null;
    this.interactiveMotion = false;
    this.expressionMgr = new (core().MotionQueueManager)();
    this.expressionCache.clear();
    this.fitModel();
  }

  private fitModel(): void {
    if (!this.model) return;
    this.matrix = fitMatrix(this.model.getCanvasWidth(), this.canvas.width / this.canvas.height);
    this.model.setMatrix(this.matrix);
  }

  /**
   * Changes the drawing-buffer size (device px) without rebuilding anything —
   * the same engine follows her from the corner onto the mascot page. Applied
   * inside the next drawn frame: resizing clears the buffer, and doing it right
   * before a draw means no blank frame ever reaches the screen. Until then the
   * old frame is just scaled with the element.
   */
  resize(width: number, height: number): void {
    if (this.dead || width < 1 || height < 1) return;
    if (!this.pendingSize && width === this.canvas.width && height === this.canvas.height) return;
    if (!this.model) {
      // Nothing drawn yet, so nothing to lose: apply now.
      this.canvas.width = width;
      this.canvas.height = height;
      this.pendingSize = null;
      return;
    }
    this.pendingSize = { width, height };
  }

  /** 截取当前帧（透明背景 PNG dataURL）；"" when nothing can be drawn. */
  takePhoto(): Promise<string> {
    if (!this.model || !this.raf) return Promise.resolve("");
    return new Promise((resolve) => {
      this.photoRequests.push(resolve);
    });
  }

  /**
   * Whether the character is drawn at (x, y), CSS px relative to the canvas.
   * Answered from the next drawn frame by reading that one pixel's alpha, so
   * the transparent parts of the canvas can let clicks through to the page.
   */
  probe(x: number, y: number): Promise<boolean> {
    if (!this.model || !this.raf) return Promise.resolve(false);
    this.hitProbe?.resolve(false);
    return new Promise((resolve) => {
      this.hitProbe = { x, y, resolve };
    });
  }

  /** Answers every outstanding request with "nothing", e.g. once the loop has stopped for good. */
  private settleRequests(): void {
    for (const resolve of this.photoRequests) resolve("");
    this.photoRequests = [];
    this.hitProbe?.resolve(false);
    this.hitProbe = null;
  }

  private deleteTextures(textures: WebGLTexture[]): void {
    for (const t of textures) this.gl.deleteTexture(t);
  }

  /** Builds a model without touching the one on screen; null if the engine died meanwhile. */
  private async loadModelAssets(src: string): Promise<LoadedModel | null> {
    const w = core();
    const base = src.slice(0, src.lastIndexOf("/") + 1);
    const settings = (await (await fetch(src)).json()) as ModelJson;
    if (this.dead) return null;

    // --- model ---
    const moc = await fetchBuf(base + settings.model);
    if (this.dead) return null;
    const model = w.Live2DModelWebGL.loadModel(moc);
    // 关键：先快照 moc 默认参数作为基线。否则循环首帧 loadParam 会载入
    // 未初始化(全零)参数，部件形变整体错乱（官方框架加载后同样先 saveParam）。
    model.saveParam();

    // --- textures ---
    const gl = this.gl;
    const images = await Promise.all(settings.textures.map((t) => loadImage(base + t)));
    if (this.dead) return null;
    const textures: WebGLTexture[] = [];
    images.forEach((img, i) => {
      const tex = gl.createTexture();
      if (!tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1); // Cubism2 UV 以左下为原点，必须翻转
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      model.setTexture(i, tex);
      textures.push(tex);
    });

    // --- model matrix: fitted in commit() to the canvas size at that moment ---

    // --- physics ---
    const physics: any[] = [];
    if (settings.physics) {
      try {
        const pj = (await (await fetch(base + settings.physics)).json()) as PhysicsJson;
        if (this.dead) {
          this.deleteTextures(textures);
          return null;
        }
        const PH = w.PhysicsHair;
        const srcType = (t: string) =>
          t === "x" ? PH.Src.SRC_TO_X : t === "y" ? PH.Src.SRC_TO_Y : PH.Src.SRC_TO_G_ANGLE;
        for (const h of pj.physics_hair ?? []) {
          const p = new PH();
          p.setup(h.setup.length, h.setup.regist, h.setup.mass);
          for (const sp of h.src) p.addSrcParam(srcType(sp.ptype), sp.id, sp.scale, sp.weight);
          for (const tp of h.targets)
            p.addTargetParam(PH.Target.TARGET_FROM_ANGLE, tp.id, tp.scale, tp.weight);
          physics.push(p);
        }
      } catch {
        /* physics 失败不致命 */
      }
    }

    return { model, settings, base, textures, physics, motionMgr: new w.MotionQueueManager() };
  }

  private async startRandomMotion(group: string, interactive = false): Promise<void> {
    const groups = this.settings?.motions;
    const entries = (groups?.[group] ?? (interactive ? groups?.[""] : undefined))?.filter(
      (motion) => !this.failedMotions.has(this.base + motion.file)
    );
    if (!entries?.length || this.dead) return;
    if (this.pendingMotion && (!interactive || this.pendingMotion.interactive)) return;
    if (interactive && this.interactiveMotion && !this.motionMgr.isFinished()) return;

    const request = { interactive };
    this.pendingMotion = request;
    const entry = entries[Math.floor(Math.random() * entries.length)]!;
    const motionMgr = this.motionMgr;
    const url = this.base + entry.file;
    try {
      let motionPromise = this.motionCache.get(url);
      if (!motionPromise) {
        motionPromise = fetchBuf(url).then((bytes) => core().Live2DMotion.loadMotion(bytes));
        this.motionCache.set(url, motionPromise);
      }
      const motion = await motionPromise;
      if (!this.dead && this.pendingMotion === request) {
        motion.setFadeIn(entry.fade_in ?? 500);
        motion.setFadeOut(entry.fade_out ?? 500);
        motionMgr.startMotion(motion, false);
        this.interactiveMotion = interactive;
      }
    } catch {
      if (this.motionMgr === motionMgr) {
        this.failedMotions.add(url);
        this.motionCache.delete(url);
      }
    } finally {
      if (this.pendingMotion === request) this.pendingMotion = null;
    }
  }

  private async startRandomExpression(): Promise<void> {
    const expressions = this.settings?.expressions;
    if (!expressions?.length || this.dead) return;
    const entry = expressions[Math.floor(Math.random() * expressions.length)]!;
    const url = this.base + entry.file;
    const manager = this.expressionMgr;
    const request = ++this.expressionRequest;
    try {
      let expression = this.expressionCache.get(url);
      if (!expression) {
        expression = fetch(url).then(async (response) => {
          if (!response.ok) throw new Error(`expression ${response.status}`);
          return createExpression(await response.json() as ExpressionJson);
        });
        this.expressionCache.set(url, expression);
      }
      const motion = await expression;
      if (!this.dead && this.expressionMgr === manager && this.expressionRequest === request) {
        manager.startMotion(motion, false);
      }
    } catch {
      if (this.expressionMgr === manager) this.expressionCache.delete(url);
    }
  }

  /** 全页注视目标（-1..1，y 朝上）。 */
  setGaze(x: number, y: number): void {
    this.pointerLeftAt = null;
    this.gazeTarget.x = Math.max(-1, Math.min(1, x));
    this.gazeTarget.y = Math.max(-1, Math.min(1, y));
  }

  pointerLeftWindow(): void {
    this.setGaze(0, 0);
    this.pointerLeftAt = performance.now();
  }

  /** Hit areas decide whether the model plays a motion or changes expression. */
  tap(px: number, py: number, cssW: number, cssH: number): TapResult {
    const hit = this.hitTest(px, py, cssW, cssH);
    if (hit?.name === "body") void this.startRandomMotion("tap_body", true);
    if (hit?.name === "head") {
      if (hit.custom) void this.startRandomMotion("flick_head", true);
      else void this.startRandomExpression();
    }
    return { hitArea: hit?.name ?? null };
  }

  private hitTest(px: number, py: number, cssW: number, cssH: number): HitArea | null {
    if (cssW <= 0 || cssH <= 0) return null;
    const clipX = (px / cssW) * 2 - 1;
    const clipY = 1 - (py / cssH) * 2;
    const areas = this.settings?.hit_areas;
    const custom = this.settings?.hit_areas_custom;
    const model = this.model;
    const mx = (clipX - this.matrix[12]!) / this.matrix[0]!;
    const my = (clipY - this.matrix[13]!) / this.matrix[5]!;

    for (const name of ["head", "body"] as const) {
      const area = areas?.find((item) => item.name === name);
      const index = area && model ? model.getDrawDataIndex(area.id) : -1;
      if (index < 0) continue;
      const points: ArrayLike<number> = model.getTransformedPoints(index);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < points.length; i += 2) {
        minX = Math.min(minX, points[i]!);
        maxX = Math.max(maxX, points[i]!);
        minY = Math.min(minY, points[i + 1]!);
        maxY = Math.max(maxY, points[i + 1]!);
      }
      if (mx >= minX && mx <= maxX && my >= minY && my <= maxY) return { name, custom: false };
    }

    for (const name of ["head", "body"] as const) {
      const topLeft = custom?.[`${name}_x`];
      const bottomRight = custom?.[`${name}_y`];
      if (
        topLeft && bottomRight &&
        clipX >= topLeft[0] && clipX <= bottomRight[0] &&
        clipY <= topLeft[1] && clipY >= bottomRight[1]
      ) return { name, custom: true };
    }
    return null;
  }

  private startLoop(): void {
    const gl = this.gl;
    const w = core();
    const tick = (now: number) => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(tick);
      const m = this.model;
      if (!m) return;
      // Nothing to see while another element (the chart preview) is fullscreen.
      if (document.fullscreenElement) {
        this.settleRequests();
        return;
      }
      if (now - this.lastDraw < FRAME_INTERVAL_MS - 1) return;
      this.lastDraw = now;

      if (this.pendingSize) {
        this.canvas.width = this.pendingSize.width;
        this.canvas.height = this.pendingSize.height;
        this.pendingSize = null;
        this.fitModel();
      }

      const timeMSec = w.UtSystem.getUserTimeMSec();

      // 1) 动作管线（自有快照语义）
      m.loadParam();
      if (this.motionMgr.isFinished()) {
        const sleepy = this.pointerLeftAt !== null && now - this.pointerLeftAt >= 50_000 &&
          this.settings?.motions?.sleepy?.some((motion) => !this.failedMotions.has(this.base + motion.file));
        void this.startRandomMotion(sleepy ? "sleepy" : "idle");
      } else {
        this.motionMgr.updateParam(m);
      }
      m.saveParam();
      this.expressionMgr.updateParam(m);

      // 2) 注视叠加（加法混合，动作与跟随共存）
      const g = this.gazeNow;
      g.x += (this.gazeTarget.x - g.x) * 0.12;
      g.y += (this.gazeTarget.y - g.y) * 0.12;
      m.addToParamFloat("PARAM_ANGLE_X", g.x * 30, 1);
      m.addToParamFloat("PARAM_ANGLE_Y", g.y * 30, 1);
      m.addToParamFloat("PARAM_BODY_ANGLE_X", g.x * 10, 1);
      m.addToParamFloat("PARAM_EYE_BALL_X", g.x, 1);
      m.addToParamFloat("PARAM_EYE_BALL_Y", g.y, 1);

      // 3) 物理（头发等摆动）
      for (const p of this.physics) p.update(m, timeMSec);

      // 4) 绘制（透明背景）
      m.update();
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      m.draw();
      // Both read the frame just drawn, before it is composited and cleared —
      // no need for preserveDrawingBuffer.
      if (this.hitProbe) {
        const { x, y, resolve } = this.hitProbe;
        this.hitProbe = null;
        const rect = this.canvas.getBoundingClientRect();
        const px = Math.floor((x / rect.width) * this.canvas.width);
        const py = this.canvas.height - 1 - Math.floor((y / rect.height) * this.canvas.height);
        const pixel = new Uint8Array(4);
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        resolve((pixel[3] ?? 0) > HIT_ALPHA);
      }
      if (this.photoRequests.length) {
        const requests = this.photoRequests;
        this.photoRequests = [];
        let url = "";
        try {
          url = this.canvas.toDataURL("image/png"); // draw 同帧内取，无需 preserveDrawingBuffer
        } catch {
          /* tainted or lost: answer with "" */
        }
        for (const resolve of requests) resolve(url);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy(): void {
    this.dead = true;
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.settleRequests();
    this.deleteTextures(this.textures);
    this.textures = [];
    this.motionCache.clear();
    this.expressionCache.clear();
    this.model = null;
    // Free the context now: hiding and re-showing the mascot creates a new
    // canvas each time, and browsers cap live WebGL contexts per page.
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
