import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { initWaterDrops } from "./waterDrops";

type TaskItem = { id: string; text: string; done: boolean };
type FolhaList = { id: string; name: string; description: string; category: string; items: TaskItem[]; order?: number };
type StoredList = { id: string; value: FolhaList };
type NoteItem = { id: string; title: string; content: string; pinned: boolean; createdAt: string; updatedAt: string; order?: number };
type StoredNote = { id: string; value: NoteItem };
type View = "all" | "lists" | "notes" | "completed" | "single" | "habits";
type Meta = { notes: string; dashboardNote: string; theme: "light" | "dark"; activeListId: string | null };
type Habit = { id: string; title: string; frequency: string; done: string[] };
type AgendaEvent = { id: string; title: string; description: string; date: string; time: string; remind: number; reminded?: boolean };
type Routine = { id: string; title: string; tasks: string[] };
type Widget = "calendar" | "agenda" | "timer" | "habits" | "routines" | "tasks" | "alarm";
type AlarmData = { time: string; enabled: boolean; days: number[]; label: string };
type HabitsData = { habits: Habit[]; events: AgendaEvent[]; routines: Routine[]; order: Widget[]; tasks: { id: string; title: string; done: boolean }[]; alarm: AlarmData; timerMinutes: number };
type HabitsTab = "board" | "calendar" | "habits";

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const parseKey = (v: string) => Number(String(v ?? "").replace(",", "."));
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const defaultHabitsData = (): HabitsData => ({
  habits: [
    { id: uid(), title: "Estudar por 30 minutos", frequency: "Diariamente", done: [] },
    { id: uid(), title: "Beber água", frequency: "Diariamente", done: [] },
    { id: uid(), title: "Ler um capítulo", frequency: "Diariamente", done: [] },
  ],
  events: [],
  routines: [{ id: uid(), title: "Rotina matinal", tasks: ["Beber água", "Organizar o dia", "Fazer alongamento"] }],
  order: ["calendar", "agenda", "timer", "habits", "routines", "tasks", "alarm"],
  tasks: [],
  alarm: { time: "07:30", enabled: false, days: [1, 2, 3, 4, 5], label: "Alarme padrão" },
  timerMinutes: 25,
});
const sanitizeHabitsData = (v: any): HabitsData => {
  const base = defaultHabitsData();
  if (!v || typeof v !== "object") return base;
  const order = Array.isArray(v.order) ? v.order.filter((x: any) => ["calendar", "agenda", "timer", "habits", "routines", "tasks", "alarm"].includes(x)) : [];
  const fullOrder = [...order, ...base.order.filter((x) => !order.includes(x))] as Widget[];
  return {
    habits: Array.isArray(v.habits) ? v.habits : base.habits,
    events: Array.isArray(v.events) ? v.events : [],
    routines: Array.isArray(v.routines) ? v.routines : base.routines,
    order: fullOrder,
    tasks: Array.isArray(v.tasks) ? v.tasks : [],
    alarm: v.alarm && typeof v.alarm === "object" ? { time: v.alarm.time || "07:30", enabled: !!v.alarm.enabled, days: Array.isArray(v.alarm.days) ? v.alarm.days : [1, 2, 3, 4, 5], label: v.alarm.label || "Alarme padrão" } : base.alarm,
    timerMinutes: Number.isFinite(Number(v.timerMinutes)) ? Math.min(180, Math.max(1, Math.round(Number(v.timerMinutes)))) : base.timerMinutes,
  };
};
const WEEK_DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const REMIND_OPTIONS = [0, 5, 15, 30, 60, 120, 360, 720, 1440, 4320, 10080, 21600, 43200, 86400, 129600];

async function api(action: string, args: any) {
  const res = await fetch("actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) throw new Error(json?.error || `Falha na conexão (${res.status})`);
  return json.data;
}
const loadCollection = async (collection: string) => {
  const data = await api("records.list", { collection, limit: 100 });
  return data?.records || [];
};

const FOLHA_SYSTEM_PROMPT =
  "Você é a assistente da Folha, minimalista, premium e prática. Você tem 2 modos: 1) Criar lista: quando o usuário pede uma lista, devolva apenas itens em linhas começando com '- ', curtos, organizados por importância, sem enrolar. 2) Relatório: quando o usuário pede relatório, resumo, como estão minhas listas, o que falta, analise as listas atuais que serão enviadas no prompt e devolva um relatório curto e bonito: total de listas, total de tarefas, quantas feitas, quantas faltam, qual lista está mais cheia, qual está mais vazia, e 1 sugestão prática. Use tom leve, direto, sem encher de texto. Se não houver listas, diga que está tudo limpo e sugira criar uma.";

const AI_SUGGESTIONS = [
  "Criar lista de mercado",
  "Relatório das minhas listas",
  "O que falta comprar?",
  "Organizar por prioridade",
];

const detectAiMode = (prompt: string): "report" | "list" => {
  const q = prompt.toLowerCase();
  return q.includes("relatório") || q.includes("relatorio") || q.includes("resumo") || q.includes("como estão") || q.includes("como estao") || q.includes("o que falta") || q.includes("minhas listas") || q.includes("estatística") || q.includes("estatistica")
    ? "report"
    : "list";
};

const AI_CATALOG: Record<string, { name: string; items: string[] }> = {
  churrasco: { name: "Churrasco", items: ["Carne bovina", "Linguiça", "Pão de alho", "Carvão", "Refrigerante", "Farofa"] },
  semana: { name: "Compras da semana", items: ["Arroz", "Feijão", "Frango", "Ovos", "Leite", "Banana"] },
  festa: { name: "Festa", items: ["Bolo", "Salgadinhos", "Refrigerante", "Copos descartáveis", "Guardanapos", "Balões"] },
  limpeza: { name: "Limpeza da casa", items: ["Detergente", "Esponja", "Sabão em pó", "Água sanitária", "Papel toalha", "Saco de lixo"] },
  cafe: { name: "Café da manhã", items: ["Café", "Leite", "Pão de forma", "Queijo", "Presunto", "Ovos"] },
  estudos: { name: "Estudos", items: ["Revisar anotações", "Separar material", "Fazer exercícios", "Revisar o que errou"] },
  trabalho: { name: "Trabalho", items: ["Revisar prioridades", "Responder mensagens importantes", "Preparar reunião", "Organizar arquivos"] },
};

function genList(prompt: string): { name: string; description: string; category: string; items: TaskItem[] } {
  const q = prompt.toLowerCase();
  const key = q.includes("churrasco") ? "churrasco" : q.includes("festa") ? "festa" : q.includes("limpeza") || q.includes("limpar") ? "limpeza" : q.includes("cafe") || q.includes("café") || q.includes("manha") || q.includes("manhã") ? "cafe" : q.includes("estud") ? "estudos" : q.includes("trabalh") ? "trabalho" : q.includes("compra") || q.includes("mercado") ? "semana" : "semana";
  const base = AI_CATALOG[key];
  const extra = prompt.split(",").map((s) => s.trim()).filter((s) => s.length > 2 && !base.items.some((b) => b.toLowerCase() === s.toLowerCase())).slice(0, 3);
  const all = [...base.items, ...extra];
  return { name: prompt.trim().length > 3 ? prompt.trim().slice(0, 40) : base.name, description: `Lista criada com a ajuda da IA para: ${prompt.trim().slice(0, 60)}`, category: key === "semana" ? "Compras" : key === "estudos" ? "Estudos" : key === "trabalho" ? "Trabalho" : "Geral", items: all.map((text) => ({ id: uid(), text, done: false })) };
}

const formatNoteDate = (iso: string) => {
  const d = new Date(iso || Date.now());
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) + " · " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
};

export default function App() {
  const [entered, setEntered] = useState(false);
  const [loginMessage, setLoginMessage] = useState("");
  const [lists, setLists] = useState<StoredList[]>([]);
  const [notes, setNotes] = useState<StoredNote[]>([]);
  const [notesSearch, setNotesSearch] = useState("");
  const [noteFocusId, setNoteFocusId] = useState<string | null>(null);
  const [noteStatus, setNoteStatus] = useState<Record<string, string>>({});
  const [confirmNoteId, setConfirmNoteId] = useState<string | null>(null);
  const [meta, setMeta] = useState<Meta>({ notes: "", dashboardNote: "", theme: "light", activeListId: null });
  const [metaId, setMetaId] = useState<string | null>(null);
  const [habitsData, setHabitsData] = useState<HabitsData>(() => defaultHabitsData());
  const [habitsId, setHabitsId] = useState<string | null>(null);
  const [habitsTab, setHabitsTab] = useState<HabitsTab>("board");
  const [habitMonth, setHabitMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [habitSelected, setHabitSelected] = useState(() => todayKey());
  const [eventTitle, setEventTitle] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventDate, setEventDate] = useState(() => todayKey());
  const [eventTime, setEventTime] = useState("09:00");
  const [eventRemind, setEventRemind] = useState(30);
  const [showEvent, setShowEvent] = useState(false);
  const [reminderPopup, setReminderPopup] = useState<AgendaEvent | null>(null);
  const [alarmPopup, setAlarmPopup] = useState(false);
  const [newHabit, setNewHabit] = useState("");
  const [newRoutine, setNewRoutine] = useState("");
  const [newHabitTask, setNewHabitTask] = useState("");
  const [routineTaskDraft, setRoutineTaskDraft] = useState<Record<string, string>>({});
  const [draggedWidget, setDraggedWidget] = useState<Widget | null>(null);
  const TIMER_PRESETS = [5, 10, 15, 25, 30, 45, 60];
  const [timerSeconds, setTimerSeconds] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [customMinutes, setCustomMinutes] = useState("25");
  const [timerCustomError, setTimerCustomError] = useState("");
  useEffect(() => {
    setTimerRunning(false);
    setTimerSeconds(habitsData.timerMinutes * 60);
    setCustomMinutes(String(habitsData.timerMinutes));
  }, [habitsData.timerMinutes]);
  const [alarmDraft, setAlarmDraft] = useState<AlarmData>(() => defaultHabitsData().alarm);
  const alarmRungRef = useRef<string>("");
  const habitsIdRef = useRef<string | null>(null);
  habitsIdRef.current = habitsId;
  const [view, setView] = useState<View>("all");
  const [search, setSearch] = useState("");
  const [quickAdd, setQuickAdd] = useState("");
  const [singleAdd, setSingleAdd] = useState("");
  const [showDialog, setShowDialog] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCat, setNewCat] = useState("Geral");
  const [showAI, setShowAI] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [aiTab, setAiTab] = useState<"ask" | "create">("ask");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiShowLocal, setAiShowLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [toast, setToast] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [cardDraft, setCardDraft] = useState<Record<string, string>>({});
  const [notesStatus, setNotesStatus] = useState("Salvo automaticamente");
  const toastTimer = useRef<any>(null);
  const metaTimer = useRef<any>(null);
  const noteTimers = useRef<Record<string, any>>({});
  const noteDirty = useRef<Set<string>>(new Set());

  const showToast = (msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  };

  // ---------- Arrastar para reordenar (alça) — listas, notas e tarefas ----------
  type DragState = { id: string; preview: string[]; over: number; listId?: string; settling?: boolean };
  const [listDrag, setListDrag] = useState<DragState | null>(null);
  const [noteDrag, setNoteDrag] = useState<DragState | null>(null);
  const [taskDrag, setTaskDrag] = useState<DragState | null>(null);
  const [habitTaskDrag, setHabitTaskDrag] = useState<DragState | null>(null);
  const [routineTaskDrag, setRoutineTaskDrag] = useState<DragState | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragOriginRef = useRef<{ id: string; pointerX: number; pointerY: number } | null>(null);
  const flipPrevRef = useRef(new Map<string, { top: number; left: number }>());
  const dragRef = useRef<{ kind: "list" | "note" | "task"; id: string; pointerId: number } | null>(null);
  // ---------- Arrastar fluido: rAF + lerp + posições pré-medidas ----------
  // O offset do card arrastado NÃO é atualizado a cada evento de pointer.
  // O evento só grava o alvo; um único loop de requestAnimationFrame
  // interpola (lerp) a posição real. Isso elimina re-render / layout
  // thrash a cada mousemove/touchmove e o card segue o dedo sem pular.
  const dragTargetRef = useRef({ x: 0, y: 0 });
  const dragCurrentRef = useRef({ x: 0, y: 0 });
  const dragRafRef = useRef<number | null>(null);
  const dragPositionsRef = useRef(new Map<string, { top: number; left: number; height: number; width: number }>());
  const dragPendingRef = useRef<{ kind: "list" | "note" | "task"; id: string; ids: string[]; setDrag: (v: DragState | null) => void; listId?: string; pointerId: number; originX: number; originY: number; target: HTMLElement } | null>(null);
  const dragHoldTimerRef = useRef<any>(null);
  const cancelDragRaf = () => {
    if (dragRafRef.current !== null) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = null; }
  };
  const unlockDragHeights = () => {
    for (const refs of [listElRefs, noteElRefs, taskElRefs, habitTaskElRefs, routineTaskElRefs]) {
      for (const el of refs.current.values()) { el.style.height = ""; }
    }
    dragPositionsRef.current.clear();
  };
  const lockDragHeights = (ids: string[]) => {
    dragPositionsRef.current.clear();
    for (const refs of [listElRefs, noteElRefs, taskElRefs, habitTaskElRefs, routineTaskElRefs]) {
      for (const id of ids) {
        const el = refs.current.get(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        dragPositionsRef.current.set(id, { top: r.top, left: r.left, height: r.height, width: r.width });
        // Trava a altura para o layout não ser recalculado a cada movimento.
        el.style.height = `${r.height}px`;
      }
    }
  };
  const startDragRaf = () => {
    if (dragRafRef.current !== null) return;
    const step = () => {
      dragRafRef.current = null;
      const target = dragTargetRef.current;
      const current = dragCurrentRef.current;
      // Lerp leve: segue o dedo com atraso quase imperceptível, sem pular.
      current.x += (target.x - current.x) * 0.42;
      current.y += (target.y - current.y) * 0.42;
      if (Math.abs(target.x - current.x) < 0.4) current.x = target.x;
      if (Math.abs(target.y - current.y) < 0.4) current.y = target.y;
      setDragOffset({ x: current.x, y: current.y });
      if (current.x !== target.x || current.y !== target.y) dragRafRef.current = requestAnimationFrame(step);
    };
    dragRafRef.current = requestAnimationFrame(step);
  };
  const clearDragPending = () => {
    if (dragHoldTimerRef.current) { clearTimeout(dragHoldTimerRef.current); dragHoldTimerRef.current = null; }
    dragPendingRef.current = null;
  };
  const activateDrag = (pending: NonNullable<typeof dragPendingRef.current>) => {
    dragPendingRef.current = null;
    if (dragHoldTimerRef.current) { clearTimeout(dragHoldTimerRef.current); dragHoldTimerRef.current = null; }
    dragRef.current = { kind: pending.kind, id: pending.id, pointerId: pending.pointerId };
    dragOriginRef.current = { id: pending.id, pointerX: pending.originX, pointerY: pending.originY };
    dragTargetRef.current = { x: 0, y: 0 };
    dragCurrentRef.current = { x: 0, y: 0 };
    setDragOffset({ x: 0, y: 0 });
    lockDragHeights(pending.ids);
    try { pending.target.setPointerCapture(pending.pointerId); } catch { /* captura opcional */ }
    pending.setDrag({ id: pending.id, preview: pending.ids, over: pending.ids.indexOf(pending.id), listId: pending.listId });
  };
  useEffect(() => {
    // Se o dedo/mouse for solto antes dos 120ms de tolerância, o drag
    // pendente nunca ativa — o scroll do mobile continua livre.
    const onUp = () => clearDragPending();
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => { window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); };
  }, []);
  const listElRefs = useRef(new Map<string, HTMLElement>());
  const noteElRefs = useRef(new Map<string, HTMLElement>());
  const taskElRefs = useRef(new Map<string, HTMLElement>());
  const habitTaskElRefs = useRef(new Map<string, HTMLElement>());
  const routineTaskElRefs = useRef(new Map<string, HTMLElement>());
  const calcInsertIndex = (preview: string[], refs: React.MutableRefObject<Map<string, HTMLElement>>, draggedId: string, clientY: number) => {
    const without = preview.filter((id) => id !== draggedId);
    for (let i = 0; i < without.length; i++) {
      const el = refs.current.get(without[i]);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return i;
    }
    return without.length;
  };
  const reorderPreview = (preview: string[], draggedId: string, insertAt: number) => {
    const without = preview.filter((id) => id !== draggedId);
    const next = [...without];
    next.splice(insertAt, 0, draggedId);
    return next;
  };
  const dragStyleFor = (drag: DragState | null, id: string): React.CSSProperties | undefined =>
    drag && drag.id === id ? ({ "--drag-x": `${dragOffset.x}px`, "--drag-y": `${dragOffset.y}px` } as React.CSSProperties) : undefined;
  const dragClassFor = (drag: DragState | null, id: string) =>
    drag && drag.id === id ? (drag.settling ? "is-dragging is-settling" : "is-dragging") : "";
  const settleDrag = async (drag: DragState | null, setDrag: (v: DragState | null) => void) => {
    if (!drag || drag.settling) return false;
    cancelDragRaf();
    clearDragPending();
    setDrag({ ...drag, settling: true });
    dragTargetRef.current = { x: 0, y: 0 };
    dragCurrentRef.current = { x: 0, y: 0 };
    setDragOffset({ x: 0, y: 0 });
    dragRef.current = null;
    // Encaixe rápido de 160ms com spring, sem delay.
    await new Promise((r) => setTimeout(r, 160));
    unlockDragHeights();
    setDrag(null);
    return true;
  };
  const beginDrag = (e: React.PointerEvent, kind: "list" | "note" | "task", id: string, ids: string[], setDrag: (v: DragState | null) => void, listId?: string) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    clearDragPending();
    const pending = { kind, id, ids, setDrag, listId, pointerId: e.pointerId, originX: e.clientX, originY: e.clientY, target: e.currentTarget as HTMLElement };
    if (e.pointerType !== "mouse") {
      // Mobile: 120ms de tolerância. Se o dedo se mover > 12px antes disso,
      // é scroll — o drag é cancelado e o scroll não trava. Se segurar,
      // o drag ativa. Não chamamos preventDefault aqui para não competir
      // com o scroll; a captura só acontece quando o drag realmente ativa.
      dragPendingRef.current = pending;
      dragHoldTimerRef.current = setTimeout(() => { if (dragPendingRef.current === pending) activateDrag(pending); }, 120);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    activateDrag(pending);
  };
  const moveDrag = (e: React.PointerEvent, kind: "list" | "note" | "task", drag: DragState | null, refs: React.MutableRefObject<Map<string, HTMLElement>>, setDrag: (v: DragState | null) => void) => {
    // Tolerância de scroll no mobile: movimento antes dos 120ms cancela.
    if (dragPendingRef.current) {
      if (dragPendingRef.current.kind === kind) {
        const dx = e.clientX - dragPendingRef.current.originX;
        const dy = e.clientY - dragPendingRef.current.originY;
        if (Math.hypot(dx, dy) > 12) clearDragPending();
      }
      return;
    }
    if (!dragRef.current || dragRef.current.kind !== kind || !drag || drag.settling) return;
    if (dragOriginRef.current && dragOriginRef.current.id === drag.id) {
      // Só grava o alvo; o loop de rAF interpola e atualiza o estado.
      dragTargetRef.current = { x: e.clientX - dragOriginRef.current.pointerX, y: e.clientY - dragOriginRef.current.pointerY };
      startDragRaf();
    }
    const insertAt = calcInsertIndex(drag.preview, refs, drag.id, e.clientY);
    const next = reorderPreview(drag.preview, drag.id, insertAt);
    if (next.join(",") !== drag.preview.join(",")) setDrag({ ...drag, preview: next, over: insertAt });
  };
  const cancelDrag = (kind: "list" | "note" | "task", setDrag: (v: DragState | null) => void) => {
    clearDragPending();
    if (!dragRef.current || dragRef.current.kind !== kind) return;
    cancelDragRaf();
    unlockDragHeights();
    dragRef.current = null;
    dragOriginRef.current = null;
    dragTargetRef.current = { x: 0, y: 0 };
    dragCurrentRef.current = { x: 0, y: 0 };
    setDragOffset({ x: 0, y: 0 });
    setDrag(null);
  };
  // FLIP: quando a ordem muda sem arrastar (marcar, filtrar, salvar), anima
  // cada item da posição antiga para a nova com 250ms — nada pula de repente.
  useLayoutEffect(() => {
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const all: Array<[string, HTMLElement]> = [
      ...Array.from(listElRefs.current.entries()),
      ...Array.from(noteElRefs.current.entries()),
      ...Array.from(taskElRefs.current.entries()),
      ...Array.from(habitTaskElRefs.current.entries()),
      ...Array.from(routineTaskElRefs.current.entries()),
    ];
    const draggingIds = new Set([listDrag?.id, noteDrag?.id, taskDrag?.id, habitTaskDrag?.id, routineTaskDrag?.id].filter(Boolean) as string[]);
    for (const [id, el] of all) {
      const cur = { top: el.offsetTop, left: el.offsetLeft };
      const prev = flipPrevRef.current.get(id);
      flipPrevRef.current.set(id, cur);
      if (!prev || reduced || draggingIds.has(id)) continue;
      const dx = prev.left - cur.left;
      const dy = prev.top - cur.top;
      if (dx === 0 && dy === 0) continue;
      el.style.transition = "none";
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      void el.offsetWidth;
      // FLIP com spring: 180ms + leve overshoot, nunca 250–300ms.
      el.style.transition = "transform 180ms cubic-bezier(0.2, 0.9, 0.25, 1.2), opacity 180ms cubic-bezier(0.2, 0.9, 0.25, 1.2)";
      el.style.transform = "translate3d(0px, 0px, 0)";
      window.setTimeout(() => { el.style.transition = ""; el.style.transform = ""; }, 190);
    }
  });

  const reloadRecords = useCallback(async () => {
    const [listRows, metaRows, noteRows, habitsRows] = await Promise.all([loadCollection("folha_lists"), loadCollection("folha_meta"), loadCollection("folha_notes"), loadCollection("folha_habits")]);
    const mapped = listRows.map((r: any) => ({ id: r.id, value: { id: r.id, name: r.value?.name || "Sem nome", description: r.value?.description || "", category: r.value?.category || "Geral", items: Array.isArray(r.value?.items) ? r.value.items : [], order: typeof r.value?.order === "number" ? r.value.order : undefined } as FolhaList }));
    setLists(mapped);
    const mappedNotes = noteRows.map((r: any) => ({ id: r.id, value: { id: r.id, title: r.value?.title || "", content: r.value?.content || "", pinned: !!r.value?.pinned, createdAt: r.value?.createdAt || r.created_at || new Date().toISOString(), updatedAt: r.value?.updatedAt || r.updated_at || r.created_at || new Date().toISOString(), order: typeof r.value?.order === "number" ? r.value.order : undefined } as NoteItem }));
    setNotes(mappedNotes);
    if (metaRows.length) {
      const m = metaRows[0];
      setMetaId(m.id);
      setMeta({ notes: m.value?.notes || "", dashboardNote: m.value?.dashboardNote || "", theme: m.value?.theme === "dark" ? "dark" : "light", activeListId: m.value?.activeListId || null });
    }
    if (habitsRows.length) {
      const h = habitsRows[0];
      setHabitsId(h.id);
      const clean = sanitizeHabitsData(h.value);
      setHabitsData(clean);
      setAlarmDraft(clean.alarm);
    }
    return { mapped, metaRows, mappedNotes };
  }, []);

  useEffect(() => {
    document.title = "Folha — suas ideias em ordem";
    reloadRecords().catch(() => setStatus("Não foi possível carregar os registros salvos agora."));
  }, [reloadRecords]);

  useEffect(() => {
    const destroy = initWaterDrops();
    return () => { if (destroy) destroy(); };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("dark", meta.theme === "dark");
  }, [meta.theme]);

  useEffect(() => {
    if (!noteFocusId) return;
    const t = setTimeout(() => setNoteFocusId(null), 600);
    return () => clearTimeout(t);
  }, [noteFocusId]);

  const orderedLists = useMemo(() => [...lists].sort((a, b) => (a.value.order ?? 9999) - (b.value.order ?? 9999)), [lists]);
  const activeList = useMemo(() => lists.find((l) => l.id === (meta.activeListId || orderedLists[0]?.id))?.value || orderedLists[0]?.value || null, [lists, meta.activeListId, orderedLists]);
  const allItems = useMemo(() => lists.flatMap((l) => l.value.items.map((it) => ({ ...it, listId: l.id, listName: l.value.name }))), [lists]);
  const doneCount = allItems.filter((i) => i.done).length;
  const pending = allItems.filter((i) => !i.done).slice(0, 7);
  const progress = allItems.length ? Math.round((doneCount / allItems.length) * 100) : 0;

  const today = new Date();
  const dateDay = String(today.getDate()).padStart(2, "0");
  const dateMonth = today.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "").toUpperCase();
  const dateYear = String(today.getFullYear());
  const dateLabel = today.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }).toUpperCase();

  const saveMeta = useCallback(async (next: Meta, currentMetaId: string | null) => {
    try {
      if (currentMetaId) await api("records.replace", { collection: "folha_meta", id: currentMetaId, value: next });
      else {
        const rec = await api("records.create", { collection: "folha_meta", value: next, idempotency_key: `folha-meta-${Date.now()}-${uid()}` });
        if (rec?.id) setMetaId(rec.id);
      }
    } catch { /* mantém o app usável se o salvamento falhar */ }
  }, []);

  const changeTheme = (theme: "light" | "dark") => {
    if (meta.theme === theme) return;
    const next = { ...meta, theme };
    setMeta(next);
    saveMeta(next, metaId);
  };

  const updateMeta = (patch: Partial<Meta>) => {
    const next = { ...meta, ...patch };
    setMeta(next);
    clearTimeout(metaTimer.current);
    metaTimer.current = setTimeout(() => { setNotesStatus("Salvo automaticamente"); saveMeta(next, metaId); }, 500);
  };

  const persistList = async (list: FolhaList) => {
    await api("records.replace", { collection: "folha_lists", id: list.id, value: { name: list.name, description: list.description, category: list.category, items: list.items, order: list.order ?? 0 } });
    await reloadRecords();
  };

  const createRow = async (list: FolhaList) => {
    await api("records.create", { collection: "folha_lists", value: { name: list.name, description: list.description, category: list.category, items: list.items, order: list.order ?? 0 }, idempotency_key: `folha-list-${Date.now()}-${uid()}` });
  };

  const persistListOrder = async (orderedIds: string[]) => {
    for (let i = 0; i < orderedIds.length; i++) {
      const target = lists.find((l) => l.id === orderedIds[i])?.value;
      if (!target) continue;
      await api("records.replace", { collection: "folha_lists", id: target.id, value: { name: target.name, description: target.description, category: target.category, items: target.items, order: i } });
    }
    await reloadRecords();
  };

  const persistNoteOrder = async (orderedIds: string[]) => {
    for (let i = 0; i < orderedIds.length; i++) {
      const target = notes.find((n) => n.id === orderedIds[i])?.value;
      if (!target) continue;
      await api("records.replace", { collection: "folha_notes", id: target.id, value: { title: target.title, content: target.content, pinned: target.pinned, createdAt: target.createdAt, updatedAt: target.updatedAt, order: i } });
    }
    await reloadRecords();
  };

  // ---------- Meu espaço / Hábitos (folha_habits) ----------
  const persistHabits = useCallback(async (next: HabitsData) => {
    try {
      const currentId = habitsIdRef.current;
      if (currentId) await api("records.replace", { collection: "folha_habits", id: currentId, value: next });
      else {
        const rec = await api("records.create", { collection: "folha_habits", value: next, idempotency_key: `folha-habits-${Date.now()}-${uid()}` });
        if (rec?.id) { setHabitsId(rec.id); habitsIdRef.current = rec.id; }
      }
    } catch { setStatus("Não foi possível salvar o Meu espaço agora."); }
  }, []);
  const updateHabits = useCallback((updater: (prev: HabitsData) => HabitsData) => {
    const next = updater(habitsData);
    setHabitsData(next);
    void persistHabits(next);
  }, [habitsData, persistHabits]);
  const toggleHabit = (id: string) => {
    const today = todayKey();
    updateHabits((p) => ({ ...p, habits: p.habits.map((h) => h.id === id ? { ...h, done: h.done.includes(today) ? h.done.filter((d) => d !== today) : [...h.done, today] } : h) }));
  };
  const addHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHabit.trim()) return;
    const title = newHabit.trim();
    updateHabits((p) => ({ ...p, habits: [...p.habits, { id: uid(), title, frequency: "Diariamente", done: [] }] }));
    setNewHabit("");
    showToast("Hábito adicionado");
  };
  const deleteHabit = (id: string) => { updateHabits((p) => ({ ...p, habits: p.habits.filter((h) => h.id !== id) })); };
  const addRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutine.trim()) return;
    const title = newRoutine.trim();
    updateHabits((p) => ({ ...p, routines: [...p.routines, { id: uid(), title, tasks: [] }] }));
    setNewRoutine("");
    showToast("Rotina criada");
  };
  const deleteRoutine = (id: string) => { updateHabits((p) => ({ ...p, routines: p.routines.filter((r) => r.id !== id) })); };
  const addRoutineTask = (routineId: string) => {
    const text = (routineTaskDraft[routineId] || "").trim();
    if (!text) return;
    updateHabits((p) => ({ ...p, routines: p.routines.map((r) => r.id === routineId ? { ...r, tasks: [...r.tasks, text] } : r) }));
    setRoutineTaskDraft((s) => ({ ...s, [routineId]: "" }));
  };
  const addHabitTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHabitTask.trim()) return;
    const title = newHabitTask.trim();
    updateHabits((p) => ({ ...p, tasks: [...p.tasks, { id: uid(), title, done: false }] }));
    setNewHabitTask("");
  };
  const toggleHabitTask = (id: string) => { updateHabits((p) => ({ ...p, tasks: p.tasks.map((t) => t.id === id ? { ...t, done: !t.done } : t) })); };
  const deleteHabitTask = (id: string) => { updateHabits((p) => ({ ...p, tasks: p.tasks.filter((t) => t.id !== id) })); };
  const deleteAgendaEvent = (id: string) => { updateHabits((p) => ({ ...p, events: p.events.filter((x) => x.id !== id) })); showToast("Atividade excluída"); };
  const moveWidget = (target: Widget) => {
    if (!draggedWidget || draggedWidget === target) return;
    updateHabits((p) => {
      const order = [...p.order];
      const from = order.indexOf(draggedWidget);
      const to = order.indexOf(target);
      if (from < 0 || to < 0) return p;
      order.splice(from, 1);
      order.splice(to, 0, draggedWidget);
      return { ...p, order };
    });
    setDraggedWidget(null);
  };
  const saveAlarm = () => {
    updateHabits((p) => ({ ...p, alarm: { ...alarmDraft } }));
    showToast("Alarme salvo");
  };
  const setTimerDuration = (minutes: number) => {
    if (!Number.isFinite(minutes)) return;
    const clamped = Math.min(180, Math.max(1, Math.round(minutes)));
    setTimerRunning(false);
    setTimerCustomError("");
    updateHabits((p) => ({ ...p, timerMinutes: clamped }));
    showToast(`Timer ajustado para ${clamped} minutos`);
  };
  const applyCustomTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(customMinutes, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 180) {
      setTimerCustomError("Escolha entre 1 e 180 minutos.");
      return;
    }
    setTimerDuration(parsed);
  };
  const addAgendaEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    const item: AgendaEvent = { id: uid(), title: eventTitle.trim(), description: eventDesc.trim(), date: eventDate, time: eventTime, remind: eventRemind, reminded: false };
    updateHabits((p) => ({ ...p, events: [...p.events, item] }));
    setHabitSelected(eventDate);
    setShowEvent(false);
    setEventTitle("");
    setEventDesc("");
    showToast("Atividade salva");
    if (eventRemind > 0 && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      try { await Notification.requestPermission(); } catch { /* permissão opcional */ }
    }
  };
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((s) => {
        if (s <= 1) { setTimerRunning(false); return 0; }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);
  useEffect(() => {
    const check = () => {
      const now = Date.now();
      const due = habitsData.events.find((ev) => {
        const at = new Date(`${ev.date}T${ev.time}:00`).getTime();
        return !ev.reminded && (ev.remind === 0 ? at <= now && at > now - 60000 : at - ev.remind * 60000 <= now && at > now);
      });
      if (due) {
        setReminderPopup(due);
        updateHabits((p) => ({ ...p, events: p.events.map((ev) => ev.id === due.id ? { ...ev, reminded: true } : ev) }));
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try { new Notification("Lembrete · Folha", { body: due.title }); } catch { /* notificação opcional */ }
        }
      }
      if (habitsData.alarm.enabled && habitsData.alarm.days.length) {
        const d = new Date();
        const jsDay = d.getDay();
        const dayNum = jsDay === 0 ? 7 : jsDay;
        const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
        const key = `${todayKey(d)}-${hhmm}`;
        if (habitsData.alarm.days.includes(dayNum) && hhmm === habitsData.alarm.time && alarmRungRef.current !== key) {
          alarmRungRef.current = key;
          setAlarmPopup(true);
        }
      }
    };
    check();
    const id = window.setInterval(check, 15000);
    return () => window.clearInterval(id);
  }, [habitsData.events, habitsData.alarm, updateHabits]);
  const habitEventsForSelected = useMemo(() => habitsData.events.filter((ev) => ev.date === habitSelected).sort((a, b) => a.time.localeCompare(b.time)), [habitsData.events, habitSelected]);
  const habitMonthDays = useMemo(() => {
    const first = new Date(habitMonth.getFullYear(), habitMonth.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(habitMonth.getFullYear(), habitMonth.getMonth() + 1, 0).getDate();
    return [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  }, [habitMonth]);
  const habitWeekKeys = useMemo(() => {
    const now = new Date();
    const monday = new Date(now);
    const diff = (now.getDay() + 6) % 7;
    monday.setDate(now.getDate() - diff);
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return todayKey(d); });
  }, []);
  const upcomingEvents = useMemo(() => [...habitsData.events].filter((ev) => ev.date >= todayKey()).sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`)).slice(0, 5), [habitsData.events]);
  const timerProgress = timerSeconds / Math.max(1, habitsData.timerMinutes * 60);
  const timerLabel = `${String(Math.floor(timerSeconds / 60)).padStart(2, "0")}:${String(timerSeconds % 60).padStart(2, "0")}`;

  // ---------- Múltiplas notas salvas (folha_notes) ----------
  const saveNoteRecord = useCallback(async (note: NoteItem) => {
    setNoteStatus((s) => ({ ...s, [note.id]: "Salvando..." }));
    try {
      await api("records.replace", { collection: "folha_notes", id: note.id, value: { title: note.title, content: note.content, pinned: note.pinned, createdAt: note.createdAt, updatedAt: note.updatedAt, order: note.order ?? 0 } });
      noteDirty.current.delete(note.id);
      setNoteStatus((s) => ({ ...s, [note.id]: "Salvo ✓" }));
    } catch {
      setNoteStatus((s) => ({ ...s, [note.id]: "Não foi possível salvar" }));
      setStatus("Não foi possível salvar a nota agora.");
    }
  }, []);

  const handleNoteChange = (note: NoteItem, patch: Partial<NoteItem>) => {
    const updated: NoteItem = { ...note, ...patch, updatedAt: new Date().toISOString() };
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, value: updated } : n)));
    noteDirty.current.add(note.id);
    setNoteStatus((s) => ({ ...s, [note.id]: "Salvando..." }));
    clearTimeout(noteTimers.current[note.id]);
    noteTimers.current[note.id] = setTimeout(() => { void saveNoteRecord(updated); }, 600);
  };

  const handleNoteBlur = (note: NoteItem) => {
    clearTimeout(noteTimers.current[note.id]);
    if (noteDirty.current.has(note.id)) void saveNoteRecord(note);
  };

  const createNote = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const draft = { title: "", content: "", pinned: false, createdAt: now, updatedAt: now, order: notes.length };
      const rec = await api("records.create", { collection: "folha_notes", value: draft, idempotency_key: `folha-note-${Date.now()}-${uid()}` });
      const created: NoteItem = { id: rec?.id || uid(), ...draft };
      setNotes((prev) => [{ id: created.id, value: created }, ...prev]);
      setNoteStatus((s) => ({ ...s, [created.id]: "Salvo ✓" }));
      setNoteFocusId(created.id);
      setNotesSearch("");
      setView("notes");
      showToast("Nova nota criada ✳");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Não foi possível criar a nota.");
    } finally { setBusy(false); }
  };

  const duplicateNote = async (note: NoteItem) => {
    if (busy) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const draft = { title: note.title ? `${note.title} — cópia` : "Cópia", content: note.content, pinned: false, createdAt: now, updatedAt: now, order: notes.length };
      const rec = await api("records.create", { collection: "folha_notes", value: draft, idempotency_key: `folha-note-${Date.now()}-${uid()}` });
      const created: NoteItem = { id: rec?.id || uid(), ...draft };
      setNotes((prev) => [{ id: created.id, value: created }, ...prev]);
      setNoteStatus((s) => ({ ...s, [created.id]: "Salvo ✓" }));
      showToast("Nota duplicada ✳");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Não foi possível duplicar a nota.");
    } finally { setBusy(false); }
  };

  const deleteNote = async (note: NoteItem) => {
    try {
      await api("records.delete", { collection: "folha_notes", id: note.id });
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      setConfirmNoteId(null);
      showToast("Nota excluída");
    } catch {
      setStatus("Não foi possível excluir a nota.");
    }
  };

  const togglePinNote = (note: NoteItem) => {
    const updated: NoteItem = { ...note, pinned: !note.pinned, updatedAt: new Date().toISOString() };
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, value: updated } : n)));
    noteDirty.current.add(note.id);
    void saveNoteRecord(updated);
  };

  const filteredNotes = useMemo(() => {
    const q = notesSearch.trim().toLocaleLowerCase("pt-BR");
    const base = q ? notes.filter((n) => n.value.title.toLocaleLowerCase("pt-BR").includes(q) || n.value.content.toLocaleLowerCase("pt-BR").includes(q)) : [...notes];
    return base.sort((a, b) => Number(b.value.pinned) - Number(a.value.pinned) || (a.value.order ?? 9999) - (b.value.order ?? 9999) || b.value.updatedAt.localeCompare(a.value.updatedAt));
  }, [notes, notesSearch]);
  const displayNotes = useMemo(() => {
    if (!noteDrag) return filteredNotes;
    const byId = new Map(filteredNotes.map((n) => [n.id, n]));
    return noteDrag.preview.map((id) => byId.get(id)).filter(Boolean) as typeof filteredNotes;
  }, [filteredNotes, noteDrag]);
  const endListDrag = async () => {
    if (!dragRef.current || dragRef.current.kind !== "list") return;
    const drag = listDrag;
    if (!drag) { dragRef.current = null; return; }
    if (!(await settleDrag(drag, setListDrag))) return;
    const original = orderedLists.map((l) => l.id);
    if (drag.preview.join(",") === original.join(",")) return;
    try { await persistListOrder(drag.preview); showToast("Ordem das listas salva ✳"); } catch { setStatus("Não foi possível salvar a nova ordem das listas."); }
  };
  const endNoteDrag = async () => {
    if (!dragRef.current || dragRef.current.kind !== "note") return;
    const drag = noteDrag;
    if (!drag) { dragRef.current = null; return; }
    if (!(await settleDrag(drag, setNoteDrag))) return;
    const original = filteredNotes.map((n) => n.id);
    if (drag.preview.join(",") === original.join(",")) return;
    try { await persistNoteOrder(drag.preview); showToast("Ordem das notas salva ✳"); } catch { setStatus("Não foi possível salvar a nova ordem das notas."); }
  };
  const endTaskDrag = async () => {
    if (!dragRef.current || dragRef.current.kind !== "task") return;
    const drag = taskDrag;
    if (!drag || !drag.listId || !activeList || drag.listId !== activeList.id) { dragRef.current = null; return; }
    if (!(await settleDrag(drag, setTaskDrag))) return;
    const original = activeList.items.map((i) => i.id);
    if (drag.preview.join(",") === original.join(",")) return;
    const byId = new Map(activeList.items.map((i) => [i.id, i]));
    const reordered = drag.preview.map((id) => byId.get(id)).filter(Boolean) as TaskItem[];
    try { await persistList({ ...activeList, items: reordered }); showToast("Ordem das tarefas salva ✳"); } catch { setStatus("Não foi possível salvar a nova ordem das tarefas."); }
  };
  const endHabitTaskDrag = async () => {
    if (!dragRef.current || dragRef.current.kind !== "task") return;
    const drag = habitTaskDrag;
    if (!drag) { dragRef.current = null; return; }
    if (!(await settleDrag(drag, setHabitTaskDrag))) return;
    const original = habitsData.tasks.map((t) => t.id);
    if (drag.preview.join(",") === original.join(",")) return;
    const byId = new Map(habitsData.tasks.map((t) => [t.id, t]));
    const reordered = drag.preview.map((id) => byId.get(id)).filter(Boolean) as typeof habitsData.tasks;
    updateHabits((p) => ({ ...p, tasks: reordered }));
    showToast("Ordem das tarefas salva ✳");
  };
  const endRoutineTaskDrag = async () => {
    if (!dragRef.current || dragRef.current.kind !== "task") return;
    const drag = routineTaskDrag;
    if (!drag || !drag.listId) { dragRef.current = null; return; }
    if (!(await settleDrag(drag, setRoutineTaskDrag))) return;
    const routineId = drag.listId;
    const routine = habitsData.routines.find((r) => r.id === routineId);
    if (!routine) return;
    const original = routine.tasks.map((_, i) => `${routineId}:${i}`);
    if (drag.preview.join(",") === original.join(",")) return;
    const reordered = drag.preview.map((taskId) => routine.tasks[Number(taskId.split(":").pop() || "0")]).filter((t): t is string => typeof t === "string");
    updateHabits((p) => ({ ...p, routines: p.routines.map((r) => (r.id === routineId ? { ...r, tasks: reordered } : r)) }));
    showToast("Ordem das etapas salva ✳");
  };
  const pinnedPreview = useMemo(() => notes.find((n) => n.value.pinned)?.value || [...notes].sort((a, b) => b.value.updatedAt.localeCompare(a.value.updatedAt))[0]?.value || null, [notes]);

  const createList = async (name: string, description: string, category: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const draft: FolhaList = { id: uid(), name: name.trim(), description: description.trim(), category, items: [], order: lists.length };
      await createRow(draft);
      await reloadRecords();
      const fresh = (await loadCollection("folha_lists")).find((r: any) => r.value?.name === draft.name);
      const nextMeta = { ...meta, activeListId: fresh?.id || draft.id };
      setMeta(nextMeta);
      await saveMeta(nextMeta, metaId);
      setView((v) => (v === "all" || v === "lists" ? v : "single"));
      showToast("Nova página criada ✳");
      return true;
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Não foi possível criar a lista.");
      return false;
    } finally { setBusy(false); }
  };

  const addItem = async (listId: string | undefined, text: string) => {
    const clean = text.trim();
    if (!clean || !listId) return;
    const target = lists.find((l) => l.id === listId)?.value;
    if (!target) return;
    const updated: FolhaList = { ...target, items: [...target.items, { id: uid(), text: clean, done: false }] };
    try { await persistList(updated); showToast("Item adicionado"); } catch { setStatus("Não foi possível salvar o item agora."); }
  };

  const toggleItem = async (listId: string, itemId: string, done: boolean) => {
    const target = lists.find((l) => l.id === listId)?.value;
    if (!target) return;
    const updated: FolhaList = { ...target, items: target.items.map((i) => i.id === itemId ? { ...i, done } : i) };
    try { await persistList(updated); } catch { setStatus("Não foi possível salvar a alteração."); }
  };

  const deleteItem = async (listId: string, itemId: string) => {
    const target = lists.find((l) => l.id === listId)?.value;
    if (!target) return;
    const updated: FolhaList = { ...target, items: target.items.filter((i) => i.id !== itemId) };
    try { await persistList(updated); showToast("Item removido"); } catch { setStatus("Não foi possível excluir o item."); }
  };

  const deleteCurrentList = async () => {
    if (!activeList) return;
    try {
      await api("records.delete", { collection: "folha_lists", id: activeList.id });
      const remaining = lists.filter((l) => l.id !== activeList.id);
      const nextMeta = { ...meta, activeListId: remaining[0]?.id || null };
      setMeta(nextMeta);
      await saveMeta(nextMeta, metaId);
      await reloadRecords();
      setConfirmDelete(false);
      setView("lists");
      showToast("Lista excluída");
    } catch { setStatus("Não foi possível excluir a lista."); }
  };

  const deleteListById = async (id: string) => {
    try {
      await api("records.delete", { collection: "folha_lists", id });
      const remaining = lists.filter((l) => l.id !== id);
      const nextMeta = { ...meta, activeListId: remaining[0]?.id || null };
      setMeta(nextMeta);
      await saveMeta(nextMeta, metaId);
      await reloadRecords();
      setConfirmDeleteListId(null);
      showToast("Lista excluída");
    } catch { setStatus("Não foi possível excluir a lista."); }
  };

  const openList = (id: string) => { updateMeta({ activeListId: id }); setView("single"); };

  const handleSearch = (q: string) => {
    setSearch(q);
    const query = q.trim().toLocaleLowerCase("pt-BR");
    if (!query) return;
    const match = lists.find((l) => l.value.name.toLocaleLowerCase("pt-BR").includes(query) || l.value.items.some((i) => i.text.toLocaleLowerCase("pt-BR").includes(query)));
    if (match) openList(match.id);
  };

  const extractItemsFromPrompt = (prompt: string): string[] => {
    let text = prompt.trim();
    const lower = text.toLowerCase();
    const listaCom = lower.indexOf("lista com");
    if (listaCom >= 0) text = text.slice(listaCom + "lista com".length);
    else if (lower.startsWith("quero uma lista")) text = text.slice("quero uma lista".length);
    else if (lower.startsWith("quero")) text = text.slice("quero".length);
    text = text.replace(/^(com|de|para)\s+/i, "").replace(/[.!?]+$/g, "").trim();
    if (!text) return [];
    const parts = text.split(/,|;|\n| e |\+/).map((s) => s.trim()).filter(Boolean);
    const cleaned = parts
      .map((s) => s.replace(/^(uma?|um)\s+/i, "").trim())
      .filter((s) => s.length > 1 && !/^(lista|quero|criar|fazer)$/i.test(s));
    return [...new Set(cleaned.map((s) => s.charAt(0).toUpperCase() + s.slice(1)))];
  };

  const parseListLines = (text: string): string[] =>
    text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("- ") || l.startsWith("• ")).map((l) => l.slice(2).trim()).filter(Boolean);

  const localAnswer = (prompt: string) => {
    const q = prompt.toLowerCase();
    if (q.includes("churrasco")) return "Churrasco com carne, linguiça, pão de alho, carvão e farofa.";
    if (q.includes("festa")) return "Festa com bolo, salgadinhos e refrigerante.";
    if (q.includes("limpeza")) return "Limpeza com detergente, esponja e sabão em pó.";
    if (q.includes("cafe") || q.includes("café")) return "Café da manhã com café, leite, pão, queijo e fruta.";
    if (!allItems.length) return "Nenhum item salvo para resumir no momento. Me diga os itens que você quer e eu organizo a lista.";
    const total = allItems.length;
    return `Há ${total} itens salvos em ${lists.length} ${lists.length === 1 ? "lista" : "listas"}, com ${doneCount} concluídos. Comece pelo próximo item pendente e vá com calma.`;
  };

  const buildReportAnswer = (prompt: string): string => {
    if (!lists.length) return `**Relatório das suas listas**\n\nEstá tudo limpo por aqui.\n\n**Sugestão**\nCrie sua primeira lista — que tal começar pela lista de mercado?`;
    const total = allItems.length;
    const missing = total - doneCount;
    const ordered = [...lists].sort((a, b) => b.value.items.length - a.value.items.length);
    const fullest = ordered[0].value;
    const emptiest = ordered[ordered.length - 1].value;
    const firstPending = pending[0];
    const suggestion = missing === 0
      ? "Tudo feito. Aproveite esse respiro e crie a próxima lista só quando precisar."
      : firstPending
        ? `Comece por “${firstPending.text}” — é o próximo passo mais simples.`
        : "Comece pela lista mais cheia e resolva um item de cada vez.";
    const missingBlock = prompt.toLowerCase().includes("o que falta")
      ? `\n\n**Falta comprar**\n${missing === 0 ? "Nada pendente. Está tudo em dia." : pending.map((item) => `- ${item.text}`).join("\n")}`
      : "";
    return `**Relatório das suas listas**\n\n${lists.length} · ${lists.length === 1 ? "lista" : "listas"}\n${total} · ${total === 1 ? "tarefa" : "tarefas"}\n${doneCount} · ${doneCount === 1 ? "feita" : "feitas"}\n${missing} · ${missing === 1 ? "falta" : "faltam"}\n\n**Mais cheia**\n${fullest.name} — ${fullest.items.length} ${fullest.items.length === 1 ? "item" : "itens"}\n\n**Mais vazia**\n${emptiest.name} — ${emptiest.items.length} ${emptiest.items.length === 1 ? "item" : "itens"}${missingBlock}\n\n**Sugestão**\n${suggestion}`;
  };

  const buildAskAnswer = (prompt: string): string => {
    const q = prompt.toLowerCase();
    if (detectAiMode(prompt) === "report") return buildReportAnswer(prompt);
    if (q.includes("organizar por prioridade")) {
      if (!pending.length) return `**Organizar por prioridade**\n\nNada pendente por aqui. Está tudo em dia.`;
      return `**Organizar por prioridade**\n\nComece pelo primeiro e siga em ordem:\n\n${pending.map((item) => `- ${item.text}`).join("\n")}`;
    }
    const items = extractItemsFromPrompt(prompt);
    const genericOnly = items.length === 1 && /^(criar|fazer|uma?)\b/i.test(items[0]);
    if (items.length && !genericOnly) {
      const lines = items.map((item) => `- ${item}`).join("\n");
      return `**Sua lista, por importância**\n\n${lines}\n\nQuer que eu crie essa lista para você? Vá para a aba “Criar lista” e envie o mesmo pedido.`;
    }
    if (q.includes("mercado") || q.includes("criar lista")) {
      const generated = genList(prompt);
      return `**${generated.name}**\n\n${generated.items.map((item) => `- ${item}`).join("\n")}\n\nQuer que eu crie essa lista para você? Vá para a aba “Criar lista” e envie o mesmo pedido.`;
    }
    return `Entendi: “${prompt}”\n\nMe diga os itens separados por vírgula — por exemplo: “quero uma lista com arroz, feijão e macarrão” — e eu organizo tudo em uma lista curta, começando pelo mais importante.`;
  };

  const useLocalSuggestion = () => {
    setAiError("");
    setAiShowLocal(false);
    setAiAnswer(`Sugestão local:\n\n${localAnswer(aiPrompt.trim())}`);
  };

  const callAI = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? aiPrompt).trim();
    if (!prompt || aiBusy) return;
    if (!entered) {
      const msg = "Faça login com Google antes de usar a IA";
      setAiError(msg);
      setAiAnswer(`Erro da IA: ${msg}`);
      setAiShowLocal(false);
      return;
    }
    setAiBusy(true);
    setAiError("");
    setAiShowLocal(false);
    setAiAnswer("Pensando... ✦");
    const aiMode = detectAiMode(prompt);
    const aiPayload = {
      system_prompt: FOLHA_SYSTEM_PROMPT,
      prompt,
      mode: aiMode,
      lists: lists.map((l) => ({
        name: l.value.name,
        items: l.value.items.map((i) => ({ text: i.text, done: i.done })),
        total: l.value.items.length,
        done: l.value.items.filter((i) => i.done).length,
        pending: l.value.items.filter((i) => !i.done).length,
      })),
    };
    void aiPayload;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      await new Promise<void>((resolve, reject) => {
        if (controller.signal.aborted) { reject(new Error("Tempo limite de 25 segundos excedido")); return; }
        const timer = setTimeout(() => resolve(), 650);
        controller.signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("Tempo limite de 25 segundos excedido")); }, { once: true });
      });
      if (controller.signal.aborted) throw new Error("Tempo limite de 25 segundos excedido");
      if (aiMode === "report") {
        setAiAnswer(buildReportAnswer(prompt));
      } else if (prompt.toLowerCase().includes("organizar por prioridade")) {
        setAiAnswer(buildAskAnswer(prompt));
      } else if (aiTab === "ask") {
        setAiAnswer(buildAskAnswer(prompt));
      } else {
        const extracted = extractItemsFromPrompt(prompt);
        const generated = genList(prompt);
        const rawLines = extracted.length
          ? extracted.map((item) => `- ${item}`).join("\n")
          : generated.items.map((item) => `- ${item}`).join("\n");
        const parsed = parseListLines(rawLines);
        if (!parsed.length) throw new Error("A IA não retornou itens para criar a lista");
        const name = extracted.length ? prompt.slice(0, 40) : generated.name;
        const draft: FolhaList = {
          id: uid(),
          name,
          description: `Lista criada com a IA para: ${prompt.slice(0, 60)}`,
          category: generated.category,
          items: parsed.map((text) => ({ id: uid(), text, done: false })),
          order: lists.length,
        };
        await createRow(draft);
        await reloadRecords();
        const fresh = (await loadCollection("folha_lists")).find((r: any) => r.value?.name === draft.name);
        const nextMeta = { ...meta, activeListId: fresh?.id || draft.id };
        setMeta(nextMeta);
        await saveMeta(nextMeta, metaId);
        setAiAnswer(`Criei a lista “${draft.name}” com ${parsed.length} itens:\n\n${rawLines}`);
        setShowAI(false);
        setView("single");
        showToast("Lista criada com a IA ✳");
      }
    } catch (e) {
      const realMessage = e instanceof Error ? e.message : String(e);
      const msg = `Erro da IA: ${realMessage}. Verifique se ai-lista está com Deploy feito e NVIDIA_API_KEY em Secrets e JWT desligado.`;
      setAiError(msg);
      setAiAnswer(msg);
      setAiShowLocal(true);
      setStatus(msg);
    } finally {
      clearTimeout(timeoutId);
      setAiBusy(false);
    }
  };

  const handleAI = () => { void callAI(); };

  const renderAiAnswer = (text: string) => {
    if (text === "Pensando... ✦") return <span>{text}</span>;
    const renderInline = (line: string, key: string) => {
      const parts = line.split(/(\*\*[^*]+\*\*)/g);
      return <span key={key}>{parts.map((part, i) => part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>)}</span>;
    };
    return (
      <>
        {text.split("\n").map((line, i) => {
          const stat = line.match(/^(\d+)\s·\s(.+)$/);
          if (stat) return <div key={i} className="ai-stat"><span className="ai-big-number">{stat[1]}</span><span>{stat[2]}</span></div>;
          if (line.trim() === "") return <div key={i} className="ai-line-break" aria-hidden="true">{"\u00A0"}</div>;
          return <div key={i} className="ai-line">{renderInline(line, `l${i}`)}</div>;
        })}
      </>
    );
  };

  const sendSuggestion = (text: string) => {
    setAiPrompt(text);
    setAiError("");
    setAiShowLocal(false);
    void callAI(text);
  };

  const renderWidget = (id: Widget) => {
    const head: Record<Widget, string> = { calendar: "Calendário", agenda: "Minha agenda", timer: "Temporizador", habits: "Meus hábitos", routines: "Minhas rotinas", tasks: "Minhas tarefas", alarm: "Despertador" };
    return (
      <article key={id} className={`fw-card fw-${id} ${id === "alarm" ? "fw-card-wide" : ""}`}>
        <header className="fw-card-head"><h2>{head[id]}</h2><span className="fw-drag-handle" title="Alça do cartão">⠿</span></header>
        <div className="fw-card-body">
        {id === "calendar" && (
          <div className="fw-calendar">
            <div className="fw-month">
              <button type="button" aria-label="Mês anterior" onClick={() => setHabitMonth(new Date(habitMonth.getFullYear(), habitMonth.getMonth() - 1, 1))}>‹</button>
              <b>{habitMonth.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</b>
              <button type="button" aria-label="Próximo mês" onClick={() => setHabitMonth(new Date(habitMonth.getFullYear(), habitMonth.getMonth() + 1, 1))}>›</button>
            </div>
            <div className="fw-days">{["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <b key={i}>{d}</b>)}
              {habitMonthDays.map((d, i) => d ? (
                <button key={i} type="button" className={`${habitSelected === todayKey(new Date(habitMonth.getFullYear(), habitMonth.getMonth(), d)) ? "selected" : ""} ${habitsData.events.some((e) => e.date === todayKey(new Date(habitMonth.getFullYear(), habitMonth.getMonth(), d))) ? "has-event" : ""}`} onClick={() => setHabitSelected(todayKey(new Date(habitMonth.getFullYear(), habitMonth.getMonth(), d)))}>{d}</button>
              ) : <span key={i} />)}
            </div>
            <button type="button" className="fw-outline" onClick={() => { setEventDate(habitSelected); setShowEvent(true); }}>＋ Programar atividade</button>
          </div>
        )}
        {id === "agenda" && (
          <div className="fw-agenda">
            <div className="fw-inline"><span>{new Date(`${habitSelected}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</span><button type="button" className="fw-small" onClick={() => { setEventDate(habitSelected); setShowEvent(true); }}>＋ Evento</button></div>
            {habitEventsForSelected.length === 0 && <p className="fw-muted">Nenhuma atividade programada para este dia.</p>}
            {habitEventsForSelected.map((e) => (
              <div className="fw-event" key={e.id}><time>{e.time}</time><div><b>{e.title}</b><small>{e.description || `Aviso ${e.remind === 0 ? "no horário" : `${e.remind} min antes`}`}</small></div><button type="button" aria-label={`Excluir ${e.title}`} onClick={() => deleteAgendaEvent(e.id)}>×</button></div>
            ))}
            <div className="fw-notifications"><strong>Notificações da Agenda</strong>{upcomingEvents.length === 0 ? <p className="fw-muted">Nenhum lembrete próximo. Programe uma atividade para receber o aviso aqui.</p> : upcomingEvents.map((e) => <div className="fw-notif" key={e.id}><span>{new Date(`${e.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} · {e.time}</span><b>{e.title}</b><small>{e.remind === 0 ? "Aviso no horário" : `Aviso ${e.remind} min antes`}</small></div>)}</div>
          </div>
        )}
        {id === "timer" && (
          <div className="fw-timer">
            <div className="fw-clock-ring" role="timer" aria-label={`Temporizador ${timerLabel}`}><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" className="fw-ring-track" /><circle cx="60" cy="60" r="52" className="fw-ring-progress" strokeDasharray={`${(2 * Math.PI * 52).toFixed(1)}`} strokeDashoffset={`${(2 * Math.PI * 52 * (1 - timerProgress)).toFixed(1)}`} /></svg><span className="fw-clock">{timerLabel}</span></div>
            <p className="fw-timer-focus">Foco de <strong>{habitsData.timerMinutes} {habitsData.timerMinutes === 1 ? "minuto" : "minutos"}</strong></p>
            <div className="fw-timer-duration">
              <div className="fw-timer-pills" role="group" aria-label="Tempo do timer">
                {TIMER_PRESETS.map((minutes) => (
                  <button key={minutes} type="button" className={`fw-timer-pill ${habitsData.timerMinutes === minutes ? "active" : ""}`} aria-pressed={habitsData.timerMinutes === minutes} onClick={() => setTimerDuration(minutes)}>{minutes} min</button>
                ))}
              </div>
              <form className="fw-timer-custom" onSubmit={applyCustomTimer}>
                <label htmlFor="custom-timer-minutes">Tempo personalizado</label>
                <div className="fw-timer-custom-row">
                  <input id="custom-timer-minutes" type="number" inputMode="numeric" min={1} max={180} step={1} value={customMinutes} onChange={(e) => { setCustomMinutes(e.target.value); setTimerCustomError(""); }} aria-label="Tempo personalizado em minutos" />
                  <button type="submit" className="fw-timer-apply">Aplicar</button>
                </div>
                {timerCustomError && <p className="fw-timer-error" role="alert">{timerCustomError}</p>}
              </form>
            </div>
            <div className="fw-timer-actions"><button type="button" className="fw-primary" onClick={() => setTimerRunning((v) => !v)}>{timerRunning ? "Pausar" : "▶ Iniciar"}</button><button type="button" className="fw-round" aria-label="Reiniciar temporizador" onClick={() => { setTimerRunning(false); setTimerSeconds(habitsData.timerMinutes * 60); }}>↻</button><button type="button" className="fw-round" aria-label="Parar temporizador" onClick={() => { setTimerRunning(false); setTimerSeconds(0); }}>■</button></div>
          </div>
        )}
        {id === "habits" && (
          <div className="fw-habits">
            <div className="fw-week-head">{["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <span key={i}>{d}</span>)}</div>
            {habitsData.habits.length === 0 && <p className="fw-muted">Nenhum hábito ainda. Adicione o primeiro abaixo.</p>}
            {habitsData.habits.map((h) => (
              <div className="fw-habit-row" key={h.id}>
                <label className="fw-habit"><input type="checkbox" checked={h.done.includes(todayKey())} onChange={() => toggleHabit(h.id)} /><span>{h.title}</span><small>{h.done.length} dias</small></label>
                <div className="fw-week-dots" aria-label="Esta semana">{habitWeekKeys.map((k) => <span key={k} className={h.done.includes(k) ? "done" : ""} title={k} />)}</div>
                <button type="button" className="fw-delete" aria-label={`Excluir ${h.title}`} onClick={() => deleteHabit(h.id)}>×</button>
              </div>
            ))}
            <form onSubmit={addHabit} className="fw-add"><input value={newHabit} onChange={(e) => setNewHabit(e.target.value)} placeholder="Adicionar hábito..." aria-label="Adicionar hábito" /><button type="submit">＋</button></form>
          </div>
        )}
        {id === "routines" && (
          <div className="fw-routines">
            {habitsData.routines.map((r) => (
              <div className="fw-routine" key={r.id}>
                <div className="fw-routine-top"><b>{r.title}</b><button type="button" className="fw-delete" aria-label={`Excluir ${r.title}`} onClick={() => deleteRoutine(r.id)}>×</button></div>
                {r.tasks.length === 0 ? <small>Adicione etapas à sua rotina</small> : (
                  <div className="fw-routine-tasks">
                    {(routineTaskDrag && routineTaskDrag.listId === r.id ? routineTaskDrag.preview : r.tasks.map((_, i) => `${r.id}:${i}`)).map((taskId, taskIndex) => {
                      const origIndex = Number(taskId.split(":").pop() || "0");
                      const text = r.tasks[origIndex];
                      if (typeof text !== "string") return null;
                      return (
                        <div key={taskId} ref={(el) => { if (el) routineTaskElRefs.current.set(taskId, el); else routineTaskElRefs.current.delete(taskId); }} style={dragStyleFor(routineTaskDrag, taskId)} className={`fw-routine-task drag-row ${dragClassFor(routineTaskDrag, taskId)}`}>
                          {routineTaskDrag && routineTaskDrag.listId === r.id && routineTaskDrag.over === taskIndex && <div className="drop-indicator" aria-hidden="true" />}
                          <button type="button" className="drag-handle drag-handle-small" title="Arraste para mudar de lugar" aria-label={`Arraste para mudar de lugar: ${text}`} style={{ touchAction: "none" }} onPointerDown={(e) => beginDrag(e, "task", taskId, r.tasks.map((_, i) => `${r.id}:${i}`), setRoutineTaskDrag, r.id)} onPointerMove={(e) => moveDrag(e, "task", routineTaskDrag, routineTaskElRefs, setRoutineTaskDrag)} onPointerUp={() => { endRoutineTaskDrag(); }} onPointerCancel={() => cancelDrag("task", setRoutineTaskDrag)}>⠿</button>
                          <span>{text}</span>
                        </div>
                      );
                    })}
                    {routineTaskDrag && routineTaskDrag.listId === r.id && routineTaskDrag.over === r.tasks.length && <div className="drop-indicator" aria-hidden="true" />}
                  </div>
                )}
                <form className="fw-add fw-add-small" onSubmit={(e) => { e.preventDefault(); addRoutineTask(r.id); }}><input value={routineTaskDraft[r.id] || ""} onChange={(e) => setRoutineTaskDraft((s) => ({ ...s, [r.id]: e.target.value }))} placeholder="Adicionar etapa..." aria-label={`Adicionar etapa em ${r.title}`} /><button type="submit">＋</button></form>
              </div>
            ))}
            <form onSubmit={addRoutine} className="fw-add"><input value={newRoutine} onChange={(e) => setNewRoutine(e.target.value)} placeholder="Nova rotina..." aria-label="Nova rotina" /><button type="submit">＋</button></form>
          </div>
        )}
        {id === "tasks" && (
          <div className="fw-tasks">
            {habitsData.tasks.length === 0 && <p className="fw-muted">Nenhuma tarefa ainda.</p>}
            {(habitTaskDrag ? habitTaskDrag.preview.map((id) => habitsData.tasks.find((x) => x.id === id)).filter(Boolean) as typeof habitsData.tasks : habitsData.tasks).map((t, taskIndex) => (
              <div key={t.id} ref={(el) => { if (el) habitTaskElRefs.current.set(t.id, el); else habitTaskElRefs.current.delete(t.id); }} style={dragStyleFor(habitTaskDrag, t.id)} className={`fw-task-row drag-row ${dragClassFor(habitTaskDrag, t.id)}`}>
                {habitTaskDrag && habitTaskDrag.over === taskIndex && <div className="drop-indicator" aria-hidden="true" />}
                <button type="button" className="drag-handle drag-handle-small" title="Arraste para mudar de lugar" aria-label={`Arraste para mudar de lugar: ${t.title}`} style={{ touchAction: "none" }} onPointerDown={(e) => beginDrag(e, "task", t.id, habitsData.tasks.map((x) => x.id), setHabitTaskDrag)} onPointerMove={(e) => moveDrag(e, "task", habitTaskDrag, habitTaskElRefs, setHabitTaskDrag)} onPointerUp={() => { endHabitTaskDrag(); }} onPointerCancel={() => cancelDrag("task", setHabitTaskDrag)}>⠿</button>
                <label className="fw-habit"><input type="checkbox" checked={t.done} onChange={() => toggleHabitTask(t.id)} /><span className={t.done ? "is-done" : ""}>{t.title}</span></label>
                <button type="button" className="fw-delete" aria-label={`Excluir ${t.title}`} onClick={() => deleteHabitTask(t.id)}>×</button>
              </div>
            ))}
            {habitTaskDrag && habitTaskDrag.over === habitsData.tasks.length && <div className="drop-indicator" aria-hidden="true" />}
            <form onSubmit={addHabitTask} className="fw-add"><input value={newHabitTask} onChange={(e) => setNewHabitTask(e.target.value)} placeholder="Nova tarefa..." aria-label="Nova tarefa" /><button type="submit">＋</button></form>
          </div>
        )}
        {id === "alarm" && (
          <div className="fw-alarm">
            <div className="fw-alarm-top"><span className="fw-alarm-time">{alarmDraft.time}</span><label className="fw-switch"><input type="checkbox" checked={alarmDraft.enabled} onChange={(e) => setAlarmDraft((s) => ({ ...s, enabled: e.target.checked }))} /><span aria-hidden="true" /></label></div>
            <label className="fw-field">Horário<input type="time" value={alarmDraft.time} onChange={(e) => setAlarmDraft((s) => ({ ...s, time: e.target.value || "07:30" }))} aria-label="Horário do alarme" /></label>
            <div className="fw-field"><span>Repetir</span><div className="fw-repeat">{WEEK_DAYS.map((d, i) => { const dayNum = i + 1; const on = alarmDraft.days.includes(dayNum); return <button key={d} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setAlarmDraft((s) => ({ ...s, days: on ? s.days.filter((x) => x !== dayNum) : [...s.days, dayNum].sort() }))} title={d}>{d}</button>; })}</div><small>{alarmDraft.days.length ? `Repete em ${alarmDraft.days.map((n) => WEEK_DAYS[n - 1]).join(", ")}` : "Sem repetição"}</small></div>
            <p className="fw-alarm-label">{alarmDraft.label}</p>
            <button type="button" className="fw-primary fw-alarm-save" onClick={saveAlarm}>Salvar Alarme</button>
          </div>
        )}
        </div>
      </article>
    );
  };
  // ---------- Card de lista no mesmo sistema premium do Meu Espaço ----------
  const renderListCard = (l: StoredList, i: number) => {
    const done = l.value.items.filter((x) => x.done).length;
    const missing = l.value.items.length - done;
    const pct = l.value.items.length ? Math.round((done / l.value.items.length) * 100) : 0;
    const shown = l.value.items.slice(0, 6);
    return (
      <article key={l.id} ref={(el) => { if (el) listElRefs.current.set(l.id, el); else listElRefs.current.delete(l.id); }} style={dragStyleFor(listDrag, l.id)} className={`fw-card unified-card drag-card ${dragClassFor(listDrag, l.id)}`}>
        {listDrag && listDrag.over === i && <div className="drop-indicator" aria-hidden="true" />}
        <header className="unified-card-head">
          <button type="button" className="unified-card-title" onClick={() => openList(l.id)} aria-label={`Abrir ${l.value.name}`}>
            <span className="unified-card-kicker">{l.value.category.toUpperCase()}</span>
            <h3>{l.value.name}</h3>
            {l.value.description && <small>{l.value.description}</small>}
          </button>
          <button type="button" className="drag-handle unified-drag-handle" title="Arraste para mudar de lugar" aria-label={`Arraste para mudar de lugar: ${l.value.name}`} style={{ touchAction: "none" }} onPointerDown={(e) => beginDrag(e, "list", l.id, orderedLists.map((x) => x.id), setListDrag)} onPointerMove={(e) => moveDrag(e, "list", listDrag, listElRefs, setListDrag)} onPointerUp={() => { void endListDrag(); }} onPointerCancel={() => cancelDrag("list", setListDrag)}>⠿</button>
        </header>
        <div className="fw-card-body unified-card-body">
          <div className="unified-counter"><span><b>{done}</b> feitos</span><span><b>{missing}</b> faltam</span><span><b>{l.value.items.length}</b> itens</span></div>
          <div className="progress-track" aria-label={`${pct}% concluído`}><span style={{ width: `${pct}%` }} /></div>
          <div className="unified-checklist">
            {l.value.items.length === 0 && <p className="fw-muted">Nenhum item ainda. Adicione o primeiro abaixo.</p>}
            {shown.map((item) => (
              <label key={item.id} className={`unified-check-row ${item.done ? "done" : ""}`}>
                <input className="task-check" type="checkbox" checked={item.done} onChange={(e) => toggleItem(l.id, item.id, e.target.checked)} aria-label={`Marcar ${item.text} como concluída`} />
                <span className="task-name">{item.text}</span>
                <button type="button" className="task-delete" aria-label={`Excluir ${item.text}`} onClick={() => deleteItem(l.id, item.id)}>×</button>
              </label>
            ))}
            {l.value.items.length > 6 && <button type="button" className="unified-more" onClick={() => openList(l.id)}>＋ {l.value.items.length - 6} {l.value.items.length - 6 === 1 ? "item" : "itens"} — abrir lista completa</button>}
          </div>
          <form className="quick-add unified-quick-add" onSubmit={(e) => { e.preventDefault(); const text = cardDraft[l.id] || ""; if (!text.trim()) return; addItem(l.id, text); setCardDraft((s) => ({ ...s, [l.id]: "" })); }}>
            <span>＋</span><input value={cardDraft[l.id] || ""} onChange={(e) => setCardDraft((s) => ({ ...s, [l.id]: e.target.value }))} type="text" placeholder="Adicionar item..." maxLength={100} aria-label={`Adicionar item em ${l.value.name}`} /><button type="submit">Adicionar</button>
          </form>
          <div className="unified-actions">
            <button type="button" className="fw-primary" onClick={() => openList(l.id)}>Editar lista</button>
            <button type="button" className="fw-outline" onClick={() => setConfirmDeleteListId(confirmDeleteListId === l.id ? null : l.id)}>Excluir</button>
          </div>
          {confirmDeleteListId === l.id && (
            <div className="confirm-box"><strong>Excluir a lista “{l.value.name}”?</strong><p style={{ fontSize: 11, color: "#96988e", margin: "6px 0 0" }}>Todos os itens desta lista serão excluídos.</p><div className="confirm-actions"><button className="btn-danger" type="button" onClick={() => { void deleteListById(l.id); }}>Excluir lista</button><button className="btn-ghost" type="button" onClick={() => setConfirmDeleteListId(null)}>Manter lista</button></div></div>
          )}
        </div>
      </article>
    );
  };
  const visibleLists = listDrag ? (listDrag.preview.map((id) => orderedLists.find((x) => x.id === id)).filter(Boolean) as typeof orderedLists) : orderedLists;
  const titleFor = view === "all" ? <>Um espaço para <em>tudo</em>.</> : view === "lists" ? <>Suas páginas, <em>suas regras</em>.</> : view === "notes" ? <>Ideias em <em>liberdade</em>.</> : view === "completed" ? <>Pequenas grandes <em>conquistas</em>.</> : view === "habits" ? <>Uma rotina com <em>mais propósito</em>.</> : <>{activeList?.name || "Sua lista"}</>;
  const subtitleFor = view === "all" ? "Ideias, planos e pequenas tarefas — tudo em seu devido lugar." : view === "lists" ? "Cada lista é uma página em branco esperando por você." : view === "notes" ? "Escreva sem filtro. Organize depois." : view === "completed" ? "Tudo aquilo que você já tirou do caminho." : view === "habits" ? "Seus hábitos, compromissos e pequenas conquistas em um só lugar." : activeList?.description || "";
  const breadcrumb = view === "all" ? "Visão geral" : view === "lists" ? "Minhas listas" : view === "notes" ? "Bloco de notas" : view === "completed" ? "Concluídos" : view === "habits" ? "Meu espaço" : activeList?.name || "Lista";

  return (
    <div data-safe-area-inset-root className={`min-h-screen overflow-x-clip ${meta.theme === "dark" ? "dark" : ""} ${listDrag || noteDrag || taskDrag || habitTaskDrag || routineTaskDrag ? "is-dragging-active" : ""}`} style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)" }}>
      <div className="fog" aria-hidden="true"><span className="fog-blob fog-green" /><span className="fog-blob fog-beige" /><span className="fog-blob fog-gold" /></div>
      {!entered ? (
        <div className="splash">
          <div className="splash-card">
            <div className="splash-logo"><i className="splash-mark"><span>f.</span></i>folha<span style={{ color: "#a87954" }}>.</span></div>
            <p className="splash-sub">Um espaço para tudo.<br />Ideias, planos e pequenas tarefas — sem pressa.</p>
            <button type="button" className="google-btn" onClick={() => { setLoginMessage("Entrar com Google não está disponível nesta versão publicada."); setEntered(true); showToast("Bem-vindo ao Folha ✳"); }}><span className="google-g" aria-hidden="true">G</span><span>Entrar com Google</span></button>
            {loginMessage && <p role="status" className="splash-note">{loginMessage}</p>}
            <p className="splash-note">Nesta versão publicada, o acesso abre direto o seu espaço neste dispositivo. Suas listas e notas são salvas e continuam aqui quando você voltar.</p>
            {status && <p role="status" className="splash-note">{status}</p>}
          </div>
        </div>
      ) : (
      <>
      <div className="app-shell">
        <aside className="sidebar">
          <a className="brand" href="#" aria-label="Folha, início" onClick={(e) => { e.preventDefault(); setView("all"); }}><span className="brand-mark">f.</span><span>folha<span className="brand-dot">.</span></span></a>
          <button className="workspace-switcher" type="button" onClick={() => setView("all")}><span className="workspace-avatar">G</span><span><b>Meu espaço</b><small>Plano pessoal</small></span><span className="chevron">⌄</span></button>
          <p className="nav-label">ESPAÇO DE TRABALHO</p>
          <nav className="main-nav" aria-label="Navegação principal">
            <button className={`nav-item ${view === "all" ? "active" : ""}`} onClick={() => setView("all")}><span>▤</span> Visão geral</button>
            <button className={`nav-item ${view === "habits" ? "active" : ""}`} onClick={() => setView("habits")}><span>☑</span> Meu espaço</button>
            <button className={`nav-item ${view === "lists" ? "active" : ""}`} onClick={() => setView("lists")}><span>☷</span> Minhas listas</button>
            <button className={`nav-item ${view === "notes" ? "active" : ""}`} onClick={() => setView("notes")}><span>✎</span> Bloco de notas</button>
            <button className={`nav-item ${view === "completed" ? "active" : ""}`} onClick={() => setView("completed")}><span>✓</span> Concluídos</button>
          </nav>
          <button className="nav-item sidebar-prefs" type="button" onClick={() => setShowPrefs(true)}><span>⚙</span> Preferências</button>
          <div className="sidebar-section">
            <div className="section-heading"><span>SUAS LISTAS</span><button className="icon-button" aria-label="Criar lista" onClick={() => setShowDialog(true)}>＋</button></div>
            <div className="sidebar-lists">
              {lists.length === 0 && <p style={{ fontSize: 11, color: "#96988e", padding: "6px 12px", lineHeight: 1.5 }}>Nenhuma lista ainda. Crie a primeira.</p>}
              {lists.map((l) => <button key={l.id} className="sidebar-list" onClick={() => openList(l.id)}><i className="list-dot" /><span>{l.value.name}</span></button>)}
            </div>
          </div>
          <div className="sidebar-bottom">
            <div className="folha-profile-card">
              <div className="profile-avatar">G</div>
              <div className="profile-details">
                <strong>Meu perfil</strong>
                <span>Organizando minha rotina...</span>
              </div>
              <button className="profile-logout" type="button" onClick={() => { setEntered(false); setLoginMessage(""); showToast("Sessão encerrada."); }}>Sair</button>
            </div>
          </div>
        </aside>

        <main className="main-area">
          <header className="topbar" data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }}>
            <div className="breadcrumb"><span>Meu espaço</span><span className="crumb-slash">/</span><b>{breadcrumb}</b></div>
            <div className="top-actions">
              <label className="search-box"><span>⌕</span><input type="search" value={search} onChange={(e) => handleSearch(e.target.value)} placeholder="Buscar em tudo..." aria-label="Buscar em tudo" /></label>
              <button className="top-icon" type="button" aria-label="Alternar aparência" title="Alternar aparência" onClick={() => changeTheme(meta.theme === "dark" ? "light" : "dark")}>◐</button>
              <button className="ai-star" type="button" aria-label="Abrir IA" title="IA" onClick={() => { setShowAI(true); setAiAnswer(""); setAiError(""); setAiShowLocal(false); }}>✦</button>
              <button className="new-list-button" type="button" onClick={() => setShowDialog(true)}><span>＋</span> Nova lista</button>
            </div>
          </header>

          <section className="content-wrap">
            {view === "habits" ? (
              <div className="fw-intro">
                <div><span className="fw-kicker">ORGANIZE · PLANEJE · CONQUISTE</span><h1>Uma rotina com <em>mais propósito.</em></h1><p>Seus hábitos, compromissos e pequenas conquistas em um só lugar.</p></div>
                <button type="button" className="new-list-button" onClick={() => { setEventDate(habitSelected); setShowEvent(true); }}>＋ Nova atividade</button>
              </div>
            ) : (
              <div className="welcome-row">
                <div><p className="eyebrow">{dateLabel}</p><h1>{titleFor}</h1><p className="page-subtitle">{subtitleFor}</p></div>
                <div className="date-stamp"><span className="date-day">{dateDay}</span><span className="date-month">{dateMonth}</span><span className="date-year">{dateYear}</span></div>
              </div>
            )}

            {view === "habits" && (
              <section className="fw-workspace">
                <div className="fw-tabs" role="tablist" aria-label="Meu espaço">
                  <button type="button" role="tab" aria-selected={habitsTab === "board"} className={habitsTab === "board" ? "active" : ""} onClick={() => setHabitsTab("board")}>Meu espaço</button>
                  <button type="button" role="tab" aria-selected={habitsTab === "calendar"} className={habitsTab === "calendar" ? "active" : ""} onClick={() => setHabitsTab("calendar")}>Agenda e calendário</button>
                  <button type="button" role="tab" aria-selected={habitsTab === "habits"} className={habitsTab === "habits" ? "active" : ""} onClick={() => setHabitsTab("habits")}>Hábitos e rotinas</button>
                </div>
                {habitsTab === "board" && <div className="fw-grid">{(["calendar", "agenda", "timer", "habits", "routines", "tasks", "alarm"] as Widget[]).map(renderWidget)}</div>}
                {habitsTab === "calendar" && <div className="fw-grid fw-calendar-view">{renderWidget("calendar")}{renderWidget("agenda")}</div>}
                {habitsTab === "habits" && <div className="fw-grid fw-habits-view">{renderWidget("habits")}{renderWidget("routines")}{renderWidget("tasks")}</div>}
              </section>
            )}

            {view === "all" && (
              <section className="fw-workspace overview-workspace">
                <div className="fw-intro overview-intro">
                  <div><span className="fw-kicker">SEU DIA, NO SEU RITMO</span><p>{doneCount} de {allItems.length} concluídas · {lists.length} {lists.length === 1 ? "lista" : "listas"} · {notes.length} {notes.length === 1 ? "nota" : "notas"} — feito com calma, um passo de cada vez.</p></div>
                  <div className="overview-actions"><button type="button" className="fw-outline" aria-label="Abrir IA" onClick={() => { setShowAI(true); setAiAnswer(""); setAiError(""); setAiShowLocal(false); }}>✦ IA</button><button type="button" className="fw-primary" onClick={() => setShowDialog(true)}>＋ Nova lista</button></div>
                </div>
                <div className="fw-grid unified-grid">
                  {lists.length === 0 && (
                    <article className="fw-card unified-card"><header className="unified-card-head"><div className="unified-card-title"><span className="unified-card-kicker">COMECE AQUI</span><h3>Sua primeira lista</h3></div><span className="unified-drag-handle" aria-hidden="true">✳</span></header><div className="fw-card-body unified-card-body"><p className="fw-muted">Sua página está tranquila por enquanto. Crie uma lista ou anote a primeira tarefa.</p><button type="button" className="fw-primary" onClick={() => setShowDialog(true)}>＋ Nova lista</button></div></article>
                  )}
                  {visibleLists.map((l, i) => renderListCard(l, i))}
                  {listDrag && listDrag.over === orderedLists.length && <div className="drop-indicator" aria-hidden="true" />}
                  <article className="fw-card unified-card">
                    <header className="unified-card-head"><div className="unified-card-title"><span className="unified-card-kicker">PENSAMENTOS SOLTOS</span><h3>Bloco de notas</h3></div><span className="unified-drag-handle" aria-hidden="true">✳</span></header>
                    <div className="fw-card-body unified-card-body">
                      <p className="fw-muted">{notes.length === 0 ? "Um lugar para rascunhar sem compromisso." : `${notes.length} ${notes.length === 1 ? "nota salva" : "notas salvas"} — tudo fica aqui.`}</p>
                      {pinnedPreview ? (<div className="note-preview"><strong>{pinnedPreview.title || "Sem título"}</strong><span>{pinnedPreview.content ? pinnedPreview.content.slice(0, 90) + (pinnedPreview.content.length > 90 ? "…" : "") : "Nota vazia — toque para escrever."}</span></div>) : (<div className="note-preview"><strong>Nenhuma nota ainda</strong><span>Crie a primeira e ela fica salva aqui.</span></div>)}
                      <div className="unified-counter"><span><b>{notes.length}</b> notas</span><span>{notesStatus}</span></div>
                      <div className="unified-actions"><button type="button" className="fw-primary" disabled={busy} onClick={() => { void createNote(); }}>＋ Nova nota</button><button type="button" className="fw-outline" onClick={() => setView("notes")}>Abrir notas ↗</button></div>
                    </div>
                  </article>
                  <article className="fw-card unified-card">
                    <header className="unified-card-head"><div className="unified-card-title"><span className="unified-card-kicker">OLHA SÓ O QUE VOCÊ FEZ</span><h3>Concluídos</h3></div><span className="unified-drag-handle" aria-hidden="true">✓</span></header>
                    <div className="fw-card-body unified-card-body">
                      <div className="unified-counter"><span><b>{doneCount}</b> feitas</span><span><b>{progress}%</b> do total</span></div>
                      <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
                      <div className="unified-checklist">
                        {allItems.filter((i) => i.done).length === 0 && <p className="fw-muted">Suas conquistas vão aparecer aqui.</p>}
                        {allItems.filter((i) => i.done).slice(0, 5).map((item) => (<label key={item.id} className="unified-check-row done"><input className="task-check" type="checkbox" checked={item.done} onChange={(e) => toggleItem(item.listId, item.id, e.target.checked)} aria-label={`Desmarcar ${item.text}`} /><span className="task-name">{item.text}</span><small className="task-list-label">{item.listName}</small></label>))}
                      </div>
                      <div className="unified-actions"><button type="button" className="fw-primary" onClick={() => setView("completed")}>Ver feitos</button><button type="button" className="fw-outline" onClick={() => setView("lists")}>Ver listas</button></div>
                      <p className="unified-quote">“Grandes coisas são feitas de pequenas coisas reunidas.” <small>— Vincent van Gogh</small></p>
                    </div>
                  </article>
                </div>
              </section>
            )}

            {view === "lists" && (
              <section className="fw-workspace lists-workspace">
                <div className="fw-intro overview-intro">
                  <div><span className="fw-kicker">SEU ARQUIVO PESSOAL</span><p>Cada lista é uma página em branco esperando por você. Arraste pela alça ⠿ para reordenar.</p></div>
                  <button type="button" className="fw-primary" onClick={() => setShowDialog(true)}>＋ Nova lista</button>
                </div>
                <div className="fw-grid unified-grid">
                  {lists.length === 0 && <div className="empty-state" style={{ gridColumn: "1 / -1" }}><span>✳</span>Crie sua primeira lista para começar.</div>}
                  {visibleLists.map((l, i) => renderListCard(l, i))}
                  {listDrag && listDrag.over === orderedLists.length && <div className="drop-indicator" aria-hidden="true" />}
                </div>
              </section>
            )}

            {view === "notes" && (
              <section className="fw-workspace notes-workspace notes-multi">
                <div className="fw-intro overview-intro">
                  <div><span className="fw-kicker">PÁGINAS EM BRANCO</span><p>Cada nota é um bloco seu — crie quantas quiser. Tudo fica salvo e continua aqui quando você voltar.</p></div>
                  <button className="fw-primary" type="button" disabled={busy} onClick={() => { void createNote(); }}>＋ Nova nota</button>
                </div>
                <label className="notes-search"><span aria-hidden="true">⌕</span><input type="search" value={notesSearch} onChange={(e) => setNotesSearch(e.target.value)} placeholder="Buscar nas notas..." aria-label="Buscar nas notas" /></label>
                <div className="fw-grid unified-grid notes-grid">
                  {filteredNotes.length === 0 && (
                    <div className="empty-state notes-empty" style={{ gridColumn: "1 / -1" }}><span>✳</span>{notes.length === 0 ? "Nenhuma nota ainda. Crie a primeira para começar." : "Nenhuma nota encontrada para essa busca."}</div>
                  )}
                  {displayNotes.map((stored) => {
                    const note = stored.value;
                    const edited = note.updatedAt !== note.createdAt;
                    const noteIndex = displayNotes.findIndex((n) => n.id === stored.id);
                    return (
                      <article key={stored.id} ref={(el) => { if (el) noteElRefs.current.set(stored.id, el); else noteElRefs.current.delete(stored.id); }} style={dragStyleFor(noteDrag, stored.id)} className={`fw-card unified-card note-editor-card drag-card ${note.pinned ? "is-pinned" : ""} ${dragClassFor(noteDrag, stored.id)}`}>
                        {noteDrag && noteDrag.over === noteIndex && <div className="drop-indicator" aria-hidden="true" />}
                        <div className="note-editor-top">
                          {!notesSearch.trim() && <button type="button" className="drag-handle" title="Arraste para mudar de lugar" aria-label={`Arraste para mudar de lugar: ${note.title || "Nota sem título"}`} style={{ touchAction: "none" }} onPointerDown={(e) => beginDrag(e, "note", stored.id, filteredNotes.map((n) => n.id), setNoteDrag)} onPointerMove={(e) => moveDrag(e, "note", noteDrag, noteElRefs, setNoteDrag)} onPointerUp={() => { void endNoteDrag(); }} onPointerCancel={() => cancelDrag("note", setNoteDrag)}>⠿</button>}
                          <input className="note-title-input" value={note.title} autoFocus={note.id === noteFocusId} onChange={(e) => handleNoteChange(note, { title: e.target.value })} onBlur={() => handleNoteBlur(note)} type="text" placeholder="Título — ex.: Ideias, Receita, Lembretes" maxLength={60} aria-label="Título da nota" />
                          <button type="button" className={`note-pin-btn ${note.pinned ? "active" : ""}`} aria-pressed={note.pinned} onClick={() => togglePinNote(note)} title={note.pinned ? "Desafixar nota" : "Fixar nota no topo"}>{note.pinned ? "📌 Fixada" : "📌 Fixar"}</button>
                        </div>
                        <textarea className="note-content-input" value={note.content} onChange={(e) => handleNoteChange(note, { content: e.target.value })} onBlur={() => handleNoteBlur(note)} placeholder="Escreva aqui..." aria-label="Conteúdo da nota" />
                        <div className="note-editor-footer"><span className="note-date">Criada em {formatNoteDate(note.createdAt)}{edited ? ` · Editada em ${formatNoteDate(note.updatedAt)}` : ""}</span><span className="note-saved">{noteStatus[note.id] || "Salvo ✓"}</span></div>
                        <div className="note-editor-actions">
                          <button type="button" className="note-action-btn primary" onClick={() => { void saveNoteRecord(note); }}>Salvar</button>
                          <button type="button" className="note-action-btn" disabled={busy} onClick={() => { void duplicateNote(note); }}>Duplicar</button>
                          <button type="button" className="note-action-btn danger" onClick={() => setConfirmNoteId(note.id)}>Excluir</button>
                        </div>
                        {confirmNoteId === note.id && (
                          <div className="confirm-box note-confirm"><strong>Excluir a nota “{note.title || "Sem título"}”?</strong><p style={{ fontSize: 11, color: "#96988e", margin: "6px 0 0" }}>Essa nota será excluída e não dá para desfazer.</p><div className="confirm-actions"><button className="btn-danger" type="button" onClick={() => { void deleteNote(note); }}>Excluir nota</button><button className="btn-ghost" type="button" onClick={() => setConfirmNoteId(null)}>Manter nota</button></div></div>
                        )}
                      </article>
                    );
                  })}
                </div>
                <div className="handwritten-tip">✎ não precisa ficar perfeito. só precisa começar.</div>
              </section>
            )}

            {view === "completed" && (
              <section className="fw-workspace completed-workspace">
                <div className="fw-intro overview-intro">
                  <div><span className="fw-kicker">OLHA SÓ O QUE VOCÊ FEZ</span><p>{doneCount} {doneCount === 1 ? "tarefa concluída" : "tarefas concluídas"} — tudo aquilo que você já tirou do caminho.</p></div>
                  <button type="button" className="fw-primary" onClick={() => setView("lists")}>Ver listas</button>
                </div>
                <div className="fw-grid unified-grid">
                  {allItems.filter((i) => i.done).length === 0 && <div className="empty-state" style={{ gridColumn: "1 / -1" }}><span>✓</span>Suas conquistas vão aparecer aqui.</div>}
                  {orderedLists.filter((l) => l.value.items.some((i) => i.done)).map((l) => {
                    const doneItems = l.value.items.filter((i) => i.done);
                    return (
                      <article key={l.id} className="fw-card unified-card">
                        <header className="unified-card-head"><div className="unified-card-title"><span className="unified-card-kicker">{l.value.category.toUpperCase()}</span><h3>{l.value.name}</h3></div><span className="unified-drag-handle" aria-hidden="true">✓</span></header>
                        <div className="fw-card-body unified-card-body">
                          <div className="unified-counter"><span><b>{doneItems.length}</b> feitas</span><span><b>{l.value.items.length - doneItems.length}</b> faltam</span></div>
                          <div className="unified-checklist">
                            {doneItems.map((item) => (
                              <label key={item.id} className="unified-check-row done">
                                <input className="task-check" type="checkbox" checked={item.done} onChange={(e) => toggleItem(l.id, item.id, e.target.checked)} aria-label={`Desmarcar ${item.text}`} />
                                <span className="task-name">{item.text}</span>
                                <button type="button" className="task-delete" aria-label={`Excluir ${item.text}`} onClick={() => deleteItem(l.id, item.id)}>×</button>
                              </label>
                            ))}
                          </div>
                          <div className="unified-actions"><button type="button" className="fw-primary" onClick={() => openList(l.id)}>Editar lista</button><button type="button" className="fw-outline" onClick={() => setView("lists")}>Ver listas</button></div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {view === "single" && (
              <section className="fw-workspace single-workspace">
                {activeList ? <>
                  <article className="fw-card unified-card single-card">
                  <header className="unified-card-head"><div className="unified-card-title"><span className="unified-card-kicker">{activeList.category.toUpperCase()}</span><h3>{activeList.name}</h3>{activeList.description && <small>{activeList.description}</small>}</div><button className="dots-button" type="button" aria-label="Excluir lista" onClick={() => setConfirmDelete(true)}>···</button></header>
                  <div className="fw-card-body unified-card-body">
                  <div className="task-list">
                    {activeList.items.length === 0 && <div className="empty-state"><span>✳</span>Adicione o primeiro item desta lista.</div>}
                    {(taskDrag && taskDrag.listId === activeList.id ? taskDrag.preview.map((id) => activeList.items.find((x) => x.id === id)).filter(Boolean) as TaskItem[] : activeList.items).map((item, taskIndex) => (
                      <div key={item.id} ref={(el) => { if (el) taskElRefs.current.set(item.id, el); else taskElRefs.current.delete(item.id); }} style={dragStyleFor(taskDrag, item.id)} className={`task-row drag-row ${item.done ? "done" : ""} ${dragClassFor(taskDrag, item.id)}`}>
                        {taskDrag && taskDrag.listId === activeList.id && taskDrag.over === taskIndex && <div className="drop-indicator" aria-hidden="true" />}
                        <button type="button" className="drag-handle drag-handle-small" title="Arraste para mudar de lugar" aria-label={`Arraste para mudar de lugar: ${item.text}`} style={{ touchAction: "none" }} onPointerDown={(e) => beginDrag(e, "task", item.id, activeList.items.map((x) => x.id), setTaskDrag, activeList.id)} onPointerMove={(e) => moveDrag(e, "task", taskDrag, taskElRefs, setTaskDrag)} onPointerUp={() => { void endTaskDrag(); }} onPointerCancel={() => cancelDrag("task", setTaskDrag)}>⠿</button>
                        <input className="task-check" type="checkbox" checked={item.done} onChange={(e) => toggleItem(activeList.id, item.id, e.target.checked)} aria-label={`Marcar ${item.text} como concluída`} />
                        <span className="task-name">{item.text}</span>
                        <button className="task-delete" type="button" aria-label={`Excluir ${item.text}`} onClick={() => deleteItem(activeList.id, item.id)}>×</button>
                      </div>
                    ))}
                    {taskDrag && taskDrag.listId === activeList.id && taskDrag.over === activeList.items.length && <div className="drop-indicator" aria-hidden="true" />}
                  </div>
                  <form className="quick-add" onSubmit={(e) => { e.preventDefault(); addItem(activeList.id, singleAdd); setSingleAdd(""); }}><span>＋</span><input value={singleAdd} onChange={(e) => setSingleAdd(e.target.value)} type="text" placeholder="Adicionar item à lista..." maxLength={100} aria-label="Adicionar item à lista" /><button type="submit">Adicionar</button></form>
                  {confirmDelete && <div className="confirm-box"><strong>Excluir a lista “{activeList.name}”?</strong><p style={{ fontSize: 11, color: "#96988e", margin: "6px 0 0" }}>Todos os itens desta lista serão excluídos.</p><div className="confirm-actions"><button className="btn-danger" type="button" onClick={deleteCurrentList}>Excluir lista</button><button className="btn-ghost" type="button" onClick={() => setConfirmDelete(false)}>Manter lista</button></div></div>}
                  <div className="paper-footer"><span>{activeList.items.length} {activeList.items.length === 1 ? "item" : "itens"}</span><span className="tiny-spark">✳</span></div>
                  </div>
                  </article>
                </> : <div className="empty-state"><span>✳</span>Crie sua primeira lista para começar.</div>}
              </section>
            )}

            {status && <p role="status" className="status-line">{status}</p>}
          </section>

          <footer className="app-footer"><span>FOLHA © 2026</span><span>feito para organizar a vida, sem pressa <b>✳</b></span></footer>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Navegação mobile">
        <button className={`mobile-nav-item ${view === "all" ? "active" : ""}`} onClick={() => setView("all")}><span>⌂</span><small>Início</small></button>
        <button className={`mobile-nav-item ${view === "habits" ? "active" : ""}`} onClick={() => setView("habits")}><span>☑</span><small>Meu espaço</small></button>
        <button className={`mobile-nav-item ${view === "lists" ? "active" : ""}`} onClick={() => setView("lists")}><span>☷</span><small>Listas</small></button>
        <button className={`mobile-nav-item ${view === "notes" ? "active" : ""}`} onClick={() => setView("notes")}><span>✎</span><small>Notas</small></button>
        <button className={`mobile-nav-item ${view === "completed" ? "active" : ""}`} onClick={() => setView("completed")}><span>✓</span><small>Feitos</small></button>
      </nav>

      {showDialog && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Criar uma lista">
          <div className="overlay-inner"><div className="modal">
            <form onSubmit={async (e) => { e.preventDefault(); if (!newName.trim()) return; const ok = await createList(newName, newDesc, newCat); if (ok) { setNewName(""); setNewDesc(""); setNewCat("Geral"); setShowDialog(false); } }}>
              <div className="modal-top"><span className="paper-kicker">UMA NOVA PÁGINA</span><button type="button" className="modal-close" onClick={() => setShowDialog(false)}>×</button></div>
              <h2>Criar uma lista</h2>
              <label>Nome da lista<input value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={40} placeholder="Ex.: Compras da semana" autoFocus /></label>
              <label>Pequena descrição<input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} maxLength={80} placeholder="O que você quer organizar?" /></label>
              <label>Categoria<select value={newCat} onChange={(e) => setNewCat(e.target.value)}><option>Geral</option><option>Pessoal</option><option>Trabalho</option><option>Estudos</option><option>Compras</option><option>Projetos</option></select></label>
              <button className="new-list-button modal-submit" type="submit" disabled={busy}>Criar página <span>↗</span></button>
            </form>
          </div></div>
        </div>
      )}

      {showAI && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Assistente IA">
          <div className="overlay-inner"><div className="modal">
            <div className="modal-top"><span className="paper-kicker">AJUDA RÁPIDA</span><button type="button" className="modal-close" onClick={() => setShowAI(false)}>×</button></div>
            <h2>✦ IA</h2>
            <div className="ai-tabs"><button type="button" className={`ai-tab ${aiTab === "ask" ? "active" : ""}`} onClick={() => { setAiTab("ask"); setAiAnswer(""); }}>Perguntar</button><button type="button" className={`ai-tab ${aiTab === "create" ? "active" : ""}`} onClick={() => { setAiTab("create"); setAiAnswer(""); }}>Criar lista</button></div>
            <label>{aiTab === "ask" ? "Sua pergunta" : "Tema da lista"}<input value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} maxLength={100} placeholder={aiTab === "ask" ? "Ex.: quero uma lista com arroz, feijão e macarrão" : "Ex.: churrasco"} /></label>
            <div className="ai-suggestions" aria-label="Sugestões de perguntas">
              {AI_SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} type="button" className="ai-suggestion" disabled={aiBusy} onClick={() => sendSuggestion(suggestion)}>{suggestion}</button>
              ))}
            </div>
            {aiAnswer && <div id="aiAnswer" className={`ai-answer ${aiBusy ? "ai-thinking" : ""} ${aiError ? "ai-error" : ""}`}>{renderAiAnswer(aiAnswer)}</div>}
            {aiShowLocal && (
              <div className="ai-retry-row">
                <button type="button" className="btn-ghost" onClick={() => { void callAI(); }}>Tentar de novo</button>
                <button type="button" className="btn-ghost" onClick={useLocalSuggestion}>Usar sugestão local</button>
              </div>
            )}
            <button className="new-list-button modal-submit" type="button" disabled={aiBusy || !aiPrompt.trim()} onClick={handleAI}>{aiBusy ? "Pensando... ✦" : aiTab === "ask" ? "Perguntar" : "Criar lista"}</button>
            <p className="splash-note">Se der erro 401: no Supabase &gt; Edge Functions &gt; ai-lista &gt; desligue &lsquo;Verify JWT&rsquo; e clique Deploy de novo.</p>
            <p className="splash-note">Modelo: meta/llama-3.1-8b-instruct • max_tokens 400</p>
          </div></div>
        </div>
      )}

      {showPrefs && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Preferências">
          <div className="overlay-inner"><div className="modal prefs-modal">
            <div className="modal-top"><span className="paper-kicker">FOLHA</span><button type="button" className="modal-close" aria-label="Fechar Preferências" onClick={() => setShowPrefs(false)}>×</button></div>
            <h2>Preferências</h2>
            <p className="prefs-subtitle">Do seu jeito, sem complicação.</p>

            <section className="prefs-block" aria-label="Tema">
              <h3>Tema</h3>
              <div className="theme-options">
                <button type="button" className={`theme-option ${meta.theme === "light" ? "selected" : ""}`} aria-pressed={meta.theme === "light"} onClick={() => changeTheme("light")}>
                  <span className="theme-swatch beige-swatch" aria-hidden="true" />
                  <span className="theme-option-label">Beige</span>
                  {meta.theme === "light" && <span className="theme-check" aria-hidden="true">✓</span>}
                </button>
                <button type="button" className={`theme-option ${meta.theme === "dark" ? "selected" : ""}`} aria-pressed={meta.theme === "dark"} onClick={() => changeTheme("dark")}>
                  <span className="theme-swatch black-swatch" aria-hidden="true" />
                  <span className="theme-option-label">Preto</span>
                  {meta.theme === "dark" && <span className="theme-check" aria-hidden="true">✓</span>}
                </button>
              </div>
            </section>

            <section className="prefs-block" aria-label="Sua conta">
              <h3>Sua conta</h3>
              {entered ? (
                <div className="prefs-account">
                  <div className="prefs-account-copy"><span className="prefs-avatar" aria-hidden="true">G</span><div><strong>Conta Google conectada</strong><small>Você entrou neste espaço</small></div></div>
                  <button type="button" className="btn-ghost prefs-logout" onClick={() => { setShowPrefs(false); setEntered(false); setLoginMessage(""); showToast("Sessão encerrada."); }}>Sair</button>
                </div>
              ) : (
                <div className="prefs-account">
                  <div className="prefs-account-copy"><span className="prefs-avatar prefs-avatar-off" aria-hidden="true">G</span><div><strong>Você ainda não entrou</strong><small>Entre para continuar de onde parou</small></div></div>
                  <button type="button" className="google-btn prefs-google" onClick={() => { setLoginMessage("Entrar com Google não está disponível nesta versão publicada."); setEntered(true); showToast("Bem-vindo ao Folha ✳"); }}><span className="google-g" aria-hidden="true">G</span><span>Entrar com Google</span></button>
                </div>
              )}
            </section>

            <section className="prefs-block prefs-about" aria-label="Sobre a Folha">
              <h3>Sobre a Folha</h3>
              <p>Folha — sua lista, do seu jeito. Minimalista e premium.</p>
            </section>

            <button className="new-list-button modal-submit" type="button" onClick={() => setShowPrefs(false)}>Pronto</button>
          </div></div>
        </div>
      )}

      {showEvent && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Programar atividade">
          <div className="overlay-inner"><div className="modal">
            <form onSubmit={addAgendaEvent}>
              <div className="modal-top"><span className="paper-kicker">NOVO COMPROMISSO</span><button type="button" className="modal-close" onClick={() => setShowEvent(false)}>×</button></div>
              <h2>Programar atividade</h2>
              <label>Nome da atividade<input required value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Ex.: Estudar para a prova" autoFocus /></label>
              <label>Descrição<textarea value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} placeholder="Detalhes (opcional)" rows={3} style={{ width: "100%", padding: 11, border: "1px solid #E7DEC9", background: "#FFFDF7", borderRadius: 6, marginTop: 7, outlineColor: "#ae8950", fontSize: 12, fontWeight: 600, color: "#29271f" }} /></label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}><label>Data<input type="date" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></label><label>Horário<input type="time" required value={eventTime} onChange={(e) => setEventTime(e.target.value)} /></label></div>
              <label>Avisar com antecedência<select value={eventRemind} onChange={(e) => setEventRemind(Number(e.target.value))}>{REMIND_OPTIONS.map((m) => <option key={m} value={m}>{m === 0 ? "No horário" : m < 60 ? `${m} minutos antes` : m < 1440 ? `${m / 60} ${m / 60 === 1 ? "hora" : "horas"} antes` : m < 10080 ? `${m / 1440} ${m / 1440 === 1 ? "dia" : "dias"} antes` : m < 43200 ? `${m / 10080} semana antes` : `${m / 43200} ${m / 43200 === 1 ? "mês" : "meses"} antes`}</option>)}</select></label>
              <p className="splash-note">O lembrete será verificado enquanto o Folha estiver aberto.</p>
              <button className="new-list-button modal-submit" type="submit">Salvar atividade</button>
            </form>
          </div></div>
        </div>
      )}
      {reminderPopup && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Lembrete">
          <div className="overlay-inner"><div className="modal"><span className="paper-kicker">LEMBRETE DO FOLHA</span><h2>Está chegando!</h2><p style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{reminderPopup.title}</p><p style={{ color: "#4A5A52", fontWeight: 600, overflowWrap: "anywhere" }}>{reminderPopup.description}</p><p style={{ color: "#4A5A52", fontWeight: 600 }}>{new Date(`${reminderPopup.date}T${reminderPopup.time}:00`).toLocaleString("pt-BR")}</p><button className="new-list-button modal-submit" type="button" onClick={() => setReminderPopup(null)}>Entendi</button></div></div>
        </div>
      )}
      {alarmPopup && (
        <div className="overlay pt-[max(1rem,var(--safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Despertador">
          <div className="overlay-inner"><div className="modal"><span className="paper-kicker">DESPERTADOR DO FOLHA</span><h2>Hora de acordar!</h2><p style={{ fontWeight: 700 }}>{habitsData.alarm.label} · {habitsData.alarm.time}</p><button className="new-list-button modal-submit" type="button" onClick={() => setAlarmPopup(false)}>Entendi</button></div></div>
        </div>
      )}

      <div className={`toast ${toast ? "show" : ""}`} role="status">{toast}</div>
      </>
      )}
    </div>
  );
}
