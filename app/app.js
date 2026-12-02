/* Radar de Quejas · Interfaz web (HTML + JS puro)
   Todas las cifras salen del JSON del panel (mock o webhook de n8n).
   La página no guarda claves: solo conoce las URL de CONFIG. */

const MOTIVOS = ["Transacción no reconocida", "Transacción mal aplicada", "Cobro de comisiones",
  "Demora en atención", "Falla en app o canal digital", "Otro", "Sin clasificar"];
const GRISES = ["#495057", "#868e96", "#adb5bd", "#ced4da", "#dee2e6", "#e9ecef", "#f1f3f5"];
const ROJO = "#e03131";
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const estado = {
  panel: null,            // último JSON del panel
  cache: {},              // quejas vistas (id → queja), para no perder el detalle al recargar
  seleccion: null,        // id de la queja abierta
  revisadas: new Set(),   // revisadas en esta sesión
  sessionId: "s-" + Math.random().toString(36).slice(2, 10),
  grafico: null
};

/* ---------- utilidades ---------- */
const $ = (id) => document.getElementById(id);
const num = (n, dec = 0) => (n === null || n === undefined || isNaN(n)) ? "—"
  : Number(n).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const pct = (a, b) => (a == null || !b) ? null : (a / b - 1) * 100;
const pctTxt = (p) => p == null ? "—" : (p >= 0 ? "+" : "") + num(p, 1) + " %";
function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fecha(iso, conHora = false) {
  if (!iso) return "—";
  const d = iso.length === 10 ? new Date(iso + "T00:00:00") : new Date(iso);
  if (isNaN(d)) return "—";
  let t = `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
  if (conHora) t += " · " + d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
  return t;
}
function diaMes(iso, sumarDias = 0) {
  const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + sumarDias);
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
}
/* Markdown mínimo y seguro: escapa todo y luego aplica **negrilla** y saltos de línea */
function mdSeguro(t) {
  return esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
}
function nombreUsuario() { return $("nombre").value.trim(); }
function guardarNombre() { try { localStorage.setItem("radar_nombre", nombreUsuario()); } catch (e) { } }
function cargarNombre() { try { $("nombre").value = localStorage.getItem("radar_nombre") || ""; } catch (e) { } }
function mostrarError(msg) { const e = $("error"); e.textContent = msg; e.hidden = !msg; }

/* ---------- acceso a datos (mock o n8n) ---------- */
async function api(ruta, opciones = {}) {
  const r = await fetch(CONFIG.API_BASE + ruta, opciones);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const post = (ruta, cuerpo) => api(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });

async function obtenerPanel() {
  if (CONFIG.USE_MOCK) {
    const r = await fetch(CONFIG.MOCK_URL);
    if (!r.ok) throw new Error("No se encontró " + CONFIG.MOCK_URL);
    return r.json();
  }
  return api("/radar/panel");
}
async function obtenerHistorial(id) {
  if (CONFIG.USE_MOCK) {
    const q = estado.cache[id];
    const h = [{ fecha: null, actor: "IA", quien: "clasificador", motivo: q.motivo_original || q.motivo, con_duda: true }];
    if (estado.revisadas.has(id)) h.push({ fecha: new Date().toISOString(), actor: "Persona", quien: nombreUsuario(), motivo: q.motivo, con_duda: false });
    return h;
  }
  return api("/radar/historial?id=" + encodeURIComponent(id));
}

/* ---------- carga y pintado del panel ---------- */
async function cargarPanel() {
  try {
    if (!estado.panel) $("titular").textContent = "Cargando…";
    const p = await obtenerPanel();
    estado.panel = p;
    (p.bandeja || []).forEach((q) => { estado.cache[q.id_solicitud] = { ...estado.cache[q.id_solicitud], ...q }; });
    mostrarError("");
    pintarPanel(p);
    pintarLista();
  } catch (e) {
    mostrarError(CONFIG.USE_MOCK
      ? "No se pudieron cargar los datos de ejemplo. Abre la página con un servidor local (npx serve .), no con doble clic."
      : "No se pudo conectar con n8n. Revisa que esté encendido y que el flujo 09 esté publicado.");
    if (!estado.panel) $("titular").textContent = "Sin datos.";
  }
}

function pintarPanel(p) {
  const k = p.kpis || {}, pi = p.pico || {};
  const corte = p.fecha_corte || CONFIG.FECHA_CORTE;
  document.querySelectorAll(".corte").forEach((e) => e.textContent = diaMes(corte));
  $("periodo").textContent = p.semana ? `Semana ${diaMes(p.semana)} – ${diaMes(p.semana, 6)} · corte ${diaMes(corte)}` : "—";

  const crecePico = pct(pi.semana4, pi.promedio_previas);
  $("titular").innerHTML =
    `<span><span class="rojo">Esta semana:</span> pico de transacciones no reconocidas con tarjeta por app (${pctTxt(crecePico)}).</span>
     <a href="#/revision">Revisa ${num(k.con_duda)} casos con duda y aprueba el informe →</a>`;

  const fuente = (v) => `<p class="fuente">DATO · ${v} · corte ${diaMes(corte)}</p>`;
  $("kpis").innerHTML = `
    <div class="kpi"><div class="etq">Quejas de la semana</div><div class="valor">${num(k.quejas_semana)}</div>
      <div class="sub">${pctTxt(pct(k.quejas_semana, k.promedio_previas))} vs. promedio sem. anteriores (${num(k.promedio_previas)})</div>${fuente("quejas_detalle")}</div>
    <div class="kpi"><div class="etq">En riesgo · 6 a 8 días hábiles</div><span class="tag naranja">EN RIESGO</span><div class="valor">${num(k.en_riesgo)}</div>
      <div class="sub">Abiertas que vencen pronto</div>${fuente("kpi_plazos")}</div>
    <div class="kpi"><div class="etq">Vencidas · más de 8 días hábiles</div><span class="tag rojo">VENCIDAS</span><div class="valor">${num(k.vencidas)}</div>
      <div class="sub">De ${num(k.abiertas)} abiertas al corte</div>${fuente("kpi_plazos")}</div>
    <div class="kpi"><div class="etq">Precisión del clasificador</div><div class="valor">${esc(CONFIG.PRECISION.valor)}</div>
      <div class="sub">${esc(CONFIG.PRECISION.detalle)}</div><p class="fuente">DATO · evaluación v_eval_precision</p></div>`;

  $("pico-titulo").textContent = `Pico: ${pi.motivo || "—"} · ${pi.producto || "—"} · ${pi.canal || "—"}`;
  $("pico-dato").textContent = `${num(pi.semana4)} quejas en la última semana: ${pctTxt(crecePico)} vs. el promedio de las semanas anteriores (${num(pi.promedio_previas, 1)}). Fuente: quejas_detalle.`;
  $("riesgo-dato").textContent = `${num(k.en_riesgo)} quejas abiertas con 6 a 8 días hábiles: vencen en los próximos días.`;
  $("pendientes").textContent = `${num(k.con_duda)} quejas con duda por revisar`;
  pintarGrafico(p.motivos_por_semana || [], p.semana);
}

function pintarGrafico(filas, ultima) {
  const lienzo = $("grafico");
  if (typeof Chart === "undefined") {
    lienzo.parentElement.innerHTML = '<p class="error-txt">No se pudo cargar la librería del gráfico (revisa tu conexión a internet).</p>';
    return;
  }
  const semanas = [...new Set(filas.map((f) => f.semana))].sort();
  const etiquetas = semanas.map((s, i) => `Sem ${i + 1} · ${diaMes(s)}`);
  const datasets = MOTIVOS.map((m, i) => ({
    label: m,
    data: semanas.map((s) => (filas.find((f) => f.semana === s && f.motivo === m) || {}).quejas ?? 0),
    backgroundColor: semanas.map((s) => (m === "Transacción no reconocida" && s === (ultima || semanas.at(-1))) ? ROJO : GRISES[i]),
    borderColor: "#ffffff", borderWidth: 1
  }));
  if (estado.grafico) estado.grafico.destroy();
  estado.grafico = new Chart(lienzo, {
    type: "bar",
    data: { labels: etiquetas, datasets },
    options: {
      maintainAspectRatio: false, animation: false,
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { callback: (v) => num(v) } } },
      plugins: {
        legend: { position: "right", labels: { boxWidth: 12, color: "#1e1e1e" } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${num(c.raw)}` } }
      }
    }
  });
}

/* ---------- bandeja de revisión ---------- */
function pintarLista() {
  const p = estado.panel; if (!p) return;
  const fDuda = $("f-duda").checked, fAlta = $("f-alta").checked;
  const items = (p.bandeja || []).filter((q) => (fDuda && q.con_duda) || (fAlta && q.prioridad === "Alta"));
  $("lista").innerHTML = items.length ? items.map((q) => {
    const tag = q.con_duda ? '<span class="tag naranja">CON DUDA</span>'
      : q.prioridad === "Alta" ? '<span class="tag rojo">ALTA</span>' : '<span class="tag gris">MEDIA/BAJA</span>';
    const rev = estado.revisadas.has(q.id_solicitud) ? '<span class="revisada">✓ Revisada en esta sesión</span>' : "";
    return `<button class="fila ${q.id_solicitud === estado.seleccion ? "sel" : ""}" data-id="${esc(q.id_solicitud)}">
      <span class="id">${esc(q.id_solicitud)}</span><span>${esc(q.motivo)}</span><span>${tag}</span>${rev}</button>`;
  }).join("") : '<p class="gris" style="padding:16px">No hay quejas con estos filtros.</p>';
  const conDuda = (p.bandeja || []).filter((q) => q.con_duda).length;
  $("lista-pie").textContent = `${num(items.length)} en la lista · ${num(conDuda)} con duda · ${num(estado.revisadas.size)} ${estado.revisadas.size === 1 ? "revisada" : "revisadas"} en esta sesión`;
  if (!estado.seleccion && items[0]) abrirQueja(items[0].id_solicitud);
}

async function abrirQueja(id) {
  estado.seleccion = id;
  document.querySelectorAll(".fila").forEach((f) => f.classList.toggle("sel", f.dataset.id === id));
  const q = estado.cache[id]; if (!q) return;
  const colorPlazo = { "Vencida": "rojo", "En riesgo": "naranja", "En plazo": "verde", "Respondida": "gris" }[q.estado_plazo] || "gris";
  const opciones = MOTIVOS.map((m) => `<option ${m === q.motivo ? "selected" : ""}>${esc(m)}</option>`).join("");
  $("detalle").innerHTML = `
    <h2>Queja ${esc(q.id_solicitud)} · ${esc(q.canal)} · ${esc(q.producto)}</h2>
    <p><span class="tag ${colorPlazo}">${esc((q.estado_plazo || "—").toUpperCase())}</span>
       <span class="gris">Radicada ${fecha(q.fecha_radicacion)} · ${num(q.dias_habiles)} días hábiles</span></p>
    <div class="etq-campo">Resumen de la IA</div>
    <div class="caja">${esc(q.resumen || "Sin resumen.")}
      <p class="gris" style="margin:8px 0 0;font-size:12px">El comentario original se mostrará cuando el enmascaramiento de datos sensibles esté construido.</p></div>
    ${estado.revisadas.has(id)
      ? `<div class="caja"><span class="tag verde">REVISADA POR UNA PERSONA</span>
          <p style="margin:8px 0 0"><strong>Motivo actual: ${esc(q.motivo)}</strong> <span class="gris">· la sugerencia original de la IA sigue en el historial.</span></p></div>`
      : `<div class="caja ia"><span class="tag morado">SUGERENCIA IA · POR VALIDAR</span>
          <p style="margin:8px 0 4px"><strong>Motivo: ${esc(q.motivo)} · Prioridad: ${esc(q.prioridad)}${q.con_duda ? " (subida por duda)" : ""}</strong></p>
          <p style="margin:0">Motivo de la duda: <span class="gris">no registrado todavía (pendiente en el clasificador).</span></p></div>`}
    <h2>Decisión de la analista</h2>
    <div class="decision">
      <label>Motivo correcto<select id="d-motivo">${opciones}</select></label>
      <label>Nota (obligatoria si corriges)<input id="d-nota" type="text" maxlength="300" placeholder="Escribe por qué cambias el motivo…"></label>
    </div>
    <div class="botones">
      <button class="btn" id="d-confirmar">Confirmar sugerencia</button>
      <button class="btn primario" id="d-corregir">Corregir y guardar</button>
    </div>
    <p id="d-msg" hidden></p>
    <h2 style="margin-top:20px">Historial (rastro de auditoría)</h2>
    <ul class="historial" id="d-historial"><li class="gris">Cargando…</li></ul>`;
  $("d-confirmar").onclick = () => guardarDecision(id, q.motivo, "Confirmado por la analista", true);
  $("d-corregir").onclick = () => guardarDecision(id, $("d-motivo").value, $("d-nota").value.trim(), false);
  pintarHistorial(id);
}

async function pintarHistorial(id) {
  const ul = $("d-historial"); if (!ul) return;
  try {
    const h = await obtenerHistorial(id);
    if (estado.seleccion !== id) return;
    ul.innerHTML = h.length ? h.map((x) => `<li><span class="tag ${x.actor === "IA" ? "morado" : "azul"}">${esc(x.actor)}</span>
      ${x.fecha ? fecha(x.fecha, true) : ""} · <strong>${esc(x.quien)}</strong> · ${esc(x.motivo)}${x.con_duda ? " · con duda" : ""}</li>`).join("")
      : '<li class="gris">Sin registros.</li>';
  } catch (e) { ul.innerHTML = '<li class="error-txt">No se pudo cargar el historial.</li>'; }
}

async function guardarDecision(id, motivo, nota, esConfirmacion) {
  const q = estado.cache[id];
  const aviso = (t, ok) => { const msg = $("d-msg"); if (!msg) return; msg.textContent = t; msg.className = ok ? "ok" : "error-txt"; msg.hidden = false; };
  if (!nombreUsuario()) { aviso("Escribe tu nombre arriba a la derecha: queda registrado en el historial.", false); $("nombre").focus(); return; }
  if (!esConfirmacion) {
    if (motivo === q.motivo) { aviso("Elige un motivo distinto al sugerido, o usa “Confirmar sugerencia”.", false); return; }
    if (nota.length < 5) { aviso("Escribe una nota corta (mínimo 5 caracteres): explica por qué cambias el motivo.", false); return; }
  }
  const botones = [$("d-confirmar"), $("d-corregir")]; botones.forEach((b) => b.disabled = true);
  const reactivar = () => [$("d-confirmar"), $("d-corregir")].forEach((b) => { if (b) b.disabled = false; });
  try {
    if (CONFIG.USE_MOCK) {
      const enLista = (estado.panel.bandeja || []).find((x) => x.id_solicitud === id);
      if (q.con_duda && estado.panel.kpis) estado.panel.kpis.con_duda -= 1;
      q.motivo_original = q.motivo_original || q.motivo; q.motivo = motivo; q.con_duda = false;
      if (enLista) Object.assign(enLista, { motivo, con_duda: false });
    } else {
      const r = await post("/radar/corregir", { id_solicitud: id, motivo, nota, usuario: nombreUsuario() });
      if (!r || !r.ok) throw new Error("respuesta sin ok");
    }
    estado.revisadas.add(id);
    if (CONFIG.USE_MOCK) { pintarLista(); pintarPanel(estado.panel); } else await cargarPanel();
    await abrirQueja(id);
    aviso(esConfirmacion ? "Sugerencia confirmada. El cambio quedó en el historial."
      : "Motivo actualizado. El cambio quedó en el historial." + (CONFIG.USE_MOCK ? " (Modo de ejemplo: no se guardó en la base.)" : ""), true);
  } catch (e) {
    aviso("No se pudo guardar. Revisa que n8n esté encendido y vuelve a intentar.", false);
  } finally { reactivar(); }
}

/* ---------- chat ---------- */
function agregarMsg(html, clase) {
  const caja = $("chat-mensajes"); const d = document.createElement("div");
  d.className = "msg " + clase; d.innerHTML = html; caja.appendChild(d); caja.scrollTop = caja.scrollHeight; return d;
}
async function preguntar(texto) {
  texto = texto.trim(); if (!texto) return;
  agregarMsg(esc(texto), "yo");
  const btn = $("chat-enviar"); btn.disabled = true; btn.textContent = "Consultando…";
  const espera = agregarMsg('<span class="gris">Consultando…</span>', "bot");
  try {
    let resp;
    if (CONFIG.USE_MOCK) { await new Promise((r) => setTimeout(r, 400)); resp = "(Modo de ejemplo) Conecta n8n para respuestas reales."; }
    else { resp = (await post("/radar/chat", { message: texto, sessionId: estado.sessionId })).respuesta; }
    espera.remove();
    agregarMsg('<span class="tag morado">RESPUESTA DE LA IA</span><div>' + mdSeguro(resp || "Sin respuesta.") + "</div>", "ia");
    leerEnVoz(resp || "");
  } catch (e) {
    espera.remove();
    agregarMsg("No se pudo conectar con el agente. Revisa que n8n esté encendido y que el flujo 09 esté publicado.", "err");
  } finally { btn.disabled = false; btn.textContent = "Enviar"; }
}


/* ---------- voz (Web Speech API del navegador, gratis) ----------
   - Dictado: convierte la voz en texto y lo deja en la caja. NO envía solo:
     la persona revisa la transcripción y presiona Enviar (control humano).
   - Lectura: lee en voz alta las respuestas de la IA (opcional).
   - La voz nunca aprueba ni corrige: esas acciones siguen siendo con clic. */
const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition;
let reconocedor = null, escuchando = false;

function iniciarVoz() {
  if (Reconocimiento) {
    $("btn-mic").hidden = false;
    reconocedor = new Reconocimiento();
    reconocedor.lang = "es-CO";
    reconocedor.interimResults = true;
    reconocedor.maxAlternatives = 1;
    reconocedor.onresult = (e) => {
      const texto = Array.from(e.results).map((r) => r[0].transcript).join(" ");
      $("chat-input").value = texto;
      if (e.results[e.results.length - 1].isFinal) $("voz-estado").textContent = "Revisa el texto y presiona Enviar.";
    };
    reconocedor.onerror = (e) => {
      const msg = { "not-allowed": "Permiso de micrófono denegado.", "no-speech": "No se escuchó nada. Intenta de nuevo.",
        "network": "El dictado necesita internet." }[e.error] || "No se pudo usar el micrófono.";
      $("voz-estado").textContent = msg;
    };
    reconocedor.onend = () => { escuchando = false; $("btn-mic").classList.remove("escuchando"); };
    $("btn-mic").addEventListener("click", () => {
      if (escuchando) { reconocedor.stop(); return; }
      try {
        reconocedor.start(); escuchando = true;
        $("btn-mic").classList.add("escuchando"); $("voz-estado").textContent = "Escuchando… (clic otra vez para parar)";
      } catch (e) { $("voz-estado").textContent = "No se pudo iniciar el micrófono."; }
    });
  }
  if ("speechSynthesis" in window) $("lbl-leer").hidden = false;
}

function leerEnVoz(texto) {
  if (!$("leer-voz").checked || !("speechSynthesis" in window)) return;
  const limpio = String(texto).replace(/\*\*/g, "").replace(/`/g, "").replace(/Vistas consultadas:.*$/s, "");
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(limpio);
  u.lang = "es-CO"; u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

/* ---------- aprobación ---------- */
function abrirModal() {
  const p = estado.panel; if (!p) return;
  const quedan = (p.kpis && p.kpis.con_duda) ?? 0;
  $("modal-aviso").textContent = quedan > 0
    ? `Quedan ${num(quedan)} casos con duda sin revisar. ¿Aprobar de todas formas?`
    : "No quedan casos con duda. ¿Aprobar el informe?";
  $("modal-comentario").value = ""; $("modal-error").hidden = true;
  $("modal").hidden = false; $("m-revisar").focus();
}
async function decidirInforme(estadoInforme) {
  const err = $("modal-error");
  if (!nombreUsuario()) { err.textContent = "Escribe tu nombre arriba a la derecha antes de aprobar."; err.hidden = false; return; }
  const botones = ["m-aprobar", "m-devolver"].map($); botones.forEach((b) => b.disabled = true);
  try {
    let r;
    if (CONFIG.USE_MOCK) r = { ok: true, revisado_en: new Date().toISOString() };
    else r = await post("/radar/aprobar", { estado: estadoInforme, revisor: nombreUsuario(), comentarios: $("modal-comentario").value.trim() });
    if (!r || !r.ok) throw new Error("sin ok");
    $("modal").hidden = true;
    const u = $("ultima-aprobacion");
    u.textContent = `Informe ${estadoInforme.toLowerCase()} por ${nombreUsuario()} · ${fecha(r.revisado_en, true)}` + (CONFIG.USE_MOCK ? " (modo de ejemplo: no se guardó)" : "");
    u.hidden = false;
  } catch (e) {
    err.textContent = "No se pudo registrar. Revisa que n8n esté encendido."; err.hidden = false;
  } finally { botones.forEach((b) => b.disabled = false); }
}

/* ---------- navegación ---------- */
function mostrarVista() {
  const vista = location.hash === "#/revision" ? "revision" : "panel";
  $("view-panel").hidden = vista !== "panel";
  $("view-revision").hidden = vista !== "revision";
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("activo", a.dataset.view === vista));
  if (vista === "panel" && estado.grafico) estado.grafico.resize();
}

/* ---------- inicio ---------- */
document.addEventListener("DOMContentLoaded", () => {
  cargarNombre();
  $("nombre").addEventListener("change", guardarNombre);
  if (CONFIG.USE_MOCK) { const m = $("modo"); m.textContent = "Modo de ejemplo: datos de referencia/muestra_panel.json. Cambia USE_MOCK a false en config.js para usar n8n."; m.hidden = false; }
  $("chat-form").addEventListener("submit", (e) => { e.preventDefault(); const i = $("chat-input"); const t = i.value; i.value = ""; $("voz-estado").textContent = ""; preguntar(t); });
  iniciarVoz();
  $("btn-hipotesis").addEventListener("click", () =>
    preguntar("¿Por qué crecieron las quejas no reconocidas con tarjeta por app en la última semana? Separa hechos de hipótesis."));
  $("btn-aprobar").addEventListener("click", abrirModal);
  $("m-revisar").addEventListener("click", () => { $("modal").hidden = true; location.hash = "#/revision"; });
  $("m-aprobar").addEventListener("click", () => decidirInforme("Aprobado"));
  $("m-devolver").addEventListener("click", () => decidirInforme("Devuelto"));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("modal").hidden = true; });
  $("lista").addEventListener("click", (e) => { const f = e.target.closest(".fila"); if (f) abrirQueja(f.dataset.id); });
  $("f-duda").addEventListener("change", pintarLista);
  $("f-alta").addEventListener("change", pintarLista);
  window.addEventListener("hashchange", mostrarVista);
  mostrarVista();
  cargarPanel();
});
