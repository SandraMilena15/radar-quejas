// Configuración de la interfaz del Radar de Quejas.
// USE_MOCK: true  → usa los datos de ejemplo (referencia/muestra_panel.json)
// USE_MOCK: false → usa los webhooks de n8n (el flujo 09 debe estar publicado)
// Este archivo NO debe tener claves ni contraseñas: solo direcciones.
const CONFIG = {
  USE_MOCK: false,
  API_BASE: "http://localhost:5678/webhook",
  MOCK_URL: "referencia/muestra_panel.json",
  FECHA_CORTE: "2026-10-29",
  PRECISION: { valor: "96,8 %", detalle: "Medición del 21 nov · 250 quejas · 0 graves no detectadas" }
};
