/* Water Drops — Minha Folha · SÓ ONDAS
 *
 * Ao clicar, cria APENAS: mancha úmida leve + 2 ou 3 ondas (Ripple)
 * que expandem a partir do clique e somem.
 * Não há gota caindo, ponto central, bolha, respingos, jato ou escorrido.
 */

type DropType = "primary" | "nav" | "icon" | "check" | "destructive" | "tile" | "default";
type Rgb = [number, number, number];

interface Palette {
  tint: Rgb;
  rim: Rgb;
  shadow: Rgb;
  highlight: Rgb;
}

interface Profile {
  scale: number;
  fall: number;
  rings: number;
  crown: number;
  jet: boolean;
  bead: boolean;
  runner: false;
  echoes: number;
}

interface WaterDropsAPI {
  click: (x: number, y: number, type?: DropType) => void;
  drop: (x: number, y: number, type?: DropType) => void;
  ripple: (x: number, y: number, scale?: number) => void;
  splash: (x: number, y: number) => void;
  brush: (x: number, y: number) => void;
  soak: (x: number, y: number) => void;
  droplets: (x: number, y: number) => void;
  setEnabled: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  configure: (next: Record<string, unknown>) => void;
  destroy: () => void;
}

declare global {
  interface Window {
    WaterDrops?: WaterDropsAPI;
    InkAnimations?: WaterDropsAPI;
  }
}

const TAU = Math.PI * 2;

const CONFIG = {
  enabled: true,
  respectReducedMotion: true,
  maxEntities: 400,
  colors: {
    light: { tint: "#ae8950", rim: "#80643b", shadow: "#29271f", highlight: "#ffffff" },
    dark: { tint: "#dfc28b", rim: "#c5a46a", shadow: "#080909", highlight: "#ffffff" },
  },
  wet: { radius: 34, duration: 650 },
  ripple: { maxRadius: 46, duration: 950, stagger: 95, lineWidth: 2.2 },
  // SÓ ONDAS — para todos os tipos: sem coroa, sem jato, sem bolha,
  // sem escorrido, sem ecos e sem queda. Mantém scale para o tamanho das ondas.
  profiles: {
    primary: { scale: 1.0, fall: 0, rings: 3, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    nav: { scale: 0.85, fall: 0, rings: 2, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    icon: { scale: 0.7, fall: 0, rings: 2, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    check: { scale: 0.85, fall: 0, rings: 3, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    destructive: { scale: 1.3, fall: 0, rings: 3, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    tile: { scale: 1.0, fall: 0, rings: 3, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
    default: { scale: 0.8, fall: 0, rings: 2, crown: 0, jet: false, bead: false, runner: false, echoes: 0 },
  } as Record<DropType, Profile>,
};

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let animationId: number | null = null;
let lastTime = 0;
let reducedMotion = false;
let resizeListenerInstalled = false;
let clickListenerInstalled = false;

let ripples: Ripple[] = [];

const prefs = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
if (prefs) reducedMotion = prefs.matches;

const onPrefsChange = (e: MediaQueryListEvent | MediaQueryList) => {
  reducedMotion = e.matches;
  if (reducedMotion && CONFIG.respectReducedMotion) clearAll();
};
if (prefs) {
  if (typeof prefs.addEventListener === "function") prefs.addEventListener("change", onPrefsChange);
  else if (typeof (prefs as MediaQueryList & { addListener?: (cb: (e: MediaQueryListEvent) => void) => void }).addListener === "function") {
    (prefs as MediaQueryList & { addListener: (cb: (e: MediaQueryListEvent) => void) => void }).addListener(onPrefsChange as (e: MediaQueryListEvent) => void);
  }
}

function canAnimate() {
  if (!CONFIG.enabled) return false;
  if (CONFIG.respectReducedMotion && reducedMotion) return false;
  return true;
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function hexToRgb(hex: string): Rgb {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgba(c: Rgb, a: number) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

function getPalette(): Palette {
  const dark = document.body.classList.contains("dark");
  const c = dark ? CONFIG.colors.dark : CONFIG.colors.light;
  return {
    tint: hexToRgb(c.tint),
    rim: hexToRgb(c.rim),
    shadow: hexToRgb(c.shadow),
    highlight: hexToRgb(c.highlight),
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>) {
  for (const key of Object.keys(source)) {
    if (isPlainObject(source[key]) && isPlainObject(target[key])) deepMerge(target[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
    else target[key] = source[key];
  }
  return target;
}

function resizeCanvas() {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = `
      position: fixed;
      top: 0; left: 0;
      width: 100%; height: 100%;
      pointer-events: none;
      z-index: 9999;
    `;
  ctx = canvas.getContext("2d");
  resizeCanvas();
  document.body.appendChild(canvas);
  if (!resizeListenerInstalled) {
    window.addEventListener("resize", resizeCanvas);
    resizeListenerInstalled = true;
  }
}

function clearAll() {
  ripples = [];
}

// Mancha úmida (wet) ou onda com relevo: luz no lado superior esquerdo, sombra no oposto.
// Sem ponto central, sem bolha, sem gota parada.
class Ripple {
  x: number;
  y: number;
  pal: Palette;
  maxR: number;
  delay: number;
  dur: number;
  lw: number;
  strength: number;
  wet: boolean;
  life = 0;
  p = 0;
  started = false;
  constructor(x: number, y: number, pal: Palette, o: { maxRadius: number; delay?: number; duration: number; lineWidth?: number; strength?: number; wet?: boolean }) {
    this.x = x;
    this.y = y;
    this.pal = pal;
    this.maxR = o.maxRadius;
    this.delay = o.delay || 0;
    this.dur = o.duration;
    this.lw = o.lineWidth || 1;
    this.strength = o.strength == null ? 1 : o.strength;
    this.wet = !!o.wet;
    this.life = 0;
    this.p = 0;
    this.started = false;
  }

  update(dt: number) {
    this.life += dt;
    if (this.life < this.delay) return true;
    this.started = true;
    this.p = Math.min(1, (this.life - this.delay) / this.dur);
    return this.p < 1;
  }

  draw() {
    if (!ctx) return;
    if (!this.started) return;
    const p = this.p;
    const r = this.maxR * easeOutCubic(p);
    const a = this.strength * Math.min(1, p / 0.06) * Math.pow(1 - p, 1.5);
    if (r < 0.5 || a <= 0.01) return;

    const pal = this.pal;
    ctx.save();

    if (this.wet) {
      const g = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
      g.addColorStop(0, rgba(pal.tint, 0));
      g.addColorStop(0.7, rgba(pal.tint, 0.05 * a));
      g.addColorStop(1, rgba(pal.tint, 0.16 * a));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r, 0, TAU);
      ctx.fill();
    } else {
      const lw = this.lw * (1 - p * 0.55);
      const d = r * 0.72;
      const g = ctx.createLinearGradient(this.x - d, this.y - d, this.x + d, this.y + d);
      g.addColorStop(0, rgba(pal.highlight, 0.95 * a));
      g.addColorStop(0.42, rgba(pal.rim, 0.32 * a));
      g.addColorStop(0.58, rgba(pal.rim, 0.32 * a));
      g.addColorStop(1, rgba(pal.shadow, 0.7 * a));
      ctx.lineWidth = lw;
      ctx.strokeStyle = g;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r, 0, TAU);
      ctx.stroke();

      // eco interno, mais fino, dá profundidade — ainda é só a linha da onda
      ctx.lineWidth = lw * 0.5;
      ctx.strokeStyle = rgba(pal.rim, 0.12 * a);
      ctx.beginPath();
      ctx.arc(this.x, this.y, r * 0.9, 0, TAU);
      ctx.stroke();
    }

    ctx.restore();
  }
}

// ============================================================
// IMPACT LEVE — só mancha úmida + ondas
// ============================================================
function impact(x: number, y: number, pal: Palette, p: Profile) {
  const s = p.scale;
  const sr = Math.sqrt(s);

  // 1. mancha úmida leve
  ripples.push(
    new Ripple(x, y, pal, {
      wet: true,
      maxRadius: CONFIG.wet.radius * s,
      duration: CONFIG.wet.duration / 1000,
      strength: 1,
    })
  );
  // 2. 2 ou 3 ondas, conforme o perfil
  for (let i = 0; i < p.rings; i++) {
    const k = p.rings > 1 ? i / (p.rings - 1) : 1;
    ripples.push(
      new Ripple(x, y, pal, {
        maxRadius: CONFIG.ripple.maxRadius * s * (0.5 + 0.5 * k),
        delay: (i * CONFIG.ripple.stagger) / 1000,
        duration: (CONFIG.ripple.duration / 1000) * (0.75 + 0.25 * k),
        lineWidth: CONFIG.ripple.lineWidth * Math.max(0.7, sr) * (1 - 0.15 * i),
        strength: 1 - 0.18 * i,
      })
    );
  }
  // Sem coroa, sem jato, sem bolha, sem ecos, sem escorrido.
}

// ============================================================
// LOOP LEVE — só roda enquanto há ondas
// ============================================================
function hasWork() {
  return ripples.length > 0;
}

function startLoop() {
  if (animationId !== null) return;
  lastTime = performance.now();
  animationId = requestAnimationFrame(animate);
}

function animate(time: number) {
  if (!canvas) {
    animationId = null;
    return;
  }
  const dt = Math.min(0.05, Math.max(0, (time - lastTime) / 1000));
  lastTime = time;
  ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = ripples.length - 1; i >= 0; i--) {
    if (ripples[i].update(dt)) ripples[i].draw();
    else ripples.splice(i, 1);
  }
  animationId = hasWork() ? requestAnimationFrame(animate) : null;
}

// ============================================================
// TRIGGERS — spawnDrop é só ondas
// ============================================================
function spawnRipple(x: number, y: number, scale = 1) {
  if (!canAnimate() || !isFinite(x) || !isFinite(y)) return;
  if (ripples.length > CONFIG.maxEntities) return;
  ensureCanvas();
  const pal = getPalette();
  // Usa o impacto leve diretamente: mancha + ondas, sem gota caindo.
  impact(x, y, pal, {
    scale,
    fall: 0,
    rings: scale >= 1 ? 3 : 2,
    crown: 0,
    jet: false,
    bead: false,
    runner: false,
    echoes: 0,
  });
  startLoop();
}

function spawnDrop(x: number, y: number, type: DropType = "default") {
  // spawnDrop = spawnRipple: nenhum FallingDrop é criado.
  if (!canAnimate() || !isFinite(x) || !isFinite(y)) return;
  if (ripples.length > CONFIG.maxEntities) return;
  ensureCanvas();
  const p = CONFIG.profiles[type] || CONFIG.profiles.default;
  const pal = getPalette();
  impact(x, y, pal, p);
  startLoop();
}

function classifyWaterTarget(target: HTMLElement | null): DropType {
  if (!target || typeof target.closest !== "function") return "default";
  if (target.closest(".new-list-button, .modal-submit, .btn-primary")) return "primary";
  if (target.closest(".nav-item, .sidebar-list")) return "nav";
  if (target.closest(".icon-button, .dots-button, .top-icon, .theme-toggle")) return "icon";
  if (target.closest(".task-check")) return "check";
  if (target.closest(".task-delete")) return "destructive";
  if (target.closest(".list-tile")) return "tile";
  return "default";
}

function handleDocumentClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  if (!target || typeof target.closest !== "function") return;
  const interactive = target.closest("button, a, [role=button], .task-check");
  if (!interactive) return;
  const type = classifyWaterTarget(target);
  window.WaterDrops?.click(e.clientX, e.clientY, type);
}

export function initWaterDrops() {
  if (typeof window === "undefined") return () => {};
  if (window.WaterDrops) return () => {};
  if (prefs) reducedMotion = prefs.matches;
  const api: WaterDropsAPI = {
    click: (x, y, type = "default") => spawnDrop(x, y, type),
    drop: spawnDrop,
    ripple: spawnRipple,
    splash: (x, y) => spawnDrop(x, y, "primary"),
    brush: (x, y) => spawnDrop(x, y, "nav"),
    soak: (x, y) => spawnRipple(x, y),
    droplets: (x, y) => spawnDrop(x, y, "icon"),
    setEnabled: (v) => {
      CONFIG.enabled = !!v;
      if (!v) clearAll();
    },
    setReducedMotion: (v) => {
      reducedMotion = !!v;
      if (v && CONFIG.respectReducedMotion) clearAll();
    },
    configure: (newConfig) => {
      deepMerge(CONFIG as unknown as Record<string, unknown>, newConfig);
    },
    destroy: () => {
      clearAll();
      if (animationId !== null) cancelAnimationFrame(animationId);
      animationId = null;
      if (resizeListenerInstalled) {
        window.removeEventListener("resize", resizeCanvas);
        resizeListenerInstalled = false;
      }
      if (clickListenerInstalled) {
        document.removeEventListener("click", handleDocumentClick);
        clickListenerInstalled = false;
      }
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      ctx = null;
      if (window.WaterDrops) delete window.WaterDrops;
      if (window.InkAnimations) delete window.InkAnimations;
    },
  };
  window.WaterDrops = api;
  window.InkAnimations = api;
  if (!clickListenerInstalled) {
    document.addEventListener("click", handleDocumentClick);
    clickListenerInstalled = true;
  }
  return () => {
    api.destroy();
  };
}

export const initInkAnimations = initWaterDrops;
export { classifyWaterTarget };
export type { DropType, WaterDropsAPI };
